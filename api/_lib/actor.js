// 這次修改是誰、用哪個 AI 做的：每個請求放進 AsyncLocalStorage，寫資料庫時帶 x-trip-actor 標頭，觸發器存進 history.actor
const { AsyncLocalStorage } = require('async_hooks');

const als = new AsyncLocalStorage();

// MCP 用戶端名稱（initialize 的 clientInfo.name 或 User-Agent）→ 好讀的 AI 名稱
const AI = [
  [/claude[-_ ]?code/i, 'Claude Code'], [/claude|anthropic/i, 'Claude'], [/openai|chatgpt|gpt/i, 'ChatGPT'], [/codex/i, 'Codex'],
  [/gemini|google/i, 'Gemini'], [/cursor/i, 'Cursor'], [/copilot|vscode|visual studio/i, 'GitHub Copilot'], [/windsurf|codeium/i, 'Windsurf'],
  [/perplexity/i, 'Perplexity'], [/mistral|le ?chat/i, 'Le Chat'], [/zed/i, 'Zed'], [/cline/i, 'Cline'], [/goose/i, 'Goose'], [/inspector/i, 'MCP Inspector'],
];
const aiName = s => { s = String(s || ''); if (!s) return ''; const m = AI.find(([re]) => re.test(s)); return m ? m[1] : s.split(/[\/\s(]/)[0].slice(0, 30); };
const clean = (s, n = 30) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);

// MCP 的 session id 帶著 initialize 時的用戶端名稱（伺服器不存狀態，靠用戶端每次回傳）
const sessionId = clientInfo => 't1.' + Buffer.from(JSON.stringify({ c: clean(clientInfo && clientInfo.name, 60), v: clean(clientInfo && clientInfo.version, 20) })).toString('base64url');
function fromSession(id) {
  if (!id || !String(id).startsWith('t1.')) return null;
  try { return JSON.parse(Buffer.from(String(id).slice(3), 'base64url').toString('utf8')); } catch { return null; }
}

// 由 HTTP 請求推斷：?who=名字（每個人的 MCP 網址可以不同）、session id 或 initialize 的 clientInfo、最後才看 User-Agent
function fromRequest(req, via, clientInfo) {
  const s = fromSession(req.headers['mcp-session-id']);
  const raw = (clientInfo && clientInfo.name) || (s && s.c) || '';
  const ai = aiName(raw) || aiName(req.headers['user-agent'] && /claude|openai|chatgpt|gemini|cursor|copilot|codex|perplexity|mistral/i.test(req.headers['user-agent']) ? req.headers['user-agent'] : '');
  const who = clean(req.query && (req.query.who || req.query.by));
  return { via, ...(who ? { who } : {}), ...(ai ? { ai } : {}) };
}

const run = (actor, fn) => als.run(actor, fn);
const current = () => als.getStore() || null;
const header = () => { const a = current(); return a ? { 'x-trip-actor': Buffer.from(JSON.stringify(a)).toString('base64') } : {}; };

// 給人看的「誰改的」：Ben 用 Claude、Claude、Irene（網站）、網站（iPhone）
function label(a) {
  if (!a) return '';
  if (a.via === 'web') return a.who ? `${a.who}（網站）` : `網站${a.device ? `（${a.device}）` : ''}`;
  if (a.who && a.ai) return `${a.who} 用 ${a.ai}`;
  return a.who || a.ai || (a.via === 'api' ? 'API' : 'AI');
}

module.exports = { run, current, header, label, fromRequest, sessionId, aiName };
