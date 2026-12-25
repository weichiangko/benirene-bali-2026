// 雲端配對（OAuth 2.0 Device Authorization Grant，RFC 8628）：給收不到 localhost 回呼的雲端 AI（例如 ChatGPT Dot）。
//   1. AI：POST /oauth/device_authorization {client_id} → device_code（AI 自己留著）、user_code 與核准網址（給使用者）
//   2. 使用者：打開 /api/pair?code=<user_code>，比對代碼、輸入網站密碼、按「允許」
//   3. AI：每 interval 秒 POST /oauth/token {grant_type, device_code, client_id}，核准後拿到和一般登入一樣的權杖
// 狀態放在既有的 app_secrets（只有伺服器讀得到），不用新資料表：
//   device:<device_code 的 SHA-256>  只存雜湊，不存 device_code、user_code 或權杖原文；權杖在兌換的那一刻才簽發
//   rate:<類別>:<來源的雜湊>:<亂數>   速率限制，過期自動清掉
// 核准頁刻意放在 /api/ 底下：網站的 service worker 不處理 /api/，不會把配對頁存成離線版。
const crypto = require('crypto');
const { SITE } = require('./env');
const AUTH = require('./auth');

const GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const TTL = 15 * 60; // 配對有效時間
const INTERVAL = 5; // 輪詢間隔（秒）
const WIN = 10 * 60; // 速率限制的時間窗
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ'; // RFC 8628 建議的字母（沒有母音與易混淆的字），8 碼約 34 位元
// 時間窗內的上限：[同一個來源, 全部來源合計]
const LIMITS = { new: [10, 60], code: [20, 300], pw: [10, 60], try: [5, Infinity] };

const now = () => Math.floor(Date.now() / 1000);
const enc = encodeURIComponent;
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const hashUser = code => AUTH.mac(`user_code:${code}`); // user_code 比較短，用伺服器金鑰做 HMAC，拿到資料庫也反推不出來
const fail = (error, d, status = 400, retry) => { const e = new Error(d || error); e.oauth = error; e.status = status; e.retry = retry; throw e; };
const normCode = s => { const c = String(s || '').toUpperCase().replace(/[^A-Z]/g, ''); return c.length === 8 && [...c].every(x => LETTERS.includes(x)) ? c : ''; };
const show = c => `${c.slice(0, 4)}-${c.slice(4)}`;

// 來源 IP（Vercel 會覆寫這些標頭，用戶端不能假造）；只存雜湊。IPv6 以 /64 為單位
function source(req) {
  const h = req.headers || {};
  let ip = String(h['x-real-ip'] || h['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (ip.includes(':')) ip = ip.split(':').slice(0, 4).join(':');
  return AUTH.mac(`ip:${ip}`).then(x => x.slice(0, 24));
}

// 用掉一次額度：先寫入再計數，同時進來的請求也不會超過上限。回傳那筆的 key；超過上限回傳 null
const count = async (prefix, max) => (await AUTH.svc(`app_secrets?k=like.${enc(prefix)}*&v->>exp=gt.${now()}&select=k&limit=${max + 1}`)).length;
async function take(kind, who) {
  const [each, all] = LIMITS[kind], mine = `rate:${kind}:${who}:`, every = `rate:${kind}:`;
  if (await count(mine, each) >= each || (all < Infinity && await count(every, all) >= all)) return null;
  const k = mine + crypto.randomBytes(8).toString('hex');
  await AUTH.svc('app_secrets', { method: 'POST', body: { k, v: { exp: String(now() + (kind === 'try' ? TTL : WIN)) } } });
  if (await count(mine, each) > each || (all < Infinity && await count(every, all) > all)) return null;
  return k;
}
const untake = (...ks) => Promise.all(ks.filter(Boolean).map(k => AUTH.delSecret(k).catch(() => {})));

// 只在狀態符合時才改（資料庫一次完成），核准、拒絕、輪詢同時發生也不會互相蓋掉
const update = (k, cond, v) => AUTH.svc(`app_secrets?k=eq.${enc(k)}&${Object.entries(cond).map(([f, x]) => `v->>${f}=eq.${enc(x)}`).join('&')}`, { method: 'PATCH', body: { v }, prefer: 'return=representation' });

const cleanName = s => String(s || '').replace(/[\p{Cc}\p{Cf}<>]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60);

// ---- 1. AI 發起配對 ----
async function start(req, body, findClient, clientHash) {
  if (!body.client_id) fail('invalid_request', '缺少 client_id：先用 /oauth/register 註冊');
  if (!(await take('new', await source(req)))) fail('temporarily_unavailable', '配對次數太多，請 10 分鐘後再試', 429, WIN);
  const c = await findClient(body.client_id);
  if (!c) fail('invalid_client', 'client_id 無效，請重新註冊');
  if (!c.device) fail('unauthorized_client', `這個 client_id 沒有註冊配對用的 grant_types（${GRANT}），請重新註冊`);
  const t = now();
  await Promise.all([ // 順手清掉過期的紀錄（過期的配對多留一小時，讓 AI 還問得到 expired_token）
    AUTH.svc(`app_secrets?k=like.device%3A*&v->>exp=lt.${t - 3600}`, { method: 'DELETE' }).catch(() => {}),
    AUTH.svc(`app_secrets?k=like.rate%3A*&v->>exp=lt.${t}`, { method: 'DELETE' }).catch(() => {}),
  ]);
  const device = crypto.randomBytes(32).toString('base64url');
  const user = Array.from({ length: 8 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('');
  await AUTH.svc('app_secrets', { method: 'POST', body: { k: `device:${sha(device)}`, v: {
    st: 'pending', uc: await hashUser(user), c: clientHash(c.id), n: cleanName(c.name), cc: String(req.headers['x-vercel-ip-country'] || '').slice(0, 2),
    iat: String(t), exp: String(t + TTL), last: '0', iv: String(INTERVAL),
  } } });
  return {
    device_code: device, user_code: show(user),
    verification_uri: `${SITE}/api/pair`, verification_uri_complete: `${SITE}/api/pair?code=${show(user)}`,
    expires_in: TTL, interval: INTERVAL,
  };
}

// ---- 3. AI 輪詢，核准後兌換一次 ----
async function redeem(body, clientHash, issue) {
  if (!body.device_code || !body.client_id) fail('invalid_request', '缺少 device_code 或 client_id');
  const k = `device:${sha(body.device_code)}`;
  const v = await AUTH.getSecret(k);
  if (!v || v.c !== clientHash(body.client_id)) fail('invalid_grant', '配對無效或已經兌換過，請重新配對');
  if (+v.exp <= now()) fail('expired_token', '配對已過期，請重新配對');
  if (v.st === 'denied') fail('access_denied', '使用者沒有允許這次配對');
  if (v.st === 'pending') {
    const t = Date.now(), early = t - +v.last < +v.iv * 1000 - 500; // 留半秒給網路誤差
    const iv = early ? +v.iv + 5 : +v.iv;
    // 用上次輪詢時間當條件：兩個輪詢同時到，只有一個算數，另一個當成太快
    const won = await update(k, { st: 'pending', last: v.last }, { ...v, last: String(t), iv: String(iv) });
    if (early || !won.length) fail('slow_down', `輪詢太快，請改成每 ${early ? iv : iv + 5} 秒一次`);
    fail('authorization_pending', '等使用者在核准頁按「允許」');
  }
  // 刪掉紀錄的人才拿得到權杖：同時兌換也只有一個成功
  const gone = await AUTH.svc(`app_secrets?k=eq.${enc(k)}&v->>st=eq.approved`, { method: 'DELETE', prefer: 'return=representation' });
  if (!Array.isArray(gone) || gone.length !== 1) fail('invalid_grant', '這次配對已經兌換過，請重新配對');
  if (gone[0].v.ver !== await AUTH.passwordVersion(true)) fail('invalid_grant', '網站密碼已變更，請重新配對');
  return issue('device', { name: v.n });
}

// ---- 2. 使用者核准頁 ----
const T = {
  zh: {
    lang: 'zh-Hant', other: ['en', 'English'], tab: '連接 AI',
    enterH: '連接 AI', enterP: '輸入 AI 提供的 8 碼代碼。', codeL: '代碼', next: '繼續',
    who: n => (n ? `「${n}」` : '這個 AI'), h: n => `連接${n}？`, p: t => `允許後可檢視及編輯「${t}」，包含旅費與附件。`,
    check: '核對代碼', same: n => `須與${n}提供的代碼相同。`, pw: '輸入網站密碼', show: '顯示', hide: '隱藏', yes: '允許', no: '拒絕',
    warn: '如果這不是你發起的連線，請選擇「拒絕」。',
    okH: '已連線', okP: n => `請返回${n}。如果沒有自動繼續，請回覆「已允許」。`, noH: '已拒絕連線', noP: n => `${n}未取得存取權限。你可以關閉此頁。`,
    badCode: '代碼無效或已過期。請重新輸入，或向 AI 索取新代碼。', badPw: '密碼錯誤，請重新輸入。',
    tooMany: '嘗試次數過多，請於 10 分鐘後再試。', dead: '密碼錯誤次數過多，這次連線已取消。請向 AI 索取新代碼。', err: '發生錯誤，請稍後再試。', cross: '無法驗證這次連線，請重新開啟 AI 提供的連結。',
  },
  en: {
    lang: 'en', other: ['zh', '中文'], tab: 'Connect an AI',
    enterH: 'Connect an AI', enterP: 'Enter the 8-letter code from your AI.', codeL: 'Code', next: 'Continue',
    who: n => (n ? `“${n}”` : 'this AI'), h: n => `Allow ${n} to connect?`, p: t => `It will be able to view and edit “${t}”, including costs and attachments.`,
    check: 'Check the code', same: n => `It must match the code from ${n}.`, pw: 'Enter the site password', show: 'Show', hide: 'Hide', yes: 'Allow', no: 'Deny',
    warn: 'If you didn’t start this connection, select Deny.',
    okH: 'Connected', okP: n => `Return to ${n}. If it doesn’t continue on its own, reply “Allowed”.`, noH: 'Connection denied', noP: n => `Access was not granted to ${n}. You can close this page.`,
    badCode: 'This code is invalid or has expired. Enter it again, or ask your AI for a new one.', badPw: 'Incorrect password. Try again.',
    tooMany: 'Too many attempts. Try again in 10 minutes.', dead: 'Too many incorrect passwords. This connection was cancelled. Ask your AI for a new code.', err: 'Something went wrong. Try again later.', cross: 'This connection could not be verified. Open the link from your AI again.',
  },
};
function langOf(req, q) {
  if (T[q.lang]) return q.lang;
  const first = String(req.headers['accept-language'] || 'zh').split(',')[0].trim().toLowerCase();
  return first.startsWith('zh') || first === '*' ? 'zh' : 'en';
}

async function findPending(code) {
  const rows = await AUTH.svc(`app_secrets?k=like.device%3A*&v->>uc=eq.${await hashUser(code)}&v->>st=eq.pending&v->>exp=gt.${now()}&select=k,v`);
  return rows.length === 1 ? rows[0] : null;
}

function view({ esc, style, title }, lang, { h, p = '', body = '', code }) {
  const t = T[lang];
  const alt = `/api/pair?${code ? `code=${enc(code)}&` : ''}lang=${t.other[0]}`;
  return `<!doctype html><html lang="${t.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex"><title>${esc(t.tab)}｜${esc(title)}</title><link rel="icon" href="/icon-192.png">
<style>${style}
h1{overflow-wrap:anywhere;text-wrap:balance}main p{text-wrap:pretty}h2{margin:0 0 2px;text-align:left;font-size:15px;font-weight:600}form label{font-size:15px}
.hint{margin:0 0 8px;text-align:left;font-size:14px;overflow-wrap:anywhere}
.code{margin:0 0 20px;padding:14px;border-radius:14px;background:var(--bg);font:600 26px/1.2 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.08em}
.warn{font-size:14px;color:var(--ink)}
.pw input[name=code]{text-transform:uppercase;letter-spacing:.08em;padding-right:14px}
button.no{width:100%;margin-top:10px;font:inherit;font-weight:600;font-size:16px;padding:13px;border:1.5px solid var(--line);border-radius:999px;background:none;color:var(--ink);cursor:pointer}
:is(button,a):focus-visible{outline:3px solid var(--green);outline-offset:2px}
.foot a{color:inherit;display:inline-block;padding:8px}
</style></head><body><main><div class="card">
<img class="icon" src="/apple-touch-icon.png" alt="">
<h1>${esc(h)}</h1>${p ? `\n<p>${p}</p>` : ''}
${body}
<p class="foot"><a href="${esc(alt)}" lang="${T[t.other[0]].lang}">${t.other[1]}</a></p>
</div></main></body></html>`;
}

async function pair(req, res, body, ui) {
  const post = req.method === 'POST', q = post ? body : (req.query || {});
  const lang = langOf(req, q), t = T[lang], { esc } = ui;
  const out = (status, o) => {
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
    ui.htmlOut(res, status, view(ui, lang, o));
  };
  const enter = (status, error, val = '') => out(status, { h: t.enterH, p: esc(t.enterP), body: `<form class="${error ? 'err' : ''}" method="get" action="/api/pair"><input type="hidden" name="lang" value="${lang}">
<label for="c">${t.codeL}</label><div class="pw"><input id="c" name="code" type="text" value="${esc(val)}" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="12" placeholder="XXXX-XXXX" required autofocus></div>
<div class="msg" role="alert">${error ? esc(error) : ''}</div><button class="go" type="submit">${t.next}</button></form>` });
  try {
    if (post && req.headers['sec-fetch-site'] === 'cross-site') return enter(403, t.cross); // 別的網站不能替使用者送出表單
    if (!post && !q.code) return enter(200);
    const code = normCode(q.code), who = await source(req);
    const lim = await take('code', who); // 猜代碼有上限；找得到就把這次額度還回去
    if (!lim) return enter(429, t.tooMany);
    const row = code ? await findPending(code) : null;
    if (!row) return enter(404, t.badCode, String(q.code || '').slice(0, 12));
    await untake(lim);
    const v = row.v, locked = await AUTH.isLocked();
    const name = t.who(v.n), n = locked ? ['1. ', '2. '] : ['', ''];
    const confirm = (status, error) => out(status, { h: t.h(name), code: show(code), p: esc(t.p((lang === 'en' && ui.titleEn) || ui.title)), body: `<h2>${n[0]}${t.check}</h2>
<p class="hint">${esc(t.same(name))}</p><div class="code">${show(code)}</div>
<form class="${error ? 'err' : ''}" method="post" action="/api/pair"><input type="hidden" name="code" value="${show(code)}"><input type="hidden" name="lang" value="${lang}">
${locked ? `<label for="pw">${n[1]}${t.pw}</label><div class="pw"><input id="pw" name="password" type="password" autocomplete="current-password" required enterkeyhint="go"><button type="button" class="show" onclick="var i=document.getElementById('pw'),s=i.type==='password';i.type=s?'text':'password';this.textContent=s?'${t.hide}':'${t.show}'">${t.show}</button></div>` : ''}
<div class="msg" role="alert">${error ? esc(error) : ''}</div>
<button class="go" type="submit" name="action" value="approve">${t.yes}</button><button class="no" type="submit" name="action" value="deny" formnovalidate>${t.no}</button></form>
<p class="foot warn">${t.warn}</p>` });
    if (!post) return confirm(200);
    const deny = () => update(row.k, { st: 'pending' }, { ...v, st: 'denied' });
    if (q.action === 'deny') { await deny(); return out(200, { h: t.noH, p: esc(t.noP(name)) }); }
    if (q.action !== 'approve') return confirm(400);
    let a, b;
    if (locked) {
      a = await take('pw', who);
      if (!a) return confirm(429, t.tooMany);
      b = await take('try', row.k.slice(-24));
      if (!b) { await deny(); return enter(429, t.dead); }
      await AUTH.passwordVersion(true); // 用最新的密碼比對，不用幾秒前的快取
      if (!(await AUTH.checkPassword(q.password))) return confirm(401, t.badPw);
    }
    const ok = await update(row.k, { st: 'pending' }, { ...v, st: 'approved', ver: await AUTH.passwordVersion() });
    await untake(a, b);
    return ok.length ? out(200, { h: t.okH, p: esc(t.okP(name)) }) : enter(409, t.badCode);
  } catch (e) { return enter(500, t.err); }
}

module.exports = { GRANT, start, redeem, pair };
