// 待辦的文字規則（所有寫入待辦的工具共用，沒讀手冊的 AI 也適用）：
// 1. 待辦的標題與說明只顯示純文字和連結，**粗體** 這類符號會原樣露出來，所以存之前拿掉。
// 2. 已經有子待辦的大項，說明（detail）不能再寫一份同樣的清單。
const { listDepths, toMultilineText } = require('./text');

const URL_RE = /https?:\/\/[^\s)）]+/g;
// 只拿掉成對的強調符號；「****1234」這種遮住的卡號、「5*3」、網址都不動
function clean(v) {
  const urls = [];
  let s = String(v ?? '').replace(URL_RE, u => { const tail = (u.match(/\*+$/) || [''])[0]; urls.push(u.slice(0, u.length - tail.length)); return `\u0000${urls.length - 1}\u0000${tail}`; });
  s = s.replace(/(?<!\*)(\*{2,3})(?=[^\s*])([^\n*]*(?:\*(?!\*)[^\n*]*)*)(?<![\s*])\1(?![*0-9A-Za-z])/g, '$2')
    .replace(/(?<![\w_])__(?=[^\s_])([^\n]*?[^\s_])__(?![\w_])/g, '$1')
    .replace(/(^|[\s（(「：:、])\*(?=[^\s*])([^\n*]*[^\s*])\*(?=$|[\s）)」：:、，。])/gm, '$1$2');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => urls[+i]);
}
const cleanFields = f => f && typeof f === 'object' && !Array.isArray(f) ? Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === 'string' ? clean(v) : v])) : f;
const cleanTr = tr => tr && typeof tr === 'object' && !Array.isArray(tr) ? Object.fromEntries(Object.entries(tr).map(([l, f]) => [l, cleanFields(f)])) : tr;

const BULLET = /^\s*(?:[-*+•・]|\d+[.、])\s+/;
const norm = t => {
  const s = clean(t).normalize('NFKC').replace(BULLET, '').replace(/^\s*(?:\[[ xX]?\]|[☐☑✓✔□])\s*/, '').toLowerCase();
  const strip = x => x.replace(/[\s:;,.、。]+/g, '');
  return strip(s.replace(/\([^)]*\)/g, '')) || strip(s);
};
// 一樣，或只差一兩個字（「兩人的牙刷」「牙刷」不算；「抗生素藥膏」「抗生素藥膏們」算）
const near = (a, b) => a === b || (a.length > 3 && b.length > 3 && (a.includes(b) || b.includes(a)) && Math.min(a.length, b.length) / Math.max(a.length, b.length) >= 0.75);

/* detail 裡跟子待辦重複的項目（回傳子待辦的標題；空陣列＝沒有重複）。
   算重複：獨立一行就是某個子待辦的名稱，或一行用頓號列出三個以上、而且大多是子待辦。兩項以上（只有一個子待辦時是一項）才算同一份清單。
   不算：帶連結的行、「護照：效期要六個月」這種說明、只借分組名稱當小標而底下是說明的條列。 */
function repeated(detail, titles) {
  const names = titles.map(t => [t, norm(t)]).filter(x => x[1]), hit = new Set();
  if (!names.length) return [];
  const find = t => { const n = norm(t); return n ? names.find(x => near(x[1], n)) : null; };
  const lines = toMultilineText(detail).split('\n').filter(l => l.trim()), depths = listDepths(detail);
  let b = 0;
  const rows = lines.map(l => ({ l, d: BULLET.test(l) ? depths[b++] ?? 0 : null }));
  rows.forEach(({ l, d }, i) => {
    if (/https?:\/\//.test(l)) return;
    const w = find(l);
    if (w && !(d !== null && rows[i + 1] && rows[i + 1].d > d)) hit.add(w[0]); // 分組名稱要看底下的項目，自己不算
    const parts = l.replace(BULLET, '').split(/[、,，;；]|[:：]/).map(x => x.trim()).filter(Boolean);
    if (parts.length >= 3) { const got = parts.map(find).filter(Boolean); if (got.length >= 3 && got.length >= parts.length * 0.6) got.forEach(x => hit.add(x[0])); }
  });
  return hit.size >= Math.min(2, names.length) ? [...hit] : [];
}

const LANG = { zh: '說明（detail）', en: '英文說明（translations.en.detail）' };
function refuse(id, subs, hits, lang = 'zh') {
  const list = [...subs].sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1)).slice(0, 40).map(k => `${k.id} ${k.title}`).join('\n') + (subs.length > 40 ? `\n…還有 ${subs.length - 40} 個` : '');
  const e = new Error(`沒有儲存：待辦 ${id} 已經有 ${subs.length} 個子待辦，這次的${LANG[lang] || LANG.zh}又寫了同一份清單（${hits.slice(0, 5).join('、')}${hits.length > 5 ? '…' : ''}），網站上會出現兩份。清單只寫在子待辦：
- 修改或勾選某一項：update_checklist_item，check_id 用那個子待辦的 id
- 增加一項：add_checklist_item，parent_id 用「${id}」或底下分組的 id
- 刪除一項：delete_checklist_item
detail 只寫不用勾的補充說明或連結；沒有要補充就不要傳 detail。現有的子待辦：
${list}`);
  e.code = 400; return e;
}
const TIP = '說明裡的分層條列不能勾選。如果這是要一項一項勾的清單，請改用 add_checklist_item 的 parent_id 建子待辦，不要寫在 detail。';
const nested = detail => listDepths(detail).some(d => d > 0);

module.exports = { clean, cleanFields, cleanTr, repeated, refuse, nested, TIP };
