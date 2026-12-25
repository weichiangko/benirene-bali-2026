// 網站密碼：修改（網站、MCP、REST、上傳）要密碼；網站主人也可以打開「看網站也要密碼」，同一組密碼保護瀏覽與附件。
// 還沒設定密碼時維持開放，網站主人第一次設定後才上鎖。
// 密碼只存 scrypt 雜湊（app_secrets.edit_password），不存原文；通行證（token）是 HMAC 簽章，伺服器不用存狀態。
// 改密碼會換掉 ver，所有舊通行證（網站、AI 連線）一起失效。
const crypto = require('crypto');
const { SB_URL, SB_SERVICE } = require('./env');
const CONN = require('./conn');

const DAY = 86400;
const EDIT_TTL = 400 * DAY; // 網站與 AI 的通行證：輸入一次，約一年內不用再輸入（改密碼會立刻失效）
const VIEW_TTL = 180 * DAY; // 「記住這台裝置」：瀏覽用的 cookie 約半年內不用再輸入
const MIN_LEN = 4;
const COOKIE = 'trip_pass';

async function svc(path, { method = 'GET', body, prefer } = {}) {
  if (!SB_SERVICE) throw new Error('伺服器沒有設定 SUPABASE_SERVICE_ROLE_KEY，無法使用修改密碼');
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method,
    headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`資料庫錯誤 ${r.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}
const getSecret = async k => { const row = (await svc(`app_secrets?k=eq.${encodeURIComponent(k)}&select=v`))[0]; return row ? row.v : null; };
const setSecret = (k, v) => svc('app_secrets', { method: 'POST', body: { k, v }, prefer: 'resolution=merge-duplicates' });
const delSecret = k => svc(`app_secrets?k=eq.${encodeURIComponent(k)}`, { method: 'DELETE' });

// 簽章用的金鑰：第一次用到時產生，存在資料庫（複製出去的網站各自一把）
let hmacKey = null;
async function key() {
  if (hmacKey) return hmacKey;
  let v = await getSecret('auth_key');
  if (!v) {
    await svc('app_secrets', { method: 'POST', body: { k: 'auth_key', v: crypto.randomBytes(32).toString('base64') }, prefer: 'resolution=ignore-duplicates' });
    v = await getSecret('auth_key');
  }
  hmacKey = Buffer.from(v, 'base64');
  return hmacKey;
}

// 密碼資訊快取幾秒：每次修改都要查，但改密碼後最多幾秒其他伺服器就知道
let pwCache = null, pwAt = 0;
async function pwInfo() {
  if (pwCache !== null && Date.now() - pwAt < 5000) return pwCache;
  pwCache = (await getSecret('edit_password')) || false;
  pwAt = Date.now();
  return pwCache;
}
const isLocked = async () => !!(await pwInfo());

// 看網站也要密碼：只有設定了密碼才有效（取消密碼時一起關掉）
let vlCache = null, vlAt = 0;
async function viewLockOn() {
  if (vlCache !== null && Date.now() - vlAt < 5000) return vlCache;
  vlCache = !!(await getSecret('view_lock'));
  vlAt = Date.now();
  return vlCache;
}
const isViewLocked = async () => (await isLocked()) && (await viewLockOn());
async function setViewLock(on) {
  if (on) {
    if (!(await isLocked())) { const e = new Error('要先設定網站密碼，才能讓看網站也要密碼'); e.code = 400; throw e; }
    await setSecret('view_lock', { on: true, at: new Date().toISOString() });
  } else await delSecret('view_lock');
  vlCache = !!on; vlAt = Date.now();
  return { view_locked: !!on };
}

const hashPw = (pw, salt) => crypto.scryptSync(String(pw).normalize('NFC'), salt, 32, { N: 16384, r: 8, p: 1 }).toString('base64');
async function checkPassword(pw) {
  const info = await pwInfo();
  if (!info || !pw) return false;
  const a = Buffer.from(hashPw(pw, Buffer.from(info.salt, 'base64')), 'base64'), b = Buffer.from(info.hash, 'base64');
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!ok) await new Promise(r => setTimeout(r, 600)); // 放慢猜密碼
  return ok;
}

const b64u = b => Buffer.from(b).toString('base64url');
async function sign(payload) {
  const body = b64u(JSON.stringify(payload));
  return `${body}.${b64u(crypto.createHmac('sha256', await key()).update(body).digest())}`;
}
// 驗簽章，過期的也回傳內容（用來說明為什麼失效）
async function open(token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const want = crypto.createHmac('sha256', await key()).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch { return null; }
}
async function unsign(token) {
  const p = await open(token);
  return p && !(p.exp && p.exp < Date.now() / 1000) ? p : null;
}

// 伺服器金鑰做的雜湊：短代碼、IP 只存這個，不存原文
const mac = async s => crypto.createHmac('sha256', await key()).update(String(s)).digest('hex');
// 目前密碼的版本（沒設密碼是空字串）；fresh=true 先丟掉幾秒的快取
async function passwordVersion(fresh) {
  if (fresh) pwCache = null;
  const info = await pwInfo();
  return info ? info.ver : '';
}

const now = () => Math.floor(Date.now() / 1000);
// 修改用的通行證；ver 對不上（密碼改過）就失效
// extra.i 是連線代號（見 conn.js）：同一個連線換新通行證時沿用，移除時一起失效
async function issueEdit(extra = {}) {
  const info = await pwInfo();
  return sign({ t: 'edit', v: info ? info.ver : '', exp: now() + EDIT_TTL, ...extra });
}
// 通行證的狀態：{ok, p, id}，或 {why: 'removed'|'password'|'expired'}；不是這個網站發的回傳 null
async function checkEdit(token) {
  const p = await open(token);
  if (!p || p.t !== 'edit') return null;
  const info = await pwInfo(), id = await CONN.idOf(p, EDIT_TTL);
  if (await CONN.isGone(id)) return { p, id, why: 'removed' };
  if (p.v !== (info ? info.ver : '')) return { p, id, why: 'password' };
  if (p.exp && p.exp < Date.now() / 1000) return { p, id, why: 'expired' };
  return { p, id, ok: true };
}
async function validEdit(token) {
  if (!(await pwInfo())) return true;
  const c = await checkEdit(token);
  return !!(c && c.ok);
}
// 這個請求帶的通行證（第一張認得的）
async function connOf(req) {
  for (const c of credentials(req)) if (c.includes('.')) { const x = await checkEdit(c); if (x) return x; }
  return null;
}
// 網站上的裝置：通行證和瀏覽用的 cookie 是同一個連線。這台裝置以前連過（例如改密碼後重新輸入）就沿用原來那一列
async function webConn(req) {
  const p = await open(cookieToken(req)), old = p && p.t === 'view' && p.i;
  return old && !(await CONN.isGone(old, true)) ? old : CONN.newId();
}
async function issueWeb(req, id) {
  const info = await pwInfo();
  await CONN.record(id, { via: 'web', ...CONN.webInfo(req), ver: info ? info.ver : '', exp: String(now() + EDIT_TTL) });
  return issueEdit({ via: 'web', i: id });
}
// 帶著失效的憑證時，說明原因：'removed'｜'password'｜'expired'，沒有就是空字串
async function endedReason(req) {
  const c = await connOf(req);
  if (c) return c.why || '';
  const p = await open(cookieToken(req));
  if (!p || p.t !== 'view') return '';
  const info = await pwInfo();
  return p.i && await CONN.isGone(p.i) ? 'removed' : info && p.v !== info.ver ? 'password' : p.exp < now() ? 'expired' : '';
}

// 一次性上傳網址：已解鎖的 AI 連線拿到後，把本機檔案直接 POST 到 /api/upload?ticket=…（不經過對話，大檔案也傳得上）
// 15 分鐘內有效、只能用一次；密碼改過就失效。kind=file 一律存進私人附件空間
const UPLOAD_TTL = 15 * 60;
async function issueUpload(kind = 'file') {
  const info = await pwInfo();
  const token = await sign({ t: 'upload', k: kind === 'photo' ? 'photo' : 'file', v: info ? info.ver : '', n: crypto.randomBytes(12).toString('base64url'), exp: now() + UPLOAD_TTL });
  return { token, expires_in: UPLOAD_TTL };
}
async function useUpload(token) {
  const p = await unsign(token);
  if (!p || p.t !== 'upload' || !p.n) return null;
  const info = await pwInfo();
  if ((info ? info.ver : '') !== p.v) return null;
  // 用過的記下來（同一張只能用一次）；順手清掉過期的紀錄
  svc(`app_secrets?k=like.upload%3A*&v->>exp=lt.${now()}`, { method: 'DELETE' }).catch(() => {});
  const rows = await svc('app_secrets', { method: 'POST', body: { k: `upload:${p.n}`, v: { exp: String(p.exp) } }, prefer: 'resolution=ignore-duplicates,return=representation' });
  return Array.isArray(rows) && rows.length ? { kind: p.k || 'file' } : null;
}

// 從請求取出憑證：Authorization: Bearer <通行證或密碼>、x-edit-token 標頭，或網址的 ?key=<密碼或通行證>
function credentials(req) {
  const out = [];
  const auth = String(req.headers.authorization || '');
  if (/^bearer\s+/i.test(auth)) out.push(auth.replace(/^bearer\s+/i, '').trim());
  if (req.headers['x-edit-token']) out.push(String(req.headers['x-edit-token']));
  const q = req.query || {};
  if (q.key) out.push(String(q.key));
  return out.filter(Boolean);
}
// 這個請求能不能修改：沒設密碼時一律可以
async function canEdit(req) {
  if (!(await isLocked())) return true;
  for (const c of credentials(req)) {
    if (c.includes('.')) { const x = await checkEdit(c); if (x) { if (!x.ok) continue; await CONN.used(req, x.id, x.p, EDIT_TTL); return true; } }
    if (await checkPassword(c)) { await CONN.usedPassword(req, await passwordVersion()); return true; }
  }
  return false;
}

// 瀏覽用的通行證：放在 httpOnly cookie（網站的附件連結、離線下載都靠它），只能看，不能修改
async function issueView(id) {
  const info = await pwInfo();
  return sign({ t: 'view', v: info ? info.ver : '', ...(id ? { i: id } : {}), exp: now() + VIEW_TTL });
}
function cookieToken(req) {
  const m = String((req.headers && req.headers.cookie) || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : '';
}
// remember=false：關掉瀏覽器就要重新輸入
async function setViewCookie(res, remember = true, id) {
  const t = await issueView(id);
  res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(t)}; Path=/; HttpOnly; Secure; SameSite=Lax${remember ? `; Max-Age=${VIEW_TTL}` : ''}`);
}
const clearViewCookie = res => res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
async function hasViewCookie(req) {
  const c = cookieToken(req);
  if (!c) return false;
  const info = await pwInfo();
  const p = await unsign(c);
  return !!(p && (p.t === 'view' || p.t === 'edit') && info && p.v === info.ver) && !(p.i && await CONN.isGone(p.i));
}
// 這個請求能不能看行程：沒開「看網站也要密碼」時一律可以；修改權限也包含瀏覽
async function canView(req) {
  if (!(await isViewLocked())) return true;
  const c = await connOf(req);
  if (c && c.why === 'removed') return false; // 移除的裝置就算還留著以前的 cookie 也不能看
  if (c && c.ok) { await CONN.used(req, c.id, c.p, EDIT_TTL); return true; }
  if (await hasViewCookie(req)) return true;
  return canEdit(req);
}
function viewLockedError(note = '') {
  const e = new Error(`${note}這個網站需要密碼才能瀏覽。`);
  e.code = 401;
  e.locked = true;
  return e;
}

// 設定或修改密碼。已上鎖時要證明有權限：目前密碼，或有效的通行證（從 req 帶）
async function setPassword({ new_password, current_password, remove, view_lock }, req) {
  const locked = await isLocked();
  if (locked) {
    // 改密碼、取消密碼都一定要輸入目前的密碼；已解鎖的裝置或 AI 也不能跳過
    if (!(current_password && await checkPassword(current_password))) { const e = new Error(current_password ? '目前的密碼不對' : '要先輸入目前的網站密碼'); e.code = 401; throw e; }
  }
  if (remove) {
    await delSecret('edit_password');
    await delSecret('view_lock').catch(() => {});
    pwCache = false; pwAt = Date.now(); vlCache = false; vlAt = Date.now();
    return { locked: false, message: '已取消修改密碼：現在任何人都能修改這個網站。' };
  }
  const pw = String(new_password || '').normalize('NFC');
  if ([...pw].length < MIN_LEN) { const e = new Error(`新密碼至少 ${MIN_LEN} 個字`); e.code = 400; throw e; }
  const salt = crypto.randomBytes(16);
  const info = { salt: salt.toString('base64'), hash: hashPw(pw, salt), ver: crypto.randomBytes(6).toString('base64url'), at: new Date().toISOString() };
  await setSecret('edit_password', info);
  pwCache = info; pwAt = Date.now();
  if (locked) await CONN.endAll(info.ver).catch(() => {});
  if (view_lock !== undefined) await setViewLock(!!view_lock);
  return { locked: true, view_locked: await viewLockOn(), token: await issueEdit(), message: locked ? '已修改密碼：其他裝置與 AI 下次修改時要輸入新密碼。' : '已設定修改密碼：之後在網站或 AI 修改時要輸入一次密碼（每台裝置、每個 AI 只要一次）。' };
}

// 需要密碼時丟出的錯誤（MCP 會轉成 401，讓 AI 用戶端跳出登入）
function lockedError(note = '') {
  const e = new Error(`${note}這個網站設定了修改密碼，還沒解鎖不能修改。`);
  e.code = 401;
  e.locked = true;
  return e;
}

// 名單（只給有修改權限的人看）與移除
const connList = async req => { const c = await connOf(req); return CONN.list(c && c.id, await pwInfo()); };
// cookie 屬於哪個連線（以前發的沒有寫）
const cookieConn = async req => { const p = await unsign(cookieToken(req)); return (p && p.i) || ''; };

module.exports = { svc, mac, passwordVersion, checkEdit, connOf, webConn, issueWeb, endedReason, connList, cookieConn, issueUpload, useUpload, isLocked, isViewLocked, setViewLock, canView, issueView, setViewCookie, clearViewCookie, hasViewCookie, viewLockedError, checkPassword, canEdit, issueEdit, validEdit, setPassword, sign, unsign, lockedError, getSecret, setSecret, delSecret, credentials, MIN_LEN };
