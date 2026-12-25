// 連線名單：哪些 AI 和裝置能讀寫這個網站、哪些已失效，並且可以單獨移除。
// 通行證本身還是簽章（不用查資料庫就能驗證）；名單只是另外記下來的紀錄，存在既有的 app_secrets，不用新資料表：
//   conn:<連線代號>  {via, n 名稱, who, dev, at 連線時間, used 最後使用, exp 到期, ver 密碼版本, end 失效時間}
//   tag:<連線代號>   {t} 使用者自己取的名稱（分開存，才不會和「最後使用」互相蓋掉）
//   gone:<連線代號>  {exp} 已移除：名單上看不到，但通行證到期前一直擋著
// 不存通行證、密碼、IP。寫入都在背景，失敗也不影響正在進行的讀寫。
// 讀不到移除名單時沿用上一次讀到的（沒有就當作沒人被移除），不會把正常的連線鎖在外面；密碼檢查不受影響。
const crypto = require('crypto');
const { waitUntil } = require('@vercel/functions');
const A = require('./actor');

const DAY = 86400;
const AI_TTL = 2 * 365 * DAY; // AI 會自動用 refresh token 換新，所以以 refresh token 的期限為準
const EVERY = 10 * 60; // 「最後使用」最多每 10 分鐘寫一次
const FRESH = 5000; // 移除名單快取（毫秒）；和密碼版本一樣，其他伺服器最慢幾秒後生效

const now = () => Math.floor(Date.now() / 1000);
const enc = encodeURIComponent;
const svc = (...a) => require('./auth').svc(...a);
const mac = s => require('./auth').mac(s);
const clean = (s, n = 60) => String(s || '').replace(/[\p{Cc}\p{Cf}<>]/gu, '').replace(/\s+/g, ' ').trim().slice(0, n);
const isAI = via => via === 'oauth' || via === 'device';
const newId = () => crypto.randomBytes(12).toString('base64url');
const okId = id => /^[\w-]{8,40}$/.test(String(id || ''));

// 通行證 → 連線代號。這個功能之前發的通行證沒有代號，用「密碼版本＋發出時間」算出固定的代號，不用重新配對
const legacy = async (kind, v, t) => 'o' + (await mac(`conn:${kind}:${v}:${t}`)).slice(0, 23);
async function idOf(p, ttl) {
  if (p.i) return p.i;
  return isAI(p.via) ? legacy('ai', p.v, p.exp - ttl) : legacy(`web:${p.via || ''}`, p.v, p.exp - ttl);
}
// 以前的 refresh token 沒有寫自己屬於哪個連線：它和通行證在同一刻發出，所以發出時間相同（最多差一秒）
async function idOfRefresh(p) {
  if (p.i) return { id: p.i, gone: await isGone(p.i, true) };
  const t = p.exp - AI_TTL, [a, b] = [await legacy('ai', p.v, t), await legacy('ai', p.v, t - 1)];
  const set = await gone(true);
  const rows = await svc(`app_secrets?k=in.(${enc(`"conn:${a}","conn:${b}"`)})&select=k`).catch(() => []);
  const has = id => rows.some(r => r.k === `conn:${id}`);
  const id = !has(a) && (has(b) || set.has(b)) ? b : a;
  return { id, gone: set.has(id) };
}

let set = new Set(), at = 0;
async function gone(fresh) {
  if (!fresh && Date.now() - at < FRESH) return set;
  try { set = new Set((await svc('app_secrets?k=like.gone%3A*&select=k')).map(r => r.k.slice(5))); }
  catch (e) { console.error('conn: 讀不到移除名單', e.message); }
  at = Date.now();
  return set;
}
const isGone = async (id, fresh) => (await gone(fresh)).has(id);

const bg = p => { const q = Promise.resolve(p).catch(e => console.error('conn:', e.message)); try { waitUntil(q); } catch { /* 本機沒有 waitUntil */ } return q; };

const seen = new Map(); // 這台伺服器最近寫過的：代號 → 時間，避免每個請求都碰資料庫
async function write(id, info, force) {
  const k = `conn:${id}`, t = now();
  const row = (await svc(`app_secrets?k=eq.${enc(k)}&select=v`))[0];
  if (!row) return svc('app_secrets', { method: 'POST', body: { k, v: { at: String(t), ...info, used: String(t) } }, prefer: 'resolution=ignore-duplicates' });
  const v = row.v, { at: _, ...rest } = info;
  if (!force && t - +v.used < EVERY && v.ver === info.ver) return null;
  const next = { ...v, ...Object.fromEntries(Object.entries(rest).filter(([, x]) => x)), used: String(t) };
  if (!force) next.exp = v.exp && +v.exp > +info.exp ? v.exp : info.exp;
  if (next.ver === info.ver) delete next.end;
  return svc(`app_secrets?k=eq.${enc(k)}`, { method: 'PATCH', body: { v: next } });
}
// 用到連線時呼叫（背景執行）
function touch(id, info) {
  const t = now(), last = seen.get(id);
  if (last && last.ver === info.ver && t - last.t < EVERY) return;
  if (seen.size > 500) seen.clear();
  seen.set(id, { t, ver: info.ver });
  bg(write(id, info).catch(e => { seen.delete(id); throw e; }));
}
// 發出通行證時呼叫；記不下來也照樣發
const record = (id, info) => { seen.set(id, { t: now(), ver: info.ver }); return write(id, info, true).catch(e => console.error('conn:', e.message)); };

/* ---------- 好認的名稱 ---------- */
const BROWSER = [[/Line\//i, 'LINE'], [/FBAN|FBAV|Instagram/i, 'Facebook'], [/Edg/i, 'Edge'], [/SamsungBrowser/i, 'Samsung'], [/OPR\//i, 'Opera'], [/Firefox|FxiOS/i, 'Firefox'], [/Chrome|CriOS/i, 'Chrome'], [/Safari/i, 'Safari']];
function webInfo(req) {
  const h = (req && req.headers) || {}, ua = String(h['user-agent'] || '');
  let a = {};
  try { a = JSON.parse(Buffer.from(String(h['x-trip-actor'] || ''), 'base64').toString('utf8')) || {}; } catch { /* 沒帶也沒關係 */ }
  const dev = clean(a.device, 20) || (/iPad/.test(ua) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : '');
  const b = BROWSER.find(([re]) => re.test(ua));
  return { n: [dev === '瀏覽器' ? '' : dev, b && b[1]].filter(Boolean).join(' · '), who: clean(a.who, 30), dev: clean(a.dev, 40) };
}
const aiInfo = req => { const a = A.fromRequest(req, 'mcp'); return { n: clean(a.ai, 60), who: clean(a.who, 30) }; };

// 帶著有效通行證的請求
async function used(req, id, p, ttl) {
  const ai = isAI(p.via), t = p.exp - ttl;
  const info = ai ? aiInfo(req) : webInfo(req);
  if (p.n) info.n = p.n;
  touch(id, { via: p.via || 'web', ...info, ver: p.v, at: String(t), exp: String(ai ? t + AI_TTL : p.exp) });
}
// 直接把密碼當憑證的程式：沒有通行證可以移除，只能改密碼；用名稱分辨，所以同名的會算成一個
async function usedPassword(req, ver) {
  const info = aiInfo(req);
  touch('p' + (await mac(`conn:pw:${ver}:${info.n}:${info.who}`)).slice(0, 23), { via: 'pw', ...info, ver, exp: '' });
}

/* ---------- 名單 ---------- */
const like = p => `app_secrets?k=like.${enc(p + ':')}*`;
async function list(me, info) {
  const [rows, tags, off] = await Promise.all([svc(`${like('conn')}&select=k,v`), svc(`${like('tag')}&select=k,v`), gone(true)]);
  const label = new Map(tags.map(r => [r.k.slice(4), r.v.t])), t = now();
  const ver = info ? info.ver : '', changed = info && info.at ? Math.floor(Date.parse(info.at) / 1000) : 0;
  bg(svc(`${like('gone')}&v->>exp=lt.${t}`, { method: 'DELETE' })); // 已經過期的不用再擋
  return rows.map(r => ({ id: r.k.slice(5), v: r.v })).filter(r => !off.has(r.id)).map(({ id, v }) => {
    const old = v.exp && +v.exp <= t, pw = v.ver !== ver;
    const end = pw ? +(v.end || changed || 0) : +v.exp;
    const state = pw && !(old && +v.exp < end) ? 'password' : old ? 'expired' : 'ok';
    return {
      id, kind: isAI(v.via) ? 'ai' : v.via === 'pw' ? 'pw' : 'web', via: v.via, name: v.n || '', who: v.who || '', label: label.get(id) || '',
      since: +v.at || 0, used: +v.used || 0, state, ...(state === 'ok' ? {} : { ended: (state === 'expired' ? +v.exp : end) || 0 }), ...(id === me ? { me: true } : {}),
    };
  }).sort((a, b) => b.used - a.used);
}
async function rename(id, text) {
  if (!okId(id)) return false;
  const k = `tag:${id}`, t = clean(text, 40);
  if (!(await svc(`app_secrets?k=eq.${enc(`conn:${id}`)}&select=k`)).length) return false;
  if (t) await svc('app_secrets', { method: 'POST', body: { k, v: { t } }, prefer: 'resolution=merge-duplicates' });
  else await svc(`app_secrets?k=eq.${enc(k)}`, { method: 'DELETE' });
  return true;
}
// 移除：先記下「已移除」（失敗就整個失敗），再把名單上的資料刪掉
async function remove(id, { push = true } = {}) {
  if (!okId(id)) return false;
  const row = (await svc(`app_secrets?k=eq.${enc(`conn:${id}`)}&select=v`))[0];
  await svc('app_secrets', { method: 'POST', body: { k: `gone:${id}`, v: { exp: String(now() + AI_TTL + DAY) } }, prefer: 'resolution=merge-duplicates' });
  set = new Set(set).add(id); seen.delete(id);
  await svc(`app_secrets?k=in.(${enc(`"conn:${id}","tag:${id}"`)})`, { method: 'DELETE' });
  // 移除的裝置也不再收到更新通知（內容有行程標題）
  if (push && row && row.v.dev) bg(svc(`push_subs?dev=eq.${enc(row.v.dev)}`, { method: 'DELETE' }));
  return true;
}
// 改密碼時記下每個連線是什麼時候失效的
async function endAll(ver) {
  const t = String(now()), rows = await svc(`${like('conn')}&select=k,v`);
  await Promise.all(rows.filter(r => r.v.ver !== ver && !r.v.end).map(r => svc(`app_secrets?k=eq.${enc(r.k)}`, { method: 'PATCH', body: { v: { ...r.v, end: t } } })));
}

module.exports = { AI_TTL, isAI, newId, okId, idOf, idOfRefresh, gone, isGone, used, usedPassword, record, webInfo, list, rename, remove, endAll, clean };
