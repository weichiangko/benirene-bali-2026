// 行程資料的讀寫（給 MCP / AI agent 使用）。透過 Supabase REST，寫入一樣會留下修改紀錄。
const { resolveLink, geocode } = require('./places');
const { storeImage, fetchImage, decodeBase64 } = require('./photos');
const F = require('./files');
const { toHtml, toText, toMultilineText, plainIn, listIn } = require('./text');
const CT = require('./checktext');
const L = require('./i18n');

const PLAN = require('../../dist/plan.js');
const A = require('./actor');
const { SITE, SB_URL: URL_, SB_WRITE: KEY } = require('./env');

async function rest(path, { method = 'GET', body, prefer } = {}) {
  const r = await fetch(`${URL_}/rest/v1/${path}`, {
    method,
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}), ...A.header() },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`資料庫錯誤 ${r.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}
const one = rows => (Array.isArray(rows) ? rows[0] : rows);
const enc = encodeURIComponent;

/* ---------- 讀取 ---------- */
// 雨備：附上取代哪一站；被取代的站附上有哪些雨備（規則在 dist/plan.js）
const itemKey = v => L.I.keyOf('h', v);
function tagBackups(items) {
  const l = PLAN.links(items), by = Object.fromEntries(items.map(x => [x.id, x]));
  items.forEach(x => {
    if (!PLAN.isBackup(x)) return;
    const o = by[l[x.id]];
    x.backup = { rain_backup: true, rain_replaces: o ? o.id : null, ...(o ? { rain_replaces_title: toText(o.title) } : {}) };
    if (o) (o.backups = o.backups || []).push(x.id);
  });
}
const backupOut = x => ({ ...(x.backup || {}), ...(x.backups ? { rain_backups: x.backups } : {}) });
// 讀出來的時間、標題（含譯文）不帶舊寫法的「（雨備）」「【雨備】」：是不是雨備看 rain_backup
const neat = x => (PLAN.isBackup(x) ? { ...x, ...PLAN.tidy(x, itemKey) } : x);

async function loadAll() {
  const [days, items, checks, notes] = await Promise.all([
    rest('days?select=*&order=position,id'),
    rest('items?select=*&order=position,id'),
    rest('checks?select=*&order=position,id'),
    rest('notes?select=*&order=position,id'),
  ]);
  days.forEach((d, i) => {
    d.number = i + 1; d.items = items.filter(x => x.day_id === d.id);
    tagBackups(d.items);
  });
  return { days, items, checks, notes };
}
async function dayByNumber(n) {
  const { days } = await loadAll();
  const d = days[Number(n) - 1];
  if (!d) throw new Error(`沒有第 ${n} 天（目前共 ${days.length} 天）`);
  return { d, days };
}
const minutes = s => { const m = toText(s).match(/(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
function itemBrief(x) {
  x = neat(x);
  return { id: x.id, time: toText(x.time), title: toText(x.title), type: toText(x.type), note: toMultilineText(x.note), has_location: x.lat != null, ...(x.travel_mode && x.travel_mode !== 'car' ? { travel_mode: x.travel_mode } : {}), ...(x.reserve ? { reserve: toText(x.reserve) } : {}), ...backupOut(x) };
}
function itemFull(x, days) {
  x = neat(x);
  const d = days && days.find(d => d.id === x.day_id);
  return {
    id: x.id, day: d ? d.number : undefined, time: toText(x.time), title: toText(x.title), type: toText(x.type), note: toMultilineText(x.note), ...backupOut(x),
    location: x.lat != null ? { lat: x.lat, lng: x.lng } : null, travel_mode: x.travel_mode || 'car', google_maps_url: x.map_url || (x.lat != null ? `https://www.google.com/maps/search/?api=1&query=${x.lat},${x.lng}` : ''),
    reserve: toText(x.reserve), booking_url: x.book_url, food: x.food.map(toMultilineText), booking: x.booking.map(toMultilineText), notes_for_day: x.extra.map(toMultilineText), rain_plan: x.rain.map(toMultilineText),
    photos: (x.photos || []).map((p, i) => ({ index: i + 1, title: p.title || '', caption: p.caption || '', credit: p.credit || '', url: /^https?:/.test(p.image) ? p.image : `${SITE}/${p.image}` })), files: fileList(x.files), translations: L.current('items', x), link: `${SITE}/#${x.id}`,
  };
}

async function getItinerary({ day } = {}) {
  const all = await loadAll();
  if (day) {
    const d = all.days[Number(day) - 1];
    if (!d) throw new Error(`沒有第 ${day} 天`);
    return { day: d.number, date: d.date, title: d.title, area: d.area, summary: d.note, breakfast: d.breakfast, translations: L.current('days', d), items: d.items.map(x => itemFull(x, all.days)), link: `${SITE}/#d${d.number}` };
  }
  return {
    site: SITE,
    days: all.days.map(d => ({ day: d.number, date: d.date, title: d.title, area: d.area, summary: d.note, items: d.items.map(itemBrief) })),
    checklist: CK.tree(all.checks).map(function out(c) { return { id: c.id, title: c.title, detail: c.detail, done: c.done, ...(c.kids.length ? { progress: CK.progress(c), sub_items: c.kids.map(out) } : {}), ...((c.files || []).length ? { files: fileList(c.files) } : {}) }; }),
    note_sections: all.notes.map(n => ({ id: n.id, title: n.title })),
  };
}
async function getItem({ item_id }) {
  const all = await loadAll();
  const x = all.items.find(x => x.id === item_id);
  if (!x) throw new Error(`找不到項目 ${item_id}`);
  return itemFull(x, all.days);
}
async function search({ query }) {
  const q = String(query || '').toLowerCase();
  const all = await loadAll();
  const hits = [];
  all.days.forEach(d => d.items.forEach(x => {
    const t = [x.title, x.type, x.note, ...x.food, ...x.booking, ...x.extra, ...x.rain].map(toText).join(' ');
    if (t.toLowerCase().includes(q)) hits.push({ day: d.number, ...itemBrief(x) });
  }));
  return { query, results: hits.slice(0, 30) };
}

/* ---------- 位置與排序 ---------- */
// 行程現有地點的中心，讓「只給名稱」的搜尋偏向這趟旅程的區域
async function tripCenter() {
  try {
    const pts = await rest('items?select=lat,lng&lat=not.is.null&lng=not.is.null');
    if (!pts || !pts.length) return null;
    const lat = pts.map(p => p.lat).sort((a, b) => a - b), lng = pts.map(p => p.lng).sort((a, b) => a - b);
    return { lat: lat[lat.length >> 1], lng: lng[lng.length >> 1] }; // 中位數，不受零星遠點影響
  } catch { return null; }
}
async function locate({ google_maps_url, place_name, lat, lng }) {
  if (lat != null && lng != null) return { latlng: [+lat, +lng], url: google_maps_url || '', name: '' };
  if (google_maps_url) { const r = await resolveLink(google_maps_url, await tripCenter()); return { latlng: r.latlng, url: google_maps_url, name: r.name, approx: r.approx }; }
  if (place_name) { const g = await geocode(place_name, await tripCenter()); return g ? { latlng: g.latlng, url: '', name: '', approx: true, label: g.label } : null; }
  return null;
}
function posForTime(items, time, selfId) {
  const its = items.filter(x => x.id !== selfId);
  const last = its.length ? Math.max(...its.map(x => x.position)) + 10 : 0;
  const tv = minutes(time);
  if (tv == null || !its.length) return last;
  const i = its.findIndex(x => { const v = minutes(x.time); return v != null && v > tv; });
  if (i < 0) return last;
  const after = its[i].position, before = i > 0 ? its[i - 1].position : after - 20;
  return (before + after) / 2;
}

/* ---------- 寫入 ---------- */
const ITEM_FIELDS = {
  time: ['time', plainIn], title: ['title', plainIn], type: ['type', plainIn], note: ['note', toHtml], reserve: ['reserve', plainIn],
  booking_url: ['book_url', v => String(v || '').trim()], travel_mode: ['travel_mode', v => { const m = String(v || 'car').trim(); if (!['car', 'walk', 'boat', 'plane'].includes(m)) throw new Error('travel_mode 只能是 car、walk、boat、plane'); return m; }], food: ['food', listIn], booking: ['booking', listIn], notes_for_day: ['extra', listIn], rain_plan: ['rain', listIn],
};
function itemPatch(args) {
  const p = {};
  for (const [k, [col, f]] of Object.entries(ITEM_FIELDS)) if (args[k] !== undefined) p[col] = f(args[k]);
  return p;
}
/* 雨備參數 → 要存的欄位。
   rain_backup：true＝只有下雨才去，false＝改回一般的站；rain_replaces：取代哪一站的 id，不給就由時段判斷。
   照舊習慣把「（雨備）」寫進時間或標題的，也一樣存成雨備，文字拿掉。
   資料庫還沒跑過 17_rain_backup.sql（沒有欄位可存）時，照舊把記號寫在時間裡。 */
const OLD_COL = rows => rows.length > 0 && rows[0].backup_for === undefined;
function cleanMarks(args) {
  const t = v => ({ ...v, ...(typeof v.time === 'string' ? { time: PLAN.cleanTime(v.time) } : {}), ...(typeof v.title === 'string' ? { title: PLAN.cleanTitle(v.title) } : {}) });
  const tr = args.translations;
  return { ...t(args), ...(tr && typeof tr === 'object' && !Array.isArray(tr) ? { translations: Object.fromEntries(Object.entries(tr).map(([l, v]) => [l, v && typeof v === 'object' ? t(v) : v])) } : {}) };
}
function backupPatch(args, cur, dayItems, oldCol) {
  const target = args.rain_replaces === undefined ? undefined : String(args.rain_replaces || '').trim();
  let on = args.rain_backup;
  if (on === false && target) throw new Error('rain_backup: false（一般的站）不能同時給 rain_replaces');
  if (on === undefined && (target || PLAN.isBackup({ time: args.time, title: args.title }))) on = true;
  // 還是舊寫法的雨備：讀出來已經沒有記號了，改任何欄位都順便換成新的存法，不然改個時間就變成一般的站
  if (on === undefined && cur && PLAN.isBackup(cur) && (target === '' || !cur.backup_for)) on = true;
  const others = dayItems.filter(x => !cur || x.id !== cur.id), can = others.filter(PLAN.replaceable);
  if (target && !can.some(x => x.id === target)) {
    throw new Error(`rain_replaces 要填同一天、平常會去的站的 id，「${target}」不是。這天可以選：${can.map(x => `${x.id}（${[toText(x.time), toText(x.title)].filter(Boolean).join(' ')}）`).join('、') || '沒有'}`);
  }
  if (on === undefined) {
    // 只是搬到另一天：原本指定的那一站不在那天，改由時段判斷
    if (cur && cur.backup_for && cur.backup_for !== 'auto' && args.day !== undefined && !can.some(x => x.id === cur.backup_for)) return { backup_for: 'auto' };
    return {};
  }
  const tidy = cur ? PLAN.tidy(cur, itemKey) : {};
  if (!on) return oldCol ? tidy : { ...tidy, backup_for: null };
  if (oldCol) { const time = PLAN.cleanTime(args.time !== undefined ? plainIn(args.time) : (cur && cur.time) || ''); return { ...tidy, time: `${time}（雨備）` }; }
  const keep = target === undefined && cur && can.some(x => x.id === cur.backup_for) ? cur.backup_for : 'auto';
  return { ...tidy, backup_for: target || keep };
}
async function addPlace(raw) {
  const { d, days } = await dayByNumber(raw.day), oldCol = OLD_COL(days.flatMap(x => x.items));
  // 沒寫時間的雨備：跟它取代的那一站同一個時段（只帶時刻，不帶「已訂位」這類附註）
  const same = !raw.time && raw.rain_replaces && d.items.find(x => x.id === String(raw.rain_replaces).trim());
  if (same) raw = { ...raw, time: (toText(same.time).match(/\d{1,2}:\d{2}/g) || []).slice(0, 2).join('–') };
  const bk = backupPatch(raw, null, d.items, oldCol), args = cleanMarks(raw);
  const loc = await locate(args);
  const title = args.title || (loc && loc.name) || args.place_name;
  if (!title) throw new Error('請提供 title、place_name 或 google_maps_url 其中之一');
  const row = { day_id: d.id, title: plainIn(title), ...itemPatch({ ...args, title: undefined }), ...bk };
  if (loc && loc.latlng) { row.lat = loc.latlng[0]; row.lng = loc.latlng[1]; }
  row.map_url = (loc && loc.url) || '';
  row.position = posForTime(d.items, row.time || '', null);
  const saved = one(await rest('items', { method: 'POST', body: await L.withTr('items', row, null, args.translations), prefer: 'return=representation' }));
  d.items.forEach(i => { delete i.backup; delete i.backups; });
  tagBackups([...d.items, saved]);
  return { added: itemBrief(saved), day: d.number, location: loc && loc.latlng ? { lat: saved.lat, lng: saved.lng, approximate: !!loc.approx } : null, link: `${SITE}/#${saved.id}`, ...(loc && loc.approx ? { warning: '位置是依名稱搜尋的結果，請確認是否正確' } : {}), ...(!loc || !loc.latlng ? { warning: '沒有找到位置，這個項目不會出現在地圖上；可再用 update_item 提供 google_maps_url 或 lat/lng' } : {}) };
}
async function updateItem(raw) {
  const all = await loadAll();
  const x = all.items.find(x => x.id === raw.item_id);
  if (!x) throw new Error(`找不到項目 ${raw.item_id}`);
  const to = raw.day !== undefined && all.days[Number(raw.day) - 1];
  const bk = backupPatch(raw, x, (to || all.days.find(d => d.id === x.day_id)).items, OLD_COL(all.items)), args = Object.keys(bk).length ? cleanMarks(raw) : raw;
  const p = { ...bk, ...itemPatch(args), ...(bk.time && PLAN.isBackup({ time: bk.time }) ? { time: bk.time } : {}) };
  if (args.google_maps_url !== undefined || args.place_name !== undefined || (args.lat != null && args.lng != null)) {
    const loc = await locate(args);
    if (loc && loc.latlng) { p.lat = loc.latlng[0]; p.lng = loc.latlng[1]; }
    if (args.google_maps_url !== undefined) p.map_url = String(args.google_maps_url || '');
  }
  if (args.clear_location) { p.lat = null; p.lng = null; }
  let dayItems = all.days.find(d => d.id === x.day_id).items;
  if (args.day !== undefined) { const d = all.days[Number(args.day) - 1]; if (!d) throw new Error(`沒有第 ${args.day} 天`); p.day_id = d.id; dayItems = d.items; }
  if (p.day_id !== undefined || p.time !== undefined) p.position = posForTime(dayItems, p.time ?? x.time, x.id);
  if (!Object.keys(p).length && !args.translations) throw new Error('沒有要修改的欄位');
  const saved = one(await rest(`items?id=eq.${enc(x.id)}`, { method: 'PATCH', body: await L.withTr('items', p, { ...x, ...bk }, args.translations), prefer: 'return=representation' }));
  const rest_ = dayItems.filter(i => i.id !== saved.id); rest_.forEach(i => { delete i.backup; delete i.backups; });
  tagBackups([...rest_, saved]);
  return { updated: itemFull(saved, all.days) };
}
async function moveItem({ item_id, direction }) {
  const all = await loadAll();
  const x = all.items.find(x => x.id === item_id);
  if (!x) throw new Error(`找不到項目 ${item_id}`);
  const its = all.days.find(d => d.id === x.day_id).items, i = its.indexOf(x), j = i + (direction === 'up' ? -1 : 1);
  if (j < 0 || j >= its.length) return { unchanged: '已經在最前或最後' };
  const y = its[j];
  await rest(`items?id=eq.${enc(x.id)}`, { method: 'PATCH', body: { position: y.position === x.position ? x.position + (j - i) : y.position } });
  await rest(`items?id=eq.${enc(y.id)}`, { method: 'PATCH', body: { position: x.position } });
  return { moved: item_id, direction };
}
async function deleteRow(table, id, label) {
  const rows = await rest(`${table}?id=eq.${enc(id)}`, { method: 'DELETE', prefer: 'return=representation' });
  if (!rows || !rows.length) throw new Error(`找不到 ${label} ${id}`);
  return { deleted: id, title: toText(rows[0].title), undo: '可用 get_history 找到這筆刪除，再用 undo_change 還原' };
}
async function updateDay(args) {
  const { d } = await dayByNumber(args.day);
  const p = {};
  for (const k of ['date', 'title', 'area', 'note', 'breakfast']) if (args[k] !== undefined) p[k] = String(args[k]).trim();
  if (args.summary !== undefined) p.note = String(args.summary).trim();
  if (!Object.keys(p).length && !args.translations) throw new Error('沒有要修改的欄位');
  const saved = one(await rest(`days?id=eq.${d.id}`, { method: 'PATCH', body: await L.withTr('days', p, d, args.translations), prefer: 'return=representation' }));
  return { updated_day: args.day, ...p, title: saved.title };
}
async function addDay(args) {
  const { days } = await loadAll();
  const position = days.length ? Math.max(...days.map(d => d.position)) + 10 : 0;
  await rest('days', { method: 'POST', body: await L.withTr('days', { position, date: String(args.date || '').trim(), title: String(args.title || '').trim(), area: String(args.area || '').trim(), note: String(args.summary || '').trim(), breakfast: String(args.breakfast || '').trim() }, null, args.translations) });
  return { added_day: days.length + 1 };
}
async function deleteDay({ day }) {
  const { d } = await dayByNumber(day);
  await rest(`days?id=eq.${d.id}`, { method: 'DELETE' });
  return { deleted_day: day, title: d.title, removed_items: d.items.length, undo: '用 get_history 找到這天與各項目的刪除紀錄，用 undo_change 逐筆還原（先還原日程，再還原項目）' };
}
/* ---------- 階層式待辦：子待辦的 id 是「大項 id~自己的代號」，所以不用改資料表；可以再往下分層 ----------
   有子待辦的大項：完成與否由子待辦決定（全部完成才算完成），網站與 get_itinerary 都照這個規則顯示。 */
const CK = {
  parent: id => { const s = String(id); const i = s.lastIndexOf('~'); return i > 0 ? s.slice(0, i) : null; },
  // 依 id 排成樹；找不到大項的子待辦當成一般待辦
  tree(rows) {
    const by = new Map(rows.map(r => [String(r.id), { ...r, kids: [] }])), top = [];
    for (const n of [...by.values()].sort((a, b) => a.position - b.position || String(a.id).localeCompare(String(b.id)))) { const p = by.get(CK.parent(n.id) || ''); (p ? p.kids : top).push(n); }
    const fix = n => { n.kids.forEach(fix); if (n.kids.length) n.done = n.kids.every(k => k.done); return n; };
    return top.map(fix);
  },
  leaves: n => n.kids.length ? n.kids.flatMap(CK.leaves) : [n],
  progress: n => { const l = CK.leaves(n); return `${l.filter(x => x.done).length}/${l.length}`; },
  under: (rows, id) => rows.filter(r => String(r.id).startsWith(String(id) + '~')),
};
// 勾選或取消：子待辦跟著改；往上重算每一層大項（子待辦全部完成才算完成）
async function setDone(id, done) {
  const { checks } = await loadAll(), map = new Map(checks.map(r => [String(r.id), { ...r }]));
  // done 是 null：只重算 id 的上層（例如刪掉一個子待辦之後）
  const want = new Map(done == null ? [] : [[String(id), done], ...CK.under(checks, id).map(r => [String(r.id), done])]);
  for (const [k, v] of want) map.get(k).done = v;
  for (let p = CK.parent(id); p && map.has(p); p = CK.parent(p)) { const kids = [...map.values()].filter(r => CK.parent(r.id) === p); const v = kids.every(r => r.done); if (map.get(p).done !== v) want.set(p, v); map.get(p).done = v; }
  const changed = [...want].filter(([k, v]) => checks.find(r => String(r.id) === k).done !== v);
  await Promise.all(changed.map(([k, v]) => rest(`checks?id=eq.${enc(k)}`, { method: 'PATCH', body: { done: v } })));
  return changed.length;
}
// 大項底下每個子待辦的標題（lang 是 zh 時用原文，其他語言用譯文）
const subTitles = (subs, lang) => subs.map(k => lang === 'zh' ? k.title : ((L.current('checks', k, [lang])[lang] || {}).title || '')).filter(Boolean);
// 有子待辦的大項：這次新寫的說明不能是同一份清單。沒改說明、或原本就存著的說明照舊，不影響改標題與勾選
function checkRepeat(id, subs, { detail, was, translations }) {
  if (!subs.length) return;
  if (detail !== undefined && detail !== CT.clean(was || '').trim()) { const h = CT.repeated(detail, subTitles(subs, 'zh')); if (h.length) throw CT.refuse(id, subs, h); }
  else if (CT.repeated(was || '', subTitles(subs, 'zh')).length) return;
  for (const [lang, f] of Object.entries(translations || {})) {
    if (!f || typeof f.detail !== 'string') continue;
    const h = CT.repeated(f.detail, subTitles(subs, lang)); if (h.length) throw CT.refuse(id, subs, h, lang);
  }
}
async function checklistAdd({ title, detail, parent_id, translations }) {
  const { checks } = await loadAll();
  title = CT.clean(title).trim(); detail = CT.clean(detail || '').trim(); translations = CT.cleanTr(translations);
  let id;
  if (parent_id) {
    if (!checks.some(c => String(c.id) === String(parent_id))) throw new Error(`找不到大項待辦 ${parent_id}（用 get_itinerary 的 checklist 取得 id）`);
    id = `${parent_id}~c-${require('crypto').randomBytes(5).toString('hex')}`;
  }
  const sibs = parent_id ? checks.filter(c => CK.parent(c.id) === String(parent_id)) : checks.filter(c => !CK.parent(c.id));
  const position = sibs.length ? Math.max(...sibs.map(c => c.position)) + 10 : 0;
  const r = one(await rest('checks', { method: 'POST', body: await L.withTr('checks', { ...(id ? { id } : {}), position, title, detail }, null, translations), prefer: 'return=representation' }));
  if (parent_id) await setDone(r.id, false); // 新的子待辦還沒完成：大項跟著變成未完成
  const par = parent_id && checks.find(c => String(c.id) === String(parent_id)), twice = par && par.detail && CT.repeated(par.detail, subTitles([...CK.under(checks, par.id), r], 'zh')).length;
  const tip = twice ? `大項「${par.title}」的說明裡還留著同樣的清單，網站會顯示兩份；清單以子待辦為準，要清掉說明前先問使用者。` : CT.nested(detail) ? CT.TIP : '';
  return { added: { id: r.id, title: r.title, ...(parent_id ? { parent_id: String(parent_id) } : {}) }, ...(tip ? { tip } : {}) };
}
async function checklistUpdate(args) {
  const p = {}, translations = CT.cleanTr(args.translations);
  for (const k of ['title', 'detail']) if (args[k] !== undefined) p[k] = CT.clean(args[k]).trim();
  const cur = one(await rest(`checks?id=eq.${enc(args.check_id)}`));
  if (!cur) throw new Error(`找不到待辦 ${args.check_id}`);
  if (p.detail || translations !== undefined) checkRepeat(cur.id, CK.under((await loadAll()).checks, cur.id), { detail: p.detail, was: cur.detail, translations });
  let r = cur;
  if (Object.keys(p).length || translations !== undefined) r = one(await rest(`checks?id=eq.${enc(args.check_id)}`, { method: 'PATCH', body: await L.withTr('checks', p, cur, translations), prefer: 'return=representation' }));
  let cascaded = 0;
  if (args.done !== undefined) { cascaded = await setDone(cur.id, !!args.done); r = { ...r, done: !!args.done }; }
  return { updated: { id: r.id, title: r.title, detail: r.detail, done: r.done }, ...(cascaded > 1 ? { also_updated: cascaded - 1, note: '子待辦與大項的完成狀態已一起更新' } : {}), ...(p.detail && p.detail !== cur.detail && CT.nested(p.detail) ? { tip: CT.TIP } : {}) };
}
async function checklistDelete({ check_id }) {
  const { checks } = await loadAll(), kids = CK.under(checks, check_id);
  const out = await deleteRow('checks', check_id, '待辦');
  for (const k of kids.sort((a, b) => String(b.id).length - String(a.id).length)) await rest(`checks?id=eq.${enc(k.id)}`, { method: 'DELETE' });
  const p = CK.parent(check_id); if (p && checks.some(c => String(c.id) === p)) { const left = checks.filter(c => CK.parent(c.id) === p && String(c.id) !== String(check_id)); if (left.length) await setDone(left[0].id, null); }
  return kids.length ? { ...out, deleted_sub_items: kids.length, undo: '大項與子待辦是分開的紀錄：用 get_history 找到每一筆刪除，先還原大項再還原子待辦' } : out;
}
async function getNote({ note_id }) {
  const r = one(await rest(`notes?id=eq.${enc(note_id)}`));
  if (!r) throw new Error(`找不到說明區塊 ${note_id}`);
  return { id: r.id, title: r.title, paragraphs: r.paragraphs.map(toText), translations: L.current('notes', r) };
}
async function saveNote(args) {
  const body = {};
  if (args.title !== undefined) body.title = String(args.title).trim();
  if (args.paragraphs !== undefined) body.paragraphs = listIn(args.paragraphs);
  if (args.note_id) { const cur = one(await rest(`notes?id=eq.${enc(args.note_id)}`)); if (!cur) throw new Error('找不到說明區塊'); const r = one(await rest(`notes?id=eq.${enc(args.note_id)}`, { method: 'PATCH', body: await L.withTr('notes', body, cur, args.translations), prefer: 'return=representation' })); return { updated: r.id }; }
  const { notes } = await loadAll();
  body.position = notes.length ? Math.max(...notes.map(n => n.position)) + 10 : 0;
  const r = one(await rest('notes', { method: 'POST', body: await L.withTr('notes', body, null, args.translations), prefer: 'return=representation' }));
  return { added: r.id };
}
/* ---------- 照片 ---------- */
async function itemRow(id) {
  const x = one(await rest(`items?id=eq.${enc(id)}&select=*`));
  if (!x) throw new Error(`找不到項目 ${id}`);
  return x;
}
async function savePhotos(id, photos, body = { photos }) {
  await rest(`items?id=eq.${enc(id)}`, { method: 'PATCH', body });
  return photos.map((p, i) => ({ index: i + 1, title: p.title, url: /^https?:/.test(p.image) ? p.image : `${SITE}/${p.image}` }));
}
function withDefaultTitle(translations, item) {
  const out = { ...(translations || {}) };
  for (const [l, t] of Object.entries(item)) if (t.title && !(out[l] && out[l].title)) out[l] = { ...(out[l] || {}), title: t.title };
  return out;
}
async function addPhoto(args) {
  const x = await itemRow(args.item_id);
  const photo = { title: String(args.title || toText(x.title)).trim(), image: '', caption: String(args.caption || '').trim(), source: String(args.source || '').trim(), credit: String(args.credit || '').trim(), tag: '' };
  // 沒給標題就沿用項目名稱，譯名也一起沿用
  const translations = args.title ? args.translations : withDefaultTitle(args.translations, L.current('items', x));
  const photos = [...(x.photos || [])];
  const at = args.position ? Math.max(0, Math.min(photos.length, Number(args.position) - 1)) : photos.length;
  photos.splice(at, 0, photo);
  const body = await L.subTr('items', x, 'photo', 'photos', photos, at, translations); // 先確認翻譯齊了，再下載與存圖
  let buf;
  if (args.image_base64) buf = decodeBase64(args.image_base64);
  else if (args.image_url) {
    if (String(args.image_url).startsWith(`${URL_}/storage/v1/object/public/photos/`)) buf = null; // 已上傳過，直接使用
    else buf = await fetchImage(args.image_url);
  } else throw new Error('請提供 image_url（網路上的圖片或 /api/upload 回傳的網址）或 image_base64');
  const url = buf ? (await storeImage(buf)).url : String(args.image_url);
  photo.image = url;
  if (!photo.source && args.image_url && buf) photo.source = String(args.image_url).trim();
  return { added_photo: url, item: args.item_id, photos: await savePhotos(x.id, photos, body), link: `${SITE}/#${x.id}`, note: '第 1 張照片會顯示在地圖卡片上' };
}
async function updatePhoto(args) {
  const x = await itemRow(args.item_id);
  const photos = [...(x.photos || [])], i = Number(args.index) - 1;
  if (!photos[i]) throw new Error(`這個項目沒有第 ${args.index} 張照片（共 ${photos.length} 張）`);
  const p = { ...photos[i] };
  for (const k of ['title', 'caption', 'credit', 'source']) if (args[k] !== undefined) p[k] = String(args[k]).trim();
  photos.splice(i, 1);
  const to = args.move_to ? Math.max(0, Math.min(photos.length, Number(args.move_to) - 1)) : i;
  photos.splice(to, 0, p);
  return { updated_photo: to + 1, photos: await savePhotos(x.id, photos, await L.subTr('items', x, 'photo', 'photos', photos, to, args.translations)) };
}
async function removePhoto(args) {
  const x = await itemRow(args.item_id);
  const photos = [...(x.photos || [])], i = Number(args.index) - 1;
  if (!photos[i]) throw new Error(`這個項目沒有第 ${args.index} 張照片（共 ${photos.length} 張）`);
  const [gone] = photos.splice(i, 1);
  return { removed_photo: gone.title, photos: await savePhotos(x.id, photos), undo: '可用 get_history + undo_change 還原' };
}

/* ---------- 憑證與文件：附在行程項目、待辦或旅費上 ---------- */
const fileList = files => (files || []).map((f, i) => ({ index: i + 1, title: f.title || '', type: F.kind(f.type), url: F.viewUrl(f.url), ...(f.note ? { note: f.note } : {}) }));
const FT = { item_id: ['items', '行程項目'], check_id: ['checks', '待辦'], expense_id: ['expenses', '旅費'] };
async function fileTarget(args) {
  const keys = Object.keys(FT).filter(k => args[k] !== undefined && args[k] !== '');
  if (keys.length !== 1) throw new Error('請給 item_id、check_id 或 expense_id 其中一個（要附在哪裡）');
  const k = keys[0], [tbl, label] = FT[k];
  const row = one(await rest(`${tbl}?id=eq.${enc(args[k])}&select=*`));
  if (!row) throw new Error(`找不到${label} ${args[k]}`);
  return { tbl, label, row, files: [...(row.files || [])] };
}
async function saveFiles(t, files, body = { files }) {
  await rest(`${t.tbl}?id=eq.${enc(t.row.id)}`, { method: 'PATCH', body });
  return fileList(files);
}
async function attachFile(args) {
  const t = await fileTarget(args);
  const f = { title: String(args.title || '').trim() || `${toText(t.row.title)} 憑證`, url: '', type: '', bytes: null, note: String(args.note || '').trim() };
  t.files.push(f);
  const own = L.current(t.tbl, t.row), names = Object.fromEntries(Object.entries(own).filter(([, x]) => x.title).map(([l, x]) => [l, { title: `${x.title} voucher` }]));
  if (!args.title) for (const l of L.TARGET_LANGS) if (!names[l] && !L.I.hasCJK(t.row.title)) names[l] = { title: `${toText(t.row.title)} voucher` };
  const body = await L.subTr(t.tbl, t.row, 'file', 'files', t.files, t.files.length - 1, args.title ? args.translations : withDefaultTitle(args.translations, names));
  Object.assign(f, await F.fromArgs(args).then(up => ({ url: up.url, type: up.type, bytes: up.bytes })));
  return { attached: F.viewUrl(f.url), to: `${t.label}「${toText(t.row.title)}」`, files: await saveFiles(t, t.files, body), note: '網站上會顯示成可點開的憑證連結。網站打開「看網站也要密碼」時，只有輸入過密碼的人打得開' };
}
async function updateFile(args) {
  const t = await fileTarget(args), i = Number(args.index) - 1;
  if (!t.files[i]) throw new Error(`這裡沒有第 ${args.index} 個檔案（共 ${t.files.length} 個）`);
  for (const k of ['title', 'note']) if (args[k] !== undefined) t.files[i] = { ...t.files[i], [k]: String(args[k]).trim() };
  return { updated_file: i + 1, files: await saveFiles(t, t.files, await L.subTr(t.tbl, t.row, 'file', 'files', t.files, i, args.translations)) };
}
async function removeFile(args) {
  const t = await fileTarget(args), i = Number(args.index) - 1;
  if (!t.files[i]) throw new Error(`這裡沒有第 ${args.index} 個檔案（共 ${t.files.length} 個）`);
  const [gone] = t.files.splice(i, 1);
  return { removed_file: gone.title, files: await saveFiles(t, t.files), undo: '可用 get_history + undo_change 還原' };
}

const OP = { INSERT: '新增', UPDATE: '修改', DELETE: '刪除' };
async function getHistory({ limit = 20 } = {}) {
  const rows = await rest(`history?select=id,at,tbl,row_id,op,old,new,actor&order=at.desc&limit=${Math.min(+limit || 20, 100)}`);
  return { changes: rows.map(h => ({ history_id: h.id, at: h.at, action: `${OP[h.op] || h.op} ${h.tbl}`, row_id: h.row_id, title: toText((h.new || h.old || {}).title || ''), ...(h.actor ? { by: A.label(h.actor) } : {}) })) };
}
async function undoChange({ history_id }) {
  const h = one(await rest(`history?id=eq.${+history_id}`));
  if (!h) throw new Error(`找不到紀錄 ${history_id}`);
  if (h.op === 'INSERT') await rest(`${h.tbl}?id=eq.${enc(h.new.id)}`, { method: 'DELETE' });
  else { const o = { ...h.old }; delete o.updated_at; await rest(h.tbl, { method: 'POST', body: o, prefer: 'resolution=merge-duplicates' }); }
  return { undone: history_id, action: `已撤銷：${OP[h.op]} ${h.tbl} ${toText((h.new || h.old || {}).title || '')}` };
}

module.exports = {
  rest, SITE, tripCenter, getItinerary, getItem, search, addPlace, updateItem, moveItem, updateDay, addDay, deleteDay,
  deleteItem: ({ item_id }) => deleteRow('items', item_id, '項目'),
  checklistAdd, checklistUpdate, checklistDelete,
  getNote, saveNote, deleteNote: ({ note_id }) => deleteRow('notes', note_id, '說明區塊'),
  getHistory, undoChange, addPhoto, updatePhoto, removePhoto, attachFile, updateFile, removeFile, fileList,
};
