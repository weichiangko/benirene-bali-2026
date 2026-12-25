// MCP 的標準登入（OAuth 2.1 + PKCE）：AI 用戶端（Claude、ChatGPT…）要修改時會跳出這個網站的解鎖頁，
// 使用者輸入一次修改密碼，用戶端就記住通行證，之後不用再輸入。伺服器不存狀態：client_id、code、token 都是簽章。
const crypto = require('crypto');
const { SITE, MCP_NAME } = require('./env');
const AUTH = require('./auth');
const DEV = require('./device');
const CONN = require('./conn');

const now = () => Math.floor(Date.now() / 1000);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const REFRESH_TTL = 2 * 365 * 86400;

const resourceMetadata = () => ({
  resource: `${SITE}/mcp`,
  authorization_servers: [SITE],
  scopes_supported: ['edit'],
  bearer_methods_supported: ['header'],
  resource_name: `${MCP_NAME}（修改需要密碼）`,
  resource_documentation: `${SITE}/ai`,
});
const serverMetadata = () => ({
  issuer: SITE,
  authorization_endpoint: `${SITE}/oauth/authorize`,
  token_endpoint: `${SITE}/oauth/token`,
  registration_endpoint: `${SITE}/oauth/register`,
  device_authorization_endpoint: `${SITE}/oauth/device_authorization`,
  response_types_supported: ['code'],
  grant_types_supported: ['authorization_code', 'refresh_token', DEV.GRANT],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['none'],
  scopes_supported: ['edit'],
  client_id_metadata_document_supported: true,
});
// MCP 回 401 時附上的標頭：告訴 AI 用戶端去哪裡登入
const challenge = () => `Bearer resource_metadata="${SITE}/.well-known/oauth-protected-resource/mcp", scope="edit"`;

// https、本機 http，或 App 自訂的網址（cursor://、vscode:// 等）；不接受 javascript:／data: 等危險網址與一般 http
const okRedirect = u => { try { const x = new URL(u); if (/^(javascript|data|file|vbscript|blob):$/i.test(x.protocol)) return false; if (x.protocol === 'http:') return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(x.hostname); return true; } catch { return false; } };

// 動態註冊：client_id 本身就是簽章過的 redirect_uris（不用存資料庫）
async function register(body = {}) {
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.map(String).filter(okRedirect).slice(0, 10) : [];
  const device = Array.isArray(body.grant_types) && body.grant_types.includes(DEV.GRANT); // 雲端配對不需要 redirect_uris
  if (!uris.length && !device) { const e = new Error('invalid_redirect_uri'); e.oauth = 'invalid_redirect_uri'; throw e; }
  const name = String(body.client_name || '').slice(0, 60);
  const client_id = await AUTH.sign({ t: 'client', r: uris, n: name, ...(device ? { d: 1 } : {}) });
  return {
    client_id, client_id_issued_at: now(), redirect_uris: uris, client_name: name || undefined,
    token_endpoint_auth_method: 'none', grant_types: [...(uris.length ? ['authorization_code'] : []), 'refresh_token', ...(device ? [DEV.GRANT] : [])], response_types: uris.length ? ['code'] : [],
  };
}

// 查用戶端：簽章 client_id，或 https 網址（Client ID Metadata Document）
async function client(id) {
  id = String(id || '');
  if (/^https:\/\//.test(id)) {
    try {
      const r = await fetch(id, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000) });
      if (!r.ok) return null;
      const doc = await r.json();
      if (doc.client_id !== id) return null;
      return { id, uris: (doc.redirect_uris || []).map(String), name: String(doc.client_name || new URL(id).hostname).slice(0, 60), device: Array.isArray(doc.grant_types) && doc.grant_types.includes(DEV.GRANT) };
    } catch { return null; }
  }
  const p = await AUTH.unsign(id);
  return p && p.t === 'client' ? { id, uris: p.r || [], name: p.n || '', device: !!p.d } : null;
}
const clientHash = id => crypto.createHash('sha256').update(String(id)).digest('base64url').slice(0, 16);

// 顯示用的 AI 名稱
const AI_NAMES = [[/claude/i, 'Claude'], [/chatgpt|openai/i, 'ChatGPT'], [/codex/i, 'Codex'], [/gemini|google/i, 'Gemini'], [/cursor/i, 'Cursor'], [/copilot|vscode/i, 'GitHub Copilot'], [/antigravity/i, 'Antigravity'], [/windsurf/i, 'Windsurf']];
function aiLabel(c, redirect) {
  const s = `${c.name} ${redirect}`;
  const m = AI_NAMES.find(([re]) => re.test(s));
  return m ? m[1] : (c.name || (() => { try { return new URL(redirect).hostname; } catch { return 'AI'; } })());
}

async function tripInfo() {
  try {
    const ST = require('./settings');
    const t = await ST.tripBrief();
    const en = (t && t.translations && t.translations.en) || {};
    return { title: [t && t.travelers, t && t.title].filter(Boolean).join(' ') || '旅行行程', titleEn: en.title ? [en.travelers || t.travelers, en.title].filter(Boolean).join(' ') : '' };
  } catch { return { title: '旅行行程' }; }
}

// 解鎖頁與配對頁共用的樣式（和網站一樣的米白底、深綠按鈕）
const STYLE = `
:root{--bg:#f5f2ea;--paper:#fffdf8;--ink:#223c35;--muted:#5d6c65;--green:#214f43;--line:#dce1d6;--err:#a3402c}
*{box-sizing:border-box}html,body{margin:0;min-height:100%;background:var(--bg);color:var(--ink);font:16px/1.5 -apple-system,system-ui,'PingFang TC','Noto Sans TC',sans-serif;-webkit-font-smoothing:antialiased}
main{min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:max(24px,env(safe-area-inset-top)) 20px max(24px,env(safe-area-inset-bottom))}
.card{width:100%;max-width:380px;background:var(--paper);border:1px solid var(--line);border-radius:24px;padding:32px 26px 26px;box-shadow:0 18px 50px rgba(34,60,53,.10);text-align:center}
.icon{width:64px;height:64px;border-radius:22.5%;box-shadow:0 6px 18px rgba(0,0,0,.14)}
h1{font:600 21px/1.3 Georgia,'Songti TC','Noto Serif TC',serif;margin:18px 0 6px;letter-spacing:.01em}
p{margin:0 0 20px;color:var(--muted);font-size:15px}
b{color:var(--ink);font-weight:600}
label{display:block;text-align:left;font-size:14px;font-weight:600;margin:0 0 6px}
.pw{position:relative}
input[type=password],input[type=text]{width:100%;font:inherit;font-size:17px;padding:13px 52px 13px 14px;border:1.5px solid var(--line);border-radius:14px;background:#fff;color:var(--ink);outline:none;transition:border-color .15s}
input:focus{border-color:var(--green)}
.err input{border-color:var(--err)}
.show{position:absolute;right:6px;top:50%;transform:translateY(-50%);border:0;background:none;color:var(--muted);font:inherit;font-size:14px;padding:8px 10px;cursor:pointer}
.msg{min-height:22px;margin:8px 2px 14px;text-align:left;font-size:14px;color:var(--err)}
button.go{width:100%;font:inherit;font-weight:600;font-size:16px;padding:14px;border:0;border-radius:999px;background:var(--green);color:#fff;cursor:pointer;transition:transform .1s,opacity .15s}
button.go:active{transform:scale(.98)}button.go[disabled]{opacity:.6}
.foot{margin:16px 0 0;font-size:13px;color:var(--muted)}
@keyframes shake{0%,100%{transform:none}20%,60%{transform:translateX(-6px)}40%,80%{transform:translateX(6px)}}
.err .pw{animation:shake .35s}
@media (prefers-reduced-motion:reduce){.err .pw{animation:none}}
`;
// 解鎖頁
function page({ title, ai, fields, error, locked }) {
  const hidden = Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('');
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex"><title>解鎖修改｜${esc(title)}</title><link rel="icon" href="/icon-192.png">
<style>${STYLE}</style></head><body><main><form class="card${error ? ' err' : ''}" method="post" action="/oauth/authorize" autocomplete="on">
<img class="icon" src="/apple-touch-icon.png" alt="">
<h1>${locked ? '輸入修改密碼' : '允許修改'}</h1>
<p><b>${esc(ai)}</b> 想要修改「${esc(title)}」。${locked ? '輸入一次密碼，之後這個 AI 就會記住。' : '這個網站還沒有設定修改密碼。'}</p>
${hidden}
${locked ? `<label for="pw">修改密碼</label><div class="pw"><input id="pw" name="password" type="password" autocomplete="current-password" required autofocus enterkeyhint="go"><button type="button" class="show" aria-label="顯示密碼" onclick="var i=document.getElementById('pw');var s=i.type==='password';i.type=s?'text':'password';this.textContent=s?'隱藏':'顯示';this.setAttribute('aria-label',s?'隱藏密碼':'顯示密碼')">顯示</button></div>
<div class="msg" role="alert">${error ? esc(error) : ''}</div>` : '<div class="msg"></div>'}
<button class="go" type="submit" onclick="var f=this.form;if(f.checkValidity()){this.disabled=true;this.textContent='解鎖中…';f.submit()}">${locked ? '解鎖' : '允許'}</button>
<p class="foot">不知道密碼？請問網站主人。</p>
</form></main></body></html>`;
}

const FIELDS = ['client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method', 'scope', 'resource', 'response_type'];
function sendRedirect(res, uri, params) {
  const u = new URL(uri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') u.searchParams.set(k, v);
  res.statusCode = 302; res.setHeader('Location', u.toString()); res.setHeader('Cache-Control', 'no-store'); res.end();
}
const htmlOut = (res, status, html) => { res.statusCode = status; res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Frame-Options', 'DENY'); res.end(html); };

async function authorize(req, res) {
  const src = req.method === 'POST' ? (req.body || {}) : (req.query || {});
  const f = Object.fromEntries(FIELDS.map(k => [k, String(src[k] || '')]));
  const c = await client(f.client_id);
  if (!c) return htmlOut(res, 400, '<p>這個 AI 用戶端沒有註冊（client_id 無效）。請在 AI 裡重新連線。</p>');
  if (!c.uris.includes(f.redirect_uri)) return htmlOut(res, 400, '<p>redirect_uri 不符，請在 AI 裡重新連線。</p>');
  if (f.response_type && f.response_type !== 'code') return sendRedirect(res, f.redirect_uri, { error: 'unsupported_response_type', state: f.state });
  if (!f.code_challenge || (f.code_challenge_method && f.code_challenge_method !== 'S256')) return sendRedirect(res, f.redirect_uri, { error: 'invalid_request', error_description: 'PKCE S256 required', state: f.state });
  const locked = await AUTH.isLocked();
  const { title } = await tripInfo();
  const ai = aiLabel(c, f.redirect_uri);
  if (req.method !== 'POST') return htmlOut(res, 200, page({ title, ai, fields: f, locked }));
  if (locked && !(await AUTH.checkPassword(src.password))) return htmlOut(res, 401, page({ title, ai, fields: f, locked, error: '密碼不對，再試一次。' }));
  const code = await AUTH.sign({ t: 'code', c: clientHash(c.id), r: f.redirect_uri, ch: f.code_challenge, i: CONN.newId(), n: CONN.clean(ai), exp: now() + 300 });
  sendRedirect(res, f.redirect_uri, { code, state: f.state, iss: SITE });
}

// 每個連線有自己的代號（i），換新權杖時沿用，網站上才能單獨移除它（見 conn.js）
async function issueTokens(via, { id = CONN.newId(), name = '' } = {}) {
  const who = { via, i: id, ...(name ? { n: name } : {}) };
  const access = await AUTH.issueEdit(who);
  const ver = (await AUTH.unsign(access)).v, exp = now() + REFRESH_TTL;
  await CONN.record(id, { via, n: name, ver, exp: String(exp) });
  return { access_token: access, token_type: 'Bearer', expires_in: 400 * 86400, refresh_token: await AUTH.sign({ t: 'refresh', v: ver, ...who, exp }), scope: 'edit' };
}

async function token(body = {}) {
  if (body.grant_type === DEV.GRANT) return DEV.redeem(body, clientHash, issueTokens);
  const fail = (error, d) => { const e = new Error(d || error); e.oauth = error; throw e; };
  if (body.grant_type === 'authorization_code') {
    const p = await AUTH.unsign(body.code);
    if (!p || p.t !== 'code') fail('invalid_grant', '授權碼無效或過期');
    if (body.client_id && clientHash(body.client_id) !== p.c) fail('invalid_grant', 'client_id 不符');
    if (body.redirect_uri && body.redirect_uri !== p.r) fail('invalid_grant', 'redirect_uri 不符');
    const ch = crypto.createHash('sha256').update(String(body.code_verifier || '')).digest('base64url');
    if (ch !== p.ch) fail('invalid_grant', 'PKCE 驗證失敗');
    if (p.i && await CONN.isGone(p.i, true)) fail('invalid_grant', '這個連線已被移除');
    return issueTokens('oauth', { id: p.i, name: p.n });
  } else if (body.grant_type === 'refresh_token') {
    const p = await AUTH.unsign(body.refresh_token);
    if (!p || p.t !== 'refresh') fail('invalid_grant', '請重新登入');
    // 換新通行證前確認密碼沒改過（refresh 也帶 ver）
    const probe = await AUTH.sign({ t: 'edit', v: p.v });
    if (!(await AUTH.validEdit(probe))) fail('invalid_grant', '修改密碼已變更，請重新輸入');
    const c = await CONN.idOfRefresh(p);
    if (c.gone) fail('invalid_grant', '這個連線已被網站的使用者移除，不能再使用。使用者要求時才重新配對，不要自行重連');
    return issueTokens(p.via || 'oauth', { id: c.id, name: p.n });
  }
  return fail('unsupported_grant_type');
}

// 雲端配對：AI 發起、使用者核准（細節在 device.js）
const deviceStart = (req, body) => DEV.start(req, body, client, clientHash);
const devicePair = async (req, res, body) => DEV.pair(req, res, body, { esc, htmlOut, style: STYLE, ...(await tripInfo()) });

module.exports = { resourceMetadata, serverMetadata, challenge, register, authorize, token, deviceStart, devicePair };
