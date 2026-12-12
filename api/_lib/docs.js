// docs/ 範本：把 {{SITE}}、{{NAME}}、{{LABEL}} 等換成這個網站自己的值（/ai、/skill.md、get_guide 共用）
const fs = require('fs');
const path = require('path');
const { SITE, MCP_NAME, TEMPLATE_REPO } = require('./env');
const ST = require('./settings');

const DOCS = path.join(__dirname, '..', '..', 'docs');

async function vars() {
  let t = {};
  try { t = await ST.tripBrief(); } catch (e) { /* 資料庫還沒設定好時用通用名稱 */ }
  const short = t.title || '旅行行程';
  const md = d => (d ? `${+d.slice(0, 4)}/${+d.slice(5, 7)}/${+d.slice(8, 10)}` : '');
  return {
    SITE, NAME: MCP_NAME, REPO: TEMPLATE_REPO, SHORT: short,
    LABEL: [t.travelers, short].filter(Boolean).join(' '),
    DATES: t.start_date ? `${md(t.start_date)} – ${md(t.end_date) || '?'}` : '日期未定',
    // claude.ai 官方的「新增自訂連接器」預填連結：名稱與網址都填好，使用者按「新增」即可
    ADD_LINK: `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent(short)}&connectorUrl=${encodeURIComponent(SITE + '/mcp')}`,
    THEME: (t.theme && t.theme.resolved && t.theme.resolved.colors && t.theme.resolved.colors.background) || '#e4eadd',
  };
}
const fill = (s, v, json) => s.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in v ? (json ? JSON.stringify(String(v[k])).slice(1, -1) : v[k]) : m));
const read = file => fs.readFileSync(path.join(DOCS, file), 'utf8');

// 使用手冊：整份，或只回傳某一節（topic 可給節號「4」或關鍵字「交通」）
async function guideText() { return fill(read('skill.md'), await vars()); }
async function getGuide({ topic } = {}) {
  const text = await guideText();
  const body = text.replace(/^---[\s\S]*?---\n/, '');
  const parts = body.split(/\n(?=## )/);
  const sections = parts.filter(p => p.startsWith('## ')).map(p => p.split('\n')[0].slice(3));
  const base = { url: `${SITE}/skill.md`, sections };
  if (!topic) return { ...base, guide: body.trim() };
  const q = String(topic).trim();
  const secs = parts.filter(p => p.startsWith('## ')), lq = q.toLowerCase(), head = p => p.split('\n')[0].toLowerCase();
  // 節號只比對標題；關鍵字先比對標題，沒有才找內文
  const hit = /^\d+$/.test(q) ? secs.filter(p => p.startsWith(`## ${q}.`))
    : (secs.filter(p => head(p).includes(lq)).length ? secs.filter(p => head(p).includes(lq)) : secs.filter(p => p.toLowerCase().includes(lq)));
  if (!hit.length) return { ...base, guide: body.trim(), note: `找不到「${q}」這一節，回傳整份手冊` };
  return { ...base, topic: q, guide: hit.map(s => s.replace(/\n---\s*$/, '').trim()).join('\n\n') };
}

module.exports = { vars, fill, read, guideText, getGuide };
