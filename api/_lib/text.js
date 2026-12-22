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
const toMultilineText = html => String(html ?? '').split(/\r?\n|<br\s*\/?\s*>/i).map(toText).join('\n').trim();
const plainIn = t => esc(String(t ?? '').trim());
const listIn = v => (Array.isArray(v) ? v : String(v ?? '').split('\n')).map(s => String(s).trim()).filter(Boolean).map(toHtml);

module.exports = { esc, toHtml, toText, toMultilineText, plainIn, listIn };
