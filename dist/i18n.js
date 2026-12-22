/* 多國語言：網頁與伺服器（api/_lib/i18n.js）共用。原文是繁體中文。
   - 內容的翻譯存在每一列的 i18n 欄位：{ en: { <原文指紋>: 譯文 } }。原文一改，指紋就不同，舊譯文自動失效。
   - 日期、時間、分類、預訂狀態這類固定用語由 auto() 直接翻，不必存。
   - 介面文字的翻譯在 i18n-ui.js（原文當鍵）。
   新增語言：在 LANGS 加一筆、GLOSS 與 i18n-ui.js 各加一份字典，再用 update_trip 的 languages 打開。 */
(function (root) {
  'use strict';
  var SOURCE = 'zh-Hant';
  var LANGS = {
    'zh-Hant': { short: '中', label: '繁體中文' },
    en: { short: 'EN', label: 'English' }
  };
  // 每張表要翻譯的欄位：資料庫欄位 → 工具參數名稱。h＝存成 HTML 的欄位，p＝純文字
  var FIELDS = {
    items: { kind: 'h', cols: { time: 'time', title: 'title', type: 'type', note: 'note', reserve: 'reserve', point_name: 'point_name', food: 'food', booking: 'booking', extra: 'notes_for_day', rain: 'rain_plan' } },
    days: { kind: 'p', cols: { date: 'date', title: 'title', area: 'area', note: 'summary', breakfast: 'breakfast', map_note: 'map_note' } },
    checks: { kind: 'p', cols: { title: 'title', detail: 'detail' } },
    notes: { kind: 'p', cols: { title: 'title', paragraphs: 'paragraphs' }, html: { paragraphs: 1 } },
    trip: { kind: 'p', cols: { title: 'title', subtitle: 'subtitle', travelers: 'travelers', destination: 'destination', intro: 'intro', cover_caption: 'cover_caption', prep_title: 'prep_title', prep_intro: 'prep_intro', notes_title: 'notes_title' } },
    expenses: { kind: 'p', cols: { title: 'title', category: 'category', note: 'note', paid_by: 'paid_by' } },
    photo: { kind: 'p', cols: { title: 'title', caption: 'caption', credit: 'credit' } },
    file: { kind: 'p', cols: { title: 'title', note: 'note' } }
  };
  var CJK = /[\u3400-\u9fff]/;
  var hasCJK = function (v) { return Array.isArray(v) ? v.some(function (x) { return CJK.test(x); }) : CJK.test(String(v == null ? '' : v)); };
  function hash(s) { // FNV-1a ×2，夠短也不會在一趟行程的文字裡撞到
    var a = 0x811c9dc5, b = 0x1000193;
    for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b ^ c, 2246822519) + i | 0; }
    return (a >>> 0).toString(36) + (b >>> 0).toString(36);
  }
  var kindOf = function (table, col) { var f = FIELDS[table]; return f.html && f.html[col] ? 'h' : f.kind; };
  // 勾選（- [x]）不算改內容：指紋不看勾選記號，勾了子項譯文照樣有效
  var keyOf = function (kind, v) { return kind + hash(Array.isArray(v) ? v.join('\u0001') : kind === 'p' ? ckBare(String(v)) : String(v)); };

  /* ---------- 階層待辦：待辦說明裡的清單，每個子項可以自己勾 ----------
     子項的狀態就寫在那一行：「- [x] 護照」勾了，「- [ ] 護照」或「- 護照」還沒。
     有分層（前面多空兩格）或寫了 [ ] 的清單才有勾選框；單純的「- 」條列是說明文字，不會變成勾選。
     有子項的那行與整則待辦不另外存狀態：底下全勾就是勾。 */
  var CK_LINE = /^([ \t\u3000]*)([-*+•][ \t]+)(?:\[([ xX])\][ \t]+)?(\S.*)$/;
  function ckBare(v) { return String(v == null ? '' : v).replace(/^([ \t\u3000]*[-*+•][ \t]+)\[[ xX]\][ \t]+(?=\S)/gm, '$1'); }
  // 回傳 null（沒有可勾的清單）或 { nodes, n, on }；nodes 是每個「- 」行，box 表示可以勾，n／on 是底下的子項數與已勾數
  function ckTree(detail, done) {
    var nodes = [], st = [], block = [], leaves = [], marks = false, lines = String(detail == null ? '' : detail).split(/\r?\n/);
    var close = function () { if (block.some(function (x) { return x.kids.length || x.mark; })) block.forEach(function (x) { x.box = true; }); block = []; st = []; };
    lines.forEach(function (l, i) {
      var m = l.match(CK_LINE);
      if (!m) { close(); return; }
      var ind = 0, x; for (var c = 0; c < m[1].length; c++) ind += m[1][c] === ' ' ? 1 : 2;
      x = { line: i, mark: m[3] ? (m[3] === ' ' ? ' ' : 'x') : '', text: m[4], kids: [], box: false, n: 0, on: 0 };
      while (st.length && st[st.length - 1].ind >= ind) st.pop();
      if (st.length) st[st.length - 1].node.kids.push(x);
      st.push({ ind: ind, node: x }); nodes.push(x); block.push(x);
    });
    close();
    nodes.forEach(function (x) { if (x.box && !x.kids.length) { leaves.push(x); if (x.mark) marks = true; } });
    if (!leaves.length) return null;
    // 整則已完成、子項卻沒有任何記號（以前勾的）：當作全部都勾了
    leaves.forEach(function (x) { x.n = 1; x.on = x.mark === 'x' || (!marks && done) ? 1 : 0; });
    for (var i = nodes.length - 1; i >= 0; i--) nodes[i].kids.forEach(function (k) { nodes[i].n += k.n; nodes[i].on += k.on; });
    return { nodes: nodes, n: leaves.length, on: leaves.reduce(function (a, x) { return a + x.on; }, 0) };
  }
  var ckMark = function (l, mark) { return l.replace(CK_LINE, function (_, a, b, m, t) { return a + b + (mark ? '[' + mark + '] ' : '') + t; }); };
  // 勾／取消第 n 個「- 」行（有子項就連同底下全部；n 是 null 表示整則待辦），回傳新的 { detail, done }
  function ckSet(detail, n, on, done) {
    var t = ckTree(detail, done);
    if (!t) return { detail: detail, done: n == null ? !!on : !!done };
    var set = function (x) { if (x.kids.length) x.kids.forEach(set); else x.on = on ? 1 : 0; }, lines = String(detail).split(/\r?\n/);
    if (n == null) t.nodes.forEach(set); else if (t.nodes[n]) set(t.nodes[n]);
    t.nodes.forEach(function (x) { if (x.box) lines[x.line] = ckMark(lines[x.line], x.kids.length ? '' : x.on ? 'x' : x.mark ? ' ' : ''); });
    return { detail: lines.join('\n'), done: t.nodes.every(function (x) { return !x.box || x.kids.length || x.on; }) };
  }
  // 把 from 的勾選記號照順序套到 to（譯文、或在英文介面改過的內容）；行數對不上就全部拿掉
  function ckCopy(from, to) {
    var rows = function (v) { return String(v == null ? '' : v).split(/\r?\n/).filter(function (l) { return CK_LINE.test(l); }); }, a = rows(from), b = rows(to), i = 0;
    if (a.length !== b.length) return ckBare(to);
    return String(to == null ? '' : to).split(/\r?\n/).map(function (l) { return CK_LINE.test(l) ? ckMark(l, a[i++].match(CK_LINE)[3]) : l; }).join('\n');
  }
  // 整段改寫時沒帶記號的子項：原本已經勾的（文字相同）保留勾選
  function ckCarry(old, next) {
    var was = {}, t = ckTree(old), u = ckTree(next), lines = String(next).split(/\r?\n/);
    if (!t || !u) return next;
    t.nodes.forEach(function (x) { if (x.box && !x.kids.length && x.on) was[x.text.trim()] = 1; });
    u.nodes.forEach(function (x) { if (x.box && !x.kids.length && !x.mark && Object.prototype.hasOwnProperty.call(was, x.text.trim())) lines[x.line] = ckMark(lines[x.line], 'x'); });
    return lines.join('\n');
  }

  /* ---------- 固定用語 ---------- */
  var GLOSS = {
    en: {
      // 分類
      '景點': 'Sight', '寺廟': 'Temple', '海灘': 'Beach', '市集': 'Market', '梯田': 'Rice terrace', '瀑布': 'Waterfall', '觀景台': 'Viewpoint', '行程': 'Activity', '導覽': 'Tour', '體驗': 'Experience', '音療': 'Sound healing', '瑜伽': 'Yoga', '課程': 'Class', '跨年': "New Year's Eve", '跨年倒數': 'NYE countdown', '跨年晚餐': 'NYE dinner', '套票': 'Package', '提醒': 'Reminder', '活動': 'Activities',
      '早餐': 'Breakfast', '午餐': 'Lunch', '晚餐': 'Dinner', '早餐午餐': 'Breakfast & lunch', '咖啡': 'Coffee', '甜點': 'Dessert', '宵夜': 'Late-night snack', '餐廳': 'Restaurant', '餐飲': 'Food & drink', '機上餐': 'In-flight meal', '機上晚餐': 'In-flight dinner',
      '按摩': 'Massage', '美甲': 'Manicure', '民宿美甲': 'In-villa manicure', '休息': 'Rest', '住宿': 'Stay', '入住': 'Check-in', '退房': 'Check-out', '購物': 'Shopping', '商店': 'Shop', '超市': 'Supermarket', '伴手禮': 'Souvenirs', '其他': 'Other',
      '交通': 'Transport', '包車': 'Private car', '步行': 'Walk', '快艇': 'Speedboat', '渡輪': 'Ferry', '航班': 'Flight', '機場': 'Airport', '火車': 'Train', '計程車': 'Taxi', '返台': 'Return to Taiwan',
      // 預訂狀態
      '已訂': 'Booked', '已訂位': 'Reserved', '已購買': 'Purchased', '✅ 已購買': '✅ Purchased', '已預約': 'Booked', '需訂位': 'Needs reservation', '需預約': 'Needs booking', '需預訂': 'Needs booking', '待購買': 'To buy', '待確認': 'To confirm', '建議訂位': 'Reservation advised', '建議提前': 'Book ahead', '現場候位': 'Walk-in queue', '現場入店': 'Walk in', '現場購買': 'Buy on site', '現場用餐': 'Walk in', '暫定，尚未預約': 'Tentative, not booked', '隨套票安排': 'Included in package', '套票含午餐': 'Lunch included',
      // 預設標題
      '行前資料與預訂清單': 'Before you go', '入境與須知': 'Entry & essentials', '出發須知': 'Essentials', '第一天': 'Day one', '憑證': 'Voucher',
      // 時間附註
      '交通預留': 'travel buffer', '跨年交通預留': 'NYE travel buffer', '含交通與報到緩衝': 'incl. travel & check-in buffer', '含上下車緩衝': 'incl. buffer', '暫定': 'tentative', '隨團': 'with the group', '建議班次': 'suggested train', '晚餐後': 'after dinner', '午後': 'Afternoon', '傍晚': 'Early evening', '早上': 'Morning', '上午': 'Morning', '下午': 'Afternoon', '中午': 'Midday', '晚上': 'Evening', '全天': 'All day', '待確認': 'to be confirmed'
    }
  };
  // 時間欄位裡的常見說法（先比對較長的）；一句裡有任何認不得的中文，就整句交給 AI 翻
  var TIME = [
    ['提前', /提前\s*(\d+)\s*分鐘(?:到)?/g, 'arrive $1 min early'], ['約分', /約\s*(\d+)\s*分鐘?/g, 'about $1 min'],
    ['前', /(\d{1,2}:\d{2})\s*前(?!往)(入住|報到|抵達|到)?/g, function (_, t, w) { return ({ '入住': 'check in ', '報到': 'check in ', '抵達': 'arrive ', '到': 'arrive ' }[w] || '') + 'before ' + t; }],
    ['約', /約\s*(?=\d)/g, '~'], ['左右', /(\d{1,2}:\d{2})\s*左右/g, '~$1'], ['起', /(\d{1,2}:\d{2})\s*起(?!飛)/g, '$1 onwards'],
    ['w', /今日接送起點|今日住宿位置|依接送通知調整|套票與預訂|套票午餐|晚餐時|回別墅前|辦理入住|報到|起飛|降落|抵達|出發|集合|乘船|搭船|送回|接送|入住|退房|機上|開始|結束/g, function (x) { return ' ' + { '今日接送起點': "today's pick-up point", '今日住宿位置': "today's stay", '依接送通知調整': 'subject to pick-up notice', '套票與預訂': 'package & booking', '套票午餐': 'package lunch', '晚餐時': 'at dinner', '回別墅前': 'before heading back to the villa', '辦理入住': 'check-in', '報到': 'check-in', '起飛': 'departure', '降落': 'landing', '抵達': 'arrival', '出發': 'departure', '集合': 'meet-up', '乘船': 'boat', '搭船': 'boat', '送回': 'drop-off', '接送': 'pick-up', '入住': 'check-in', '退房': 'check-out', '機上': 'in flight', '開始': 'start', '結束': 'end' }[x] + ' '; }]
  ];
  var WEEK = { '日': 'Sun', '天': 'Sun', '一': 'Mon', '二': 'Tue', '三': 'Wed', '四': 'Thu', '五': 'Fri', '六': 'Sat' };
  // 固定用語 → 譯文；認不得就回傳 null
  function auto(v, lang) {
    if (Array.isArray(v) || lang !== 'en') return null;
    var s = String(v).trim(), G = GLOSS.en, own = function (k) { return Object.prototype.hasOwnProperty.call(G, k); };
    if (own(s)) return G[s];
    var m = s.match(/^(\d{1,2}\/\d{1,2})\s*[（(]?(?:週|星期)?([日天一二三四五六])[)）]?$/);
    if (m) return m[1] + ' ' + WEEK[m[2]];
    if (/[／/、]/.test(s)) { var ps = s.split(/\s*[／/、]\s*/); if (ps.every(own)) return ps.map(function (p) { return G[p]; }).join(' / '); }
    if (/\d{1,2}:\d{2}/.test(s)) {
      var r = s.replace(/（([^（）]*)）/g, function (_, x) { return ' (' + (own(x) ? G[x] : x) + ')'; });
      TIME.forEach(function (t) { r = r.replace(t[1], t[2]); });
      r = r.replace(/\s*[／/]\s*/g, ' / ').replace(/\s*｜\s*/g, ' | ').replace(/；\s*/g, '; ').replace(/，\s*/g, ', ').replace(/\s{2,}/g, ' ').replace(/\(\s+/g, '(').replace(/\s+([),;])/g, '$1').trim().replace(/^[a-z]/, function (x) { return x.toUpperCase(); });
      if (!CJK.test(r)) return r;
    }
    return null;
  }
  // 在英文介面改了日期或時間：換回原文的寫法存進原文欄位（排序與天數都看原文）
  function toSource(s) {
    s = String(s);
    var m = s.match(/^(\d{1,2}\/\d{1,2})\s+(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\w*$/i);
    if (m) return m[1] + ' ' + '日一二三四五六'['sunmontuewedthufrisat'.indexOf(m[2].toLowerCase()) / 3];
    return s.replace(/(?:~|\babout\s+)\s*(?=\d)/gi, '約 ').replace(/(\d{1,2}:\d{2})\s*onwards/gi, '$1 起').replace(/\bbefore\s+(\d{1,2}:\d{2})/gi, '$1 前').replace(/\s*\(travel buffer\)/gi, '（交通預留）');
  }

  /* ---------- 查翻譯 ---------- */
  // row 是放 i18n 的那一列；回傳譯文，沒有就 null
  function find(row, kind, v, lang) {
    if (lang === SOURCE) return v;
    if (!hasCJK(v)) return typeof v === 'string' ? v.replace(/\s*；\s*/g, '; ').replace(/\s*、\s*/g, ', ') : v; // 店名之間的全形標點
    var d = row && row.i18n && row.i18n[lang], k = keyOf(kind, v);
    if (d && Object.prototype.hasOwnProperty.call(d, k)) return d[k];
    return auto(v, lang);
  }
  // 沒有翻譯時顯示原文：寧可看到中文，也不要看到過期的英文
  function pick(row, kind, v, lang) { var t = find(row, kind, v, lang); return t == null ? v : t; }
  // 整列換成某個語言；_r 是原始資料（判斷日期、分類時用原文）
  function localize(table, row, lang) {
    var o = Object.assign({}, row, { _r: row });
    if (lang === SOURCE) return o;
    Object.keys(FIELDS[table].cols).forEach(function (c) { if (row[c] != null) o[c] = pick(row, kindOf(table, c), row[c], lang); });
    var sub = function (list, t) { return list.map(function (x) { var y = Object.assign({}, x); Object.keys(FIELDS[t].cols).forEach(function (c) { if (x[c]) y[c] = pick(row, 'p', x[c], lang); }); return y; }); };
    if (table === 'checks' && row.detail) o.detail = ckCopy(row.detail, o.detail);
    if (Array.isArray(row.photos)) o.photos = sub(row.photos, 'photo');
    if (Array.isArray(row.files)) o.files = sub(row.files, 'file');
    return o;
  }
  // 這一列所有要翻譯的文字
  function texts(table, row) {
    var out = [], add = function (t, src, index) { Object.keys(FIELDS[t].cols).forEach(function (c) { var v = src[c]; if (v != null && hasCJK(v)) { var k = kindOf(t, c); out.push({ part: t, index: index, col: c, name: FIELDS[t].cols[c], kind: k, value: v, key: keyOf(k, v) }); } }); };
    add(table, row);
    (row.photos || []).forEach(function (p, i) { add('photo', p, i + 1); });
    (row.files || []).forEach(function (f, i) { add('file', f, i + 1); });
    return out;
  }
  // 網站開放的語言（第一個一定是原文）
  function active(trip) {
    var l = trip && Array.isArray(trip.languages) ? trip.languages : Object.keys(LANGS);
    return [SOURCE].concat(l.filter(function (x) { return x !== SOURCE && LANGS[x]; }));
  }

  var api = { SOURCE: SOURCE, LANGS: LANGS, FIELDS: FIELDS, GLOSS: GLOSS, hasCJK: hasCJK, kindOf: kindOf, keyOf: keyOf, auto: auto, toSource: toSource, find: find, pick: pick, localize: localize, texts: texts, active: active, ckBare: ckBare, ckTree: ckTree, ckSet: ckSet, ckCopy: ckCopy, ckCarry: ckCarry };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TRIP_I18N = api;
})(this);
