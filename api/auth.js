// 修改密碼與寫入（同一個函式，靠 vercel.json 的 rewrites 分流；Vercel 免費方案函式數量有限）
//   GET  /api/auth?op=status            是否上鎖、目前的通行證是否有效
//   POST /api/auth?op=login {password}  換一張通行證（網站記在這台裝置）
//   POST /api/auth?op=password {new_password, current_password?}  設定／修改密碼
//   POST /api/auth?op=write {action, table, row|id|ids|patch|history_id}  網站的修改都經過這裡
//   GET  /api/auth?op=data              整份行程（開了「看網站也要密碼」時要先輸入密碼）
//   GET  /api/auth?op=history           修改紀錄（同上）
//   GET  /api/auth?op=file&p=<路徑>     附件：確認可以看之後，轉到幾分鐘內有效的私人下載網址
//   POST /api/auth?op=viewlock {enabled}  打開／關掉「看網站也要密碼」（要有修改權限）
//   POST /api/auth?op=logout            這台裝置登出（清掉瀏覽用的 cookie，也從連線名單拿掉）
//   GET  /api/auth?op=conns             已連線的 AI 與裝置（要有修改權限）
//   POST /api/auth?op=conn {action:'label'|'remove', id, label?, current_password?}  取名稱、移除（移除有效的連線要輸入密碼）
//   /.well-known/oauth-*、/oauth/register|authorize|token          MCP 的標準登入（AI 跳出密碼輸入）
//   /oauth/device_authorization、/api/pair                          雲端配對：給收不到 localhost 回呼的雲端 AI
const AUTH = require('./_lib/auth');
const OA = require('./_lib/oauth');
const A = require('./_lib/actor');
const P = require('./_lib/push');
const { SB_URL, SB_WRITE, SB_SERVICE } = require('./_lib/env');
const F = require('./_lib/files');
const CONN = require('./_lib/conn');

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
  // 同一個修改套用到多筆（例如勾一個大項，底下的子待辦一起勾）：一次寫入，不用一筆一筆等
  if (b.action === 'update_many') {
    const ids = Array.isArray(b.ids) ? b.ids.map(String) : [];
    if (!ids.length || ids.length > 300 || ids.some(x => !/^[\w~.-]+$/.test(x)) || !b.patch || !Object.keys(b.patch).length) { const e = new Error('要修改的項目不對'); e.code = 400; throw e; }
    return rest(`${b.table}?id=in.(${encodeURIComponent(ids.map(x => `"${x}"`).join(','))})&select=*`, { method: 'PATCH', body: b.patch, prefer: 'return=representation' });
  }
  if (b.action === 'delete') { await rest(`${b.table}?${idq(b.id)}`, { method: 'DELETE' }); return { deleted: b.id }; }
  const e = new Error('不明的動作'); e.code = 400; throw e;
}

const ORDER = { days: 'position,id', items: 'position,id', checks: 'position,id', notes: 'position,id', expenses: 'id', trip: 'id' };
async function allData() {
  const out = {};
  await Promise.all(TABLES.map(async t => {
    try { out[t] = await rest(`${t}?select=*&order=${ORDER[t]}`); }
    catch (e) { if (t === 'expenses') out[t] = []; else throw e; } // 舊資料庫可能還沒有旅費表
  }));
  return out;
}
// 附件：路徑只能是 files bucket 裡的檔案；產生 5 分鐘有效的簽章網址
async function signedFile(p) {
  const path = String(p || '').replace(/^\/+/, '');
  if (!path || path.includes('..') || !/^[A-Za-z0-9_./-]+$/.test(path)) { const e = new Error('檔案路徑不對'); e.code = 400; throw e; }
  const r = await fetch(`${SB_URL}/storage/v1/object/sign/${F.BUCKET}/${path}`, {
    method: 'POST', headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ expiresIn: 300 }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !(j.signedURL || j.signedUrl)) { const e = new Error('找不到這個檔案'); e.code = 404; throw e; }
  const u = j.signedURL || j.signedUrl;
  return /^https?:/.test(u) ? u : `${SB_URL}/storage/v1${u.startsWith('/') ? '' : '/'}${u}`;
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
    if (op === 'device') { // 雲端配對：AI 發起
      if (req.method !== 'POST') return json(res, 405, { error: 'invalid_request', error_description: '請用 POST' });
      try { return json(res, 200, await OA.deviceStart(req, body(req))); }
      catch (e) { if (!e.oauth) throw e; if (e.retry) res.setHeader('Retry-After', String(e.retry)); return json(res, e.status, { error: e.oauth, error_description: e.message }); }
    }
    if (op === 'pair') return await OA.devicePair(req, res, body(req)); // 雲端配對：使用者核准頁

    // ---- 網站 ----
    if (op === 'status') {
      const locked = await AUTH.isLocked(), viewLocked = await AUTH.isViewLocked();
      const canEdit = locked ? await AUTH.canEdit(req) : true;
      // 之前已經在這台裝置解鎖修改的人：補發瀏覽用的 cookie，不用再輸入一次
      // 以前發的 cookie 沒有寫屬於哪個連線：r=1（記住這台裝置）或 r=0 時換一張有寫的，移除這台裝置時才會一起失效
      const conn = locked && canEdit ? await AUTH.connOf(req) : null, id = conn && conn.ok ? conn.id : '';
      if (viewLocked && canEdit && !(await AUTH.hasViewCookie(req))) await AUTH.setViewCookie(res, req.query.r !== '0', id);
      else if (viewLocked && id && /^[01]$/.test(req.query.r || '') && (await AUTH.cookieConn(req)) !== id) await AUTH.setViewCookie(res, req.query.r === '1', id);
      const why = locked && !canEdit ? await AUTH.endedReason(req) : '';
      if (why === 'removed') AUTH.clearViewCookie(res);
      return json(res, 200, { locked, view_locked: viewLocked, can_edit: canEdit, can_view: canEdit || await AUTH.canView(req), ...(why ? { ended: why } : {}) });
    }
    if (op === 'data' || op === 'history' || op === 'file') {
      if (!(await AUTH.canView(req))) {
        if (op === 'file') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.status(401).send('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>需要密碼</title><p style="font:17px system-ui;padding:24px">這個檔案需要網站密碼才能打開。請先<a href="/">回到網站</a>輸入密碼，再點一次檔案。</p>'); }
        const why = await AUTH.endedReason(req);
        if (why === 'removed') AUTH.clearViewCookie(res);
        return json(res, 401, { error: '需要網站密碼', locked: true, view_locked: true, ...(why ? { ended: why } : {}) });
      }
      if (op === 'data') return json(res, 200, await allData());
      if (op === 'history') return json(res, 200, await rest(`history?select=*&order=at.desc&limit=${Math.min(200, parseInt(req.query.limit, 10) || 60)}`));
      res.setHeader('Cache-Control', 'private, no-store');
      return res.redirect(302, await signedFile(req.query.p));
    }
    if (op === 'conns') {
      if (!(await AUTH.isLocked())) return json(res, 200, { locked: false, rows: [] });
      if (!(await AUTH.canEdit(req))) return json(res, 401, { error: '需要網站密碼', locked: true });
      return json(res, 200, { locked: true, rows: await AUTH.connList(req) });
    }
    if (req.method !== 'POST') return json(res, 405, { error: '請用 POST' });
    const b = body(req);
    const remember = b.remember !== false;
    if (op === 'login') {
      if (!(await AUTH.isLocked())) return json(res, 200, { locked: false, token: '' });
      if (!(await AUTH.checkPassword(b.password))) return json(res, 401, { error: '密碼不對' });
      const id = await AUTH.webConn(req);
      await AUTH.setViewCookie(res, remember, id);
      return json(res, 200, { locked: true, view_locked: await AUTH.isViewLocked(), token: await AUTH.issueWeb(req, id) });
    }
    if (op === 'logout') {
      const c = await AUTH.connOf(req).catch(() => null);
      if (c && c.ok && !CONN.isAI(c.p.via)) await CONN.remove(c.id, { push: false }).catch(() => {});
      AUTH.clearViewCookie(res);
      return json(res, 200, { ok: true });
    }
    if (op === 'conn') {
      if (!(await AUTH.isLocked())) return json(res, 400, { error: '要先設定網站密碼' });
      if (!(await AUTH.canEdit(req))) return json(res, 401, { error: '需要網站密碼', locked: true });
      const row = (await AUTH.connList(req)).find(r => r.id === b.id);
      if (!row) return json(res, 404, { error: '名單上已經沒有這個連線' });
      if (b.action === 'label') { await CONN.rename(row.id, b.label); return json(res, 200, { ok: true }); }
      if (b.action !== 'remove') return json(res, 400, { error: '不明的動作' });
      if (row.state === 'ok') {
        if (row.kind === 'pw') return json(res, 400, { error: '直接使用密碼的連線不能單獨移除，要更改網站密碼' });
        // 移除有效的連線要輸入密碼：已連上的 AI 或裝置不能自己把別人踢掉
        if (!(b.current_password && await AUTH.checkPassword(b.current_password))) return json(res, 401, { error: b.current_password ? '目前的密碼不對' : '要先輸入目前的網站密碼', locked: true });
      }
      await CONN.remove(row.id);
      return json(res, 200, { ok: true });
    }
    if (op === 'password') {
      const cur = await AUTH.connOf(req).catch(() => null), keep = cur && cur.ok && !CONN.isAI(cur.p.via) ? cur.id : ''; // 改密碼的這台裝置沿用原來那一列
      const out = await AUTH.setPassword(b, req);
      if (out.locked) { const id = keep || await AUTH.webConn(req); await AUTH.setViewCookie(res, remember, id); out.token = await AUTH.issueWeb(req, id); }
      else AUTH.clearViewCookie(res);
      return json(res, 200, out);
    }
    if (op === 'viewlock') {
      if (!(await AUTH.isLocked())) return json(res, 400, { error: '要先設定網站密碼' });
      if (!(b.current_password && await AUTH.checkPassword(b.current_password))) return json(res, 401, { error: b.current_password ? '目前的密碼不對' : '要先輸入目前的網站密碼', locked: true });
      const out = await AUTH.setViewLock(!!b.enabled);
      if (out.view_locked) { const c = await AUTH.connOf(req); await AUTH.setViewCookie(res, remember, c && c.ok ? c.id : ''); }
      return json(res, 200, out);
    }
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
