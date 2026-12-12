// 修改密碼：瀏覽一律公開，修改（網站、MCP、REST、上傳）都要密碼。
// 還沒設定密碼時維持開放，網站主人第一次設定後才上鎖。
// 密碼只存 scrypt 雜湊（app_secrets.edit_password），不存原文；通行證（token）是 HMAC 簽章，伺服器不用存狀態。
// 改密碼會換掉 ver，所有舊通行證（網站、AI 連線）一起失效。
const crypto = require('crypto');
const { SB_URL, SB_SERVICE } = require('./env');

const DAY = 86400;
const EDIT_TTL = 400 * DAY; // 網站與 AI 的通行證：輸入一次，約一年內不用再輸入（改密碼會立刻失效）
const MIN_LEN = 4;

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
async function unsign(token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const want = crypto.createHmac('sha256', await key()).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (p.exp && p.exp < Date.now() / 1000) return null;
    return p;
  } catch { return null; }
}

const now = () => Math.floor(Date.now() / 1000);
// 修改用的通行證；ver 對不上（密碼改過）就失效
async function issueEdit(extra = {}) {
  const info = await pwInfo();
  return sign({ t: 'edit', v: info ? info.ver : '', exp: now() + EDIT_TTL, ...extra });
}
async function validEdit(token) {
  const info = await pwInfo();
  if (!info) return true;
  const p = await unsign(token);
  return !!(p && p.t === 'edit' && p.v === info.ver);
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
    if (c.includes('.') && await validEdit(c)) return true;
    if (await checkPassword(c)) return true;
  }
  return false;
}

// 設定或修改密碼。已上鎖時要證明有權限：目前密碼，或有效的通行證（從 req 帶）
async function setPassword({ new_password, current_password, remove }, req) {
  const locked = await isLocked();
  if (locked) {
    const ok = (current_password && await checkPassword(current_password)) || (req && await canEdit(req));
    if (!ok) { const e = new Error('目前的修改密碼不對'); e.code = 401; throw e; }
  }
  if (remove) {
    await delSecret('edit_password');
    pwCache = false; pwAt = Date.now();
    return { locked: false, message: '已取消修改密碼：現在任何人都能修改這個網站。' };
  }
  const pw = String(new_password || '').normalize('NFC');
  if ([...pw].length < MIN_LEN) { const e = new Error(`新密碼至少 ${MIN_LEN} 個字`); e.code = 400; throw e; }
  const salt = crypto.randomBytes(16);
  const info = { salt: salt.toString('base64'), hash: hashPw(pw, salt), ver: crypto.randomBytes(6).toString('base64url'), at: new Date().toISOString() };
  await setSecret('edit_password', info);
  pwCache = info; pwAt = Date.now();
  return { locked: true, token: await issueEdit(), message: locked ? '已修改密碼：其他裝置與 AI 下次修改時要輸入新密碼。' : '已設定修改密碼：之後在網站或 AI 修改時要輸入一次密碼（每台裝置、每個 AI 只要一次）。' };
}

// 需要密碼時丟出的錯誤（MCP 會轉成 401，讓 AI 用戶端跳出登入）
function lockedError() {
  const e = new Error('這個網站設定了修改密碼，還沒解鎖不能修改。');
  e.code = 401;
  e.locked = true;
  return e;
}

module.exports = { isLocked, checkPassword, canEdit, issueEdit, validEdit, setPassword, sign, unsign, lockedError, getSecret, setSecret, delSecret, credentials, MIN_LEN };
