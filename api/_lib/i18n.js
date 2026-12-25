// 多國語言（伺服器端）：寫入時要求譯文、列出缺翻譯的內容、批次補翻譯。查詢與固定用語在 dist/i18n.js。
const I = require('../../dist/i18n.js');
const X = require('./text');
const CT = require('./checktext');

const targets = langs => langs.filter(l => l !== I.SOURCE);
const TARGET_LANGS = targets(Object.keys(I.LANGS));

// 譯文存成跟原文一樣的格式：items 的文字與說明段落是安全 HTML，其他是純文字
// 名稱、時間、類型這些欄位畫面上只顯示純文字：不帶連結
const PLAIN = new Set(['time', 'title', 'type', 'reserve', 'point_name']);
const noLink = (part, col) => I.kindOf(part, col) === 'h' && PLAIN.has(col);
function convert(part, col, v) {
  if (noLink(part, col)) return X.plainIn(X.toText(X.toHtml(v)));
  if (I.kindOf(part, col) === 'p') return String(v ?? '').trim();
  if (['food', 'booking', 'extra', 'rain', 'paragraphs'].includes(col)) return X.listIn(v);
  return X.toHtml(v);
}
const shown = (part, col, v) => (noLink(part, col) ? X.toText(v).replace(/\[([^\]]+)\]\(https?:[^)]*\)/g, '$1') : Array.isArray(v) ? v.map(X.toMultilineText) : X.toMultilineText(v));
const urls = v => (JSON.stringify(v).match(/https?:\/\/[^\s"'<>\\)）]+/g) || []).map(u => u.replace(/&amp;/g, '&').replace(/[.,;]+$/, ''));
// 譯文的基本檢查：不能空、不能還是中文、陣列行數要一樣、連結不能漏
function problem(part, col, src, out) {
  if (Array.isArray(src) !== Array.isArray(out)) return '格式要跟原文一樣';
  if (Array.isArray(src) && src.length !== out.length) return `要跟原文一樣是 ${src.length} 行（現在 ${out.length} 行）`;
  const s = Array.isArray(out) ? out.map(X.toText).join('') : X.toText(out);
  if (!s) return '是空的';
  if ((s.match(/[\u3400-\u9fff]/g) || []).length > s.length * 0.25) return '看起來還是中文';
  const ds = X.listDepths(src), dt = X.listDepths(out);
  if (ds.some(d => d > 0) && ds.join() !== dt.join()) return `巢狀清單的層次要跟原文一樣：原文每個「- 」行的層級是 ${ds.join(',')}（0 是最外層，每深一層前面多空兩格），譯文是 ${dt.join(',') || '沒有條列'}`;
  const have = new Set(urls(out)), lost = (noLink(part, col) ? [] : urls(src)).filter(u => !have.has(u));
  return lost.length ? `漏了連結 ${lost[0]}` : '';
}

// 網站開放的語言；資料庫還沒跑過 15_i18n.sql（沒有欄位可存）時回傳 null，照舊只存中文
async function languages() {
  const { rest } = require('./trip');
  const t = (await rest('trip?id=eq.main&select=*'))[0];
  return t && t.languages === undefined ? null : I.active(t);
}

/* 寫入前呼叫：把這次的文字與 translations 合併成新的 i18n。
   part：哪一種內容；changed：{ source: 修改後的內容, cols: 這次改到的欄位 }；row：目前的整列。
   有中文卻沒有譯文就丟錯，整筆不寫入，網站上的語言才會永遠同步。 */
function merge({ row, part, changed, translations, langs, base }) {
  const store = JSON.parse(JSON.stringify(base || (row && row.i18n) || {})), cols = I.FIELDS[part].cols, bad = [], missing = {};
  if (translations != null && (typeof translations !== 'object' || Array.isArray(translations))) throw new Error('translations 格式是 {"en": {"欄位": "譯文"}}');
  for (const l of Object.keys(translations || {})) if (!TARGET_LANGS.includes(l)) throw new Error(`translations 不支援語言「${l}」，目前支援：${TARGET_LANGS.join('、')}`);
  const src = changed.source;
  for (const lang of TARGET_LANGS) {
    const given = (translations || {})[lang] || {}, need = targets(langs).includes(lang), d = { ...(store[lang] || {}) };
    for (const name of Object.keys(given)) if (!Object.values(cols).includes(name)) bad.push(`${lang}.${name}：沒有這個欄位（可用：${Object.values(cols).join('、')}）`);
    for (const [col, name] of Object.entries(cols)) {
      const v = src[col];
      if (v == null || !I.hasCJK(v)) continue; // 沒有中文就不用翻
      const kind = I.kindOf(part, col), k = I.keyOf(kind, v);
      if (given[name] !== undefined) {
        const out = convert(part, col, given[name]), p = problem(part, col, v, out);
        if (p) bad.push(`${lang}.${name}：${p}`); else d[k] = out;
      } else if (need && changed.cols.includes(col) && d[k] === undefined && I.auto(v, lang) == null) (missing[lang] = missing[lang] || {})[name] = shown(part, col, v);
    }
    if (Object.keys(d).length || store[lang]) store[lang] = d;
  }
  if (bad.length) throw new Error(`翻譯有問題，沒有儲存：${bad.join('；')}`);
  if (Object.keys(missing).length) {
    const e = new Error(`沒有儲存：這個網站有 ${langs.map(l => I.LANGS[l].label).join('、')}，改中文時要同時附上翻譯，兩種語言才會一起更新。請用同樣的參數再呼叫一次，並加上 translations，把下面每個欄位翻好（陣列要維持一樣的行數，連結、${part === 'checks' ? '' : '**粗體**、'}"- " 與巢狀清單前面的縮排照留）：\n${JSON.stringify({ translations: missing }, null, 1)}\n（工具參數裡沒有 translations 的話，表示 AI 用的是舊的工具清單：請重新整理或重新連線這個連接器。）`);
    e.code = 400; throw e;
  }
  return store;
}
// 只留這一列現在還用得到的譯文
function prune(table, row, store) {
  const live = new Set(I.texts(table, row).map(t => t.key)), out = {};
  for (const [l, d] of Object.entries(store || {})) { const k = Object.entries(d).filter(([x]) => live.has(x)); if (k.length) out[l] = Object.fromEntries(k); }
  return out;
}
// 一般欄位：回傳加上 i18n 的 patch
async function withTr(table, patch, cur, translations) {
  const cols = Object.keys(I.FIELDS[table].cols), changed = cols.filter(c => patch[c] !== undefined);
  if (!changed.length && translations === undefined) return patch;
  const row = { ...(cur || {}), ...patch }, langs = await languages();
  if (!langs) return patch;
  const store = prune(table, row, merge({ row: cur, part: table, changed: { source: row, cols: changed }, translations, langs }));
  return JSON.stringify(store) === JSON.stringify((cur && cur.i18n) || {}) ? patch : { ...patch, i18n: store };
}
// 照片與附件：譯文放在所屬那一列。list 是修改後的整個陣列，i 是這次改的那一個
async function subTr(table, row, part, prop, list, i, translations) {
  const langs = await languages();
  if (!langs) return { [prop]: list };
  const store = merge({ row, part, changed: { source: list[i], cols: Object.keys(I.FIELDS[part].cols) }, translations, langs });
  return { [prop]: list, i18n: prune(table, { ...row, [prop]: list }, store) };
}
// 給 AI 看的現有譯文
function current(table, row, langs = TARGET_LANGS) {
  const out = {};
  for (const l of langs) for (const t of I.texts(table, row)) if (t.part === table) { const v = I.find(row, t.kind, t.value, l); if (v != null) (out[l] = out[l] || {})[t.name] = shown(t.part, t.col, v); }
  return out;
}

/* ---------- 缺翻譯的清單與批次補上 ---------- */
const TARGET = { items: 'item', days: 'day', checks: 'checklist', notes: 'note', trip: 'trip', expenses: 'expense' };
const FILE_OF = { items: 'item_file', checks: 'checklist_file', expenses: 'expense_file' };
async function loadRows() {
  const { rest } = require('./trip');
  const get = t => rest(`${t}?select=*${t === 'trip' ? '' : `&order=${t === 'expenses' ? 'id' : 'position,id'}`}`);
  const names = Object.keys(TARGET), lists = await Promise.all(names.map(t => get(t).catch(e => { if (t === 'expenses') return []; throw e; })));
  return Object.fromEntries(names.map((t, i) => [t, lists[i] || []]));
}
function scan(all) {
  if (all.trip[0] && all.trip[0].languages === undefined) return [];
  const langs = targets(I.active(all.trip[0])), tasks = new Map(), order = ['trip', 'days', 'items', 'checks', 'notes', 'expenses'];
  for (const table of order) all[table].forEach((row, n) => {
    for (const lang of langs) for (const t of I.texts(table, row)) {
      if (table === 'trip' && t.col === 'notes_title' && row.notes_enabled === false) continue;
      if (I.find(row, t.kind, t.value, lang) != null) continue;
      const target = t.part === 'photo' ? 'photo' : t.part === 'file' ? FILE_OF[table] : TARGET[table];
      const id = table === 'days' ? String(n + 1) : String(row.id), k = [target, id, t.index || 0, lang].join('|');
      if (!tasks.has(k)) tasks.set(k, { target, id, ...(t.index ? { index: t.index } : {}), lang, fields: {} });
      tasks.get(k).fields[t.name] = shown(t.part, t.col, t.value);
    }
  });
  return [...tasks.values()];
}
const HOW = '把每筆 fields 的中文換成譯文（結構不變、陣列行數不變），一起交給 save_translations 的 entries';
async function getTasks({ limit = 40 } = {}) {
  const list = scan(await loadRows()), n = Math.max(1, Math.min(100, +limit || 40));
  return { pending: list.length, entries: list.slice(0, n), ...(list.length ? { next: HOW + (list.length > n ? `；存好後再呼叫一次，還有 ${list.length - n} 筆` : '') } : { message: '所有內容都有翻譯，語言已同步' }) };
}
async function saveAll({ entries }) {
  if (!Array.isArray(entries) || !entries.length) throw new Error('請給 entries（格式同 get_translation_tasks 的回傳）');
  const { rest } = require('./trip'), all = await loadRows(), dirty = new Map(), errors = [];
  let saved = 0;
  for (const e of entries) {
    try {
      const file = Object.keys(FILE_OF).find(t => FILE_OF[t] === e.target);
      const table = e.target === 'photo' ? 'items' : file || Object.keys(TARGET).find(t => TARGET[t] === e.target);
      if (!table) throw new Error(`沒有這種 target：${e.target}`);
      const row = table === 'trip' ? all.trip[0] : table === 'days' ? all.days[Number(e.id) - 1] : all[table].find(r => String(r.id) === String(e.id));
      if (!row) throw new Error('找不到這筆內容');
      const part = e.target === 'photo' ? 'photo' : file ? 'file' : table;
      const source = part === table ? row : (row[part === 'photo' ? 'photos' : 'files'] || [])[Number(e.index) - 1];
      if (!source) throw new Error(`沒有第 ${e.index} 個`);
      row.i18n = prune(table, row, merge({ row, part, changed: { source, cols: [] }, translations: { [e.lang || 'en']: (table === 'checks' && !file ? CT.cleanFields(e.fields) : e.fields) || {} }, langs: Object.keys(I.LANGS) }));
      dirty.set(`${table}|${row.id}`, { table, row }); saved++;
    } catch (err) { errors.push(`${e.target} ${e.id || ''}${e.index ? ' #' + e.index : ''}：${err.message}`); }
  }
  const jobs = [...dirty.values()];
  for (let i = 0; i < jobs.length; i += 8) await Promise.all(jobs.slice(i, i + 8).map(({ table, row }) => rest(`${table}?id=eq.${encodeURIComponent(row.id)}`, { method: 'PATCH', body: { i18n: row.i18n } })));
  const left = scan(all).length;
  return { saved, ...(errors.length ? { errors } : {}), pending: left, ...(left ? { next: '還有內容沒翻譯，再呼叫 get_translation_tasks' } : { message: '所有內容都有翻譯，語言已同步' }) };
}
const pendingCount = async () => scan(await loadRows()).length;

module.exports = { I, TARGET_LANGS, withTr, subTr, current, getTasks, saveAll, pendingCount };
