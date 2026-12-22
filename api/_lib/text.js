/* ---------- 文字：AI 用純文字與 [文字](網址)，存成安全 HTML ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function toHtml(text) {
  const links = [];
  let s = String(text ?? '').trim().replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => { links.push([t, u]); return `\u0000${links.length - 1}\u0000`; });
  s = esc(s).replace(/https?:\/\/[^\s<>"'（）)]+/g, u => `<a href="${esc(u.replace(/&amp;/g, '&'))}" target="_blank" rel="noopener noreferrer">${u}</a>`);
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => { const [t, u] = links[+i]; return `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>`; });
}
function toText(html) {
  return String(html ?? '')
    .replace(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/g, (_, u, t) => { u = u.replace(/&amp;/g, '&'); t = t.replace(/<[^>]+>/g, ''); return t && t !== u ? `[${t}](${u})` : u; })
    .replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}
// 巢狀清單：「- 」（或 1.）開頭的行保留前面的縮排（tab 與全形空白算兩格），子項才不會被攤平；其他行照舊去掉頭尾空白
const LIST_LEAD = /^([ \t\u3000]+)(?=(?:[-*+•・]|\d+[.、])[ \t]+\S)/;
const lead = s => { const m = String(s ?? '').match(LIST_LEAD); return m ? ' '.repeat([...m[1]].reduce((n, c) => n + (c === '\t' || c === '\u3000' ? 2 : 1), 0)) : ''; };
// 每個「- 」行的層級（0 是最外層），用來檢查譯文的巢狀結構跟原文一樣
function listDepths(v) {
  const out = [], st = [];
  for (const l of (Array.isArray(v) ? v : [v]).flatMap(x => String(x ?? '').split(/\r?\n|<br\s*\/?\s*>/i))) {
    const t = toText(l); if (!/^(?:[-*+•・]|\d+[.、])[ \t]+\S/.test(t)) continue;
    const w = lead(l).length; while (st.length && st[st.length - 1] >= w) st.pop(); out.push(st.length); st.push(w);
  }
  return out;
}
const toMultilineText = html => String(html ?? '').split(/\r?\n|<br\s*\/?\s*>/i).map(l => lead(l) + toText(l)).join('\n').replace(/^\n+|\s+$/g, '');
const plainIn = t => esc(String(t ?? '').trim());
const listIn = v => (Array.isArray(v) ? v : String(v ?? '').split('\n')).map(s => String(s ?? '').replace(/\s+$/, '')).filter(s => s.trim()).map(s => lead(s) + toHtml(s));

module.exports = { esc, toHtml, toText, toMultilineText, plainIn, listIn, lead, listDepths };
