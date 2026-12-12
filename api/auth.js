// 修改密碼與寫入（同一個函式，靠 vercel.json 的 rewrites 分流；Vercel 免費方案函式數量有限）
//   GET  /api/auth?op=status            是否上鎖、目前的通行證是否有效
//   POST /api/auth?op=login {password}  換一張通行證（網站記在這台裝置）
//   POST /api/auth?op=password {new_password, current_password?}  設定／修改密碼
//   POST /api/auth?op=write {action, table, row|id|patch|history_id}  網站的修改都經過這裡
//   /.well-known/oauth-*、/oauth/register|authorize|token          MCP 的標準登入（AI 跳出密碼輸入）
const AUTH = require('./_lib/auth');
const OA = require('./_lib/oauth');
const A = require('./_lib/actor');
const P = require('./_lib/push');
const { SB_URL, SB_WRITE } = require('./_lib/env');

const TABLES = ['days', 'items', 'checks', 'notes', 'trip', 'expenses'];

function actorFrom(req) {
  try { const a = JSON.parse(Buffer.from(String(req.headers['x-trip-actor'] || ''), 'base64').toString('utf8')); if (a && typeof a === 'object') return { via: 'web', ...a }; } catch (e) { /* 沒帶也沒關係 */ }
  return { via: 'web' };
}
async function rest(path, { method = 'GET', body, prefer } = {}) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method,
    headers: { apikey: SB_WRITE, Authorization: `Bearer ${SB_WRITE}`, 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}), ...A.header() },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (!r.ok) { const e = new Error(text.slice(0, 300) || `資料庫錯誤 ${r.status}`); e.code = r.status; throw e; }
  return text ? JSON.parse(text) : null;
}
const idq = id => `id=eq.${encodeURIComponent(id)}`;

async function write(b) {
  const T = require('./_lib/trip');
  if (b.action === 'undo') return T.undoChange({ history_id: b.history_id });
  if (!TABLES.includes(b.table)) { const e = new Error('不能修改這個資料表'); e.code = 400; throw e; }
  if (b.action === 'upsert') {
    const row = { ...(b.row || {}) }; delete row.updated_at;
    return (await rest(`${b.table}?select=*`, { method: 'POST', body: row, prefer: 'resolution=merge-duplicates,return=representation' }))[0];
  }
  if (b.action === 'update') return (await rest(`${b.table}?${idq(b.id)}&select=*`, { method: 'PATCH', body: b.patch || {}, prefer: 'return=representation' }))[0] || null;
  if (b.action === 'delete') { await rest(`${b.table}?${idq(b.id)}`, { method: 'DELETE' }); return { deleted: b.id }; }
  const e = new Error('不明的動作'); e.code = 400; throw e;
}

const json = (res, status, data) => res.status(status).json(data);
const body = req => { let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b || '{}'); } catch { b = Object.fromEntries(new URLSearchParams(b)); } } return b || {}; };

module.exports = async function handler(req, res) {
  const op = String(req.query.op || '');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-edit-token, x-trip-actor, MCP-Protocol-Version');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (op !== 'prm' && op !== 'asm') res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    // ---- MCP 標準登入 ----
    if (op === 'prm') return json(res, 200, OA.resourceMetadata());
    if (op === 'asm') return json(res, 200, OA.serverMetadata());
    if (op === 'register') { try { return json(res, 201, await OA.register(body(req))); } catch (e) { return json(res, 400, { error: e.oauth || 'invalid_client_metadata', error_description: e.message }); } }
    if (op === 'authorize') return await OA.authorize(req, res);
    if (op === 'token') { try { return json(res, 200, await OA.token(body(req))); } catch (e) { return json(res, 400, { error: e.oauth || 'invalid_request', error_description: e.message }); } }

    // ---- 網站 ----
    if (op === 'status') {
      const locked = await AUTH.isLocked();
      return json(res, 200, { locked, can_edit: locked ? await AUTH.canEdit(req) : true });
    }
    if (req.method !== 'POST') return json(res, 405, { error: '請用 POST' });
    const b = body(req);
    if (op === 'login') {
      if (!(await AUTH.isLocked())) return json(res, 200, { locked: false, token: '' });
      if (!(await AUTH.checkPassword(b.password))) return json(res, 401, { error: '密碼不對' });
      return json(res, 200, { locked: true, token: await AUTH.issueEdit({ via: 'web' }) });
    }
    if (op === 'password') return json(res, 200, await AUTH.setPassword(b, req));
    if (op === 'write') {
      if (!(await AUTH.canEdit(req))) return json(res, 401, { error: '需要修改密碼', locked: true });
      const out = await A.run(actorFrom(req), () => write(b));
      P.notifySoon();
      return json(res, 200, { ok: true, row: out });
    }
    return json(res, 404, { error: '不明的操作' });
  } catch (e) {
    return json(res, e.code >= 400 && e.code < 600 ? e.code : 500, { error: String(e.message || e) });
  }
};
