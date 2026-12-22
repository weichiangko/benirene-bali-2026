/* 網站主題：配色、字體（字族與字級）、地圖風格。網頁（window.TRIP_THEMES）與 MCP 伺服器（require）共用同一份。
 * 主題存在資料庫 trip.theme：{ preset, name, colors:{…}, fonts:{ display, body, display_kind, body_kind, sizes:{…} }, map_style, map:{…} }，只需寫要覆蓋的項目。
 * 沒寫 fonts.sizes 的舊行程維持原本的字級（各元素 CSS 裡的預設 px）；有寫的才覆蓋。 */
(function (root) {
  // 每個顏色欄位的用途（給 AI 與編輯表單看）
  var COLOR_KEYS = {
    background: '整體背景',
    surface: '卡片、面板底色',
    text: '主要文字',
    muted: '次要文字',
    primary: '主色：按鈕、目前選取的日期',
    primary_dark: '主色的深色版',
    accent: '強調色：路線、標題小字、地點編號',
    accent_dark: '強調色的深色版：時間、類型文字',
    border: '框線',
    soft: '淡色底（標籤、hover）',
    map: '地圖區背景、手機狀態列',
    photo_bg: '照片載入前的底色',
    warn_bg: '提醒底色',
    warn: '提醒文字',
    dash: '交通項目的虛線框',
    handle: '手機面板拖曳把手',
    selected: '選中：目前選取項目的外框與地圖標記（預設跟強調色相同）',
  };
  var CSS_VAR = {
    background: '--bg', surface: '--paper', text: '--ink', muted: '--muted', primary: '--green', primary_dark: '--green-d',
    accent: '--gold', accent_dark: '--brown', border: '--line', soft: '--soft', map: '--map', photo_bg: '--ph',
    warn_bg: '--warnbg', warn: '--warn', dash: '--dash', handle: '--handle', selected: '--sel',
  };
  // 地圖：底圖（Esri 圖磚）＋色調。map_style 是一組起點，map 物件可逐項微調。
  var ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
  var MAP_BASES = {
    street: { name: '街道圖（預設）', layers: ['World_Street_Map'], max: 19 },
    topo: { name: '地形圖（等高線、山地）', layers: ['World_Topo_Map'], max: 19 },
    light_gray: { name: '淺灰極簡（適合搭配強烈主題色）', layers: ['Canvas/World_Light_Gray_Base'], labels: 'Canvas/World_Light_Gray_Reference', max: 16 },
    dark_gray: { name: '深灰夜間', layers: ['Canvas/World_Dark_Gray_Base'], labels: 'Canvas/World_Dark_Gray_Reference', max: 16 },
    satellite: { name: '衛星空照', layers: ['World_Imagery'], labels: 'Reference/World_Boundaries_and_Places', max: 19 },
    ocean: { name: '海洋（海島、潛水行程）', layers: ['Ocean/World_Ocean_Base'], labels: 'Ocean/World_Ocean_Reference', max: 13 },
  };
  // 色調參數（百分比／角度）；tint 是蓋在底圖上的一層顏色，tint_strength 為濃度
  var MAP_ADJUST = {
    saturation: ['飽和度 %，100 為原色，0 為黑白', 0, 200, 100],
    brightness: ['亮度 %，100 為原始', 50, 150, 100],
    contrast: ['對比 %，100 為原始', 50, 150, 100],
    hue_rotate: ['色相旋轉（度），-180～180', -180, 180, 0],
    sepia: ['懷舊泛黃 %', 0, 100, 0],
    grayscale: ['黑白程度 %', 0, 100, 0],
    tint_strength: ['染色濃度 %（搭配 tint 顏色）', 0, 80, 0],
    label_opacity: ['地名文字不透明度 %（淺灰、深灰、衛星、海洋底圖才有獨立地名層）', 0, 100, 100],
    label_warmth: ['地名文字暖色 %：0 為原本灰色，100 為金棕色（只作用在獨立地名層）', 0, 100, 0],
  };
  var MAP_STYLES = {
    natural: { name: '原色', base: 'street' },
    muted: { name: '低飽和', base: 'street', saturation: 45, brightness: 103 },
    mono: { name: '黑白', base: 'street', grayscale: 100, contrast: 92, brightness: 106 },
    warm: { name: '暖色', base: 'street', sepia: 28, saturation: 85 },
    cool: { name: '冷色', base: 'street', saturation: 70, tint: '#4f86b0', tint_strength: 18 },
    vintage: { name: '復古泛黃', base: 'street', sepia: 50, saturation: 70, contrast: 92, brightness: 102 },
    pastel: { name: '粉彩柔和', base: 'street', saturation: 60, brightness: 110, contrast: 85 },
    duotone: { name: '主題雙色（用主題強調色染色）', base: 'light_gray', grayscale: 100, tint: 'accent', tint_strength: 30 },
    ink: { name: '水墨淺灰', base: 'light_gray', grayscale: 100, contrast: 108 },
    night: { name: '夜間深色', base: 'dark_gray' },
    terrain: { name: '地形', base: 'topo', saturation: 85 },
    satellite: { name: '衛星', base: 'satellite' },
    ocean: { name: '海洋', base: 'ocean' },
  };
  // 中文字的備援字體：西文字體沒有中文字時會用這些
  var FALLBACK = {
    serif: "'Songti TC','Noto Serif TC','PMingLiU',serif",
    sans: "-apple-system,system-ui,'PingFang TC','Noto Sans TC','Microsoft JhengHei',sans-serif",
  };
  var SYSTEM = { 'system-serif': "Georgia,'Songti TC','Noto Serif TC',serif", 'system-sans': FALLBACK.sans };

  var PRESETS = {
    bali: {
      name: '峇里島・熱帶文化', description: '森林綠＋陶土棕，古典襯線標題，溫潤的米色紙感。標題 Cormorant Garamond（中文落到宋體），內文系統黑體；標籤 14px、按鈕與內文 15px',
      colors: { background: '#f5f2ea', surface: '#fffdf8', text: '#223c35', muted: '#5d6c65', primary: '#214f43', primary_dark: '#163a31', accent: '#a76c3f', accent_dark: '#8a5530', border: '#dce1d6', soft: '#e8eee5', map: '#e4eadd', photo_bg: '#dfe6d8', warn_bg: '#f5e8da', warn: '#7d4a24', dash: '#c9b39c', handle: '#b9c1b4' },
      // 字族維持原本的搭配（高對比襯線＋系統黑體，中文靠備援）。字級是可讀性修正：沒寫 sizes 的其他主題不會套用。
      fonts: { display: 'Cormorant Garamond', display_kind: 'serif', body: 'system-sans', body_kind: 'sans', sizes: { body: 15, label: 14, button: 15 } },
      map_style: 'natural',
      map: { base: 'street', saturation: 10, brightness: 110, contrast: 90, tint: 'primary', tint_strength: 7 },
    },
    british: {
      name: '英倫・紅黑白', description: '郵筒紅＋墨黑＋白，高對比的英式襯線標題，黑白地圖',
      colors: { background: '#f6f4ef', surface: '#ffffff', text: '#141414', muted: '#5b5b5b', primary: '#141414', primary_dark: '#000000', accent: '#c8102e', accent_dark: '#9b0d23', border: '#e1ddd5', soft: '#efece5', map: '#ecebe7', photo_bg: '#e4e2dc', warn_bg: '#f8e4e6', warn: '#8e0b20', dash: '#c9c2b8', handle: '#bdb8b0' },
      fonts: { display: 'Playfair Display', display_kind: 'serif', body: 'Libre Franklin', body_kind: 'sans' },
      map_style: 'mono',
      map: { base: 'street', grayscale: 100, brightness: 108, contrast: 90 },
    },
    kyoto: {
      name: '京都・藍與朱', description: '藍染深藍＋鳥居朱紅，明朝體標題，和紙底色',
      colors: { background: '#f3efe6', surface: '#fbf8f1', text: '#1f2433', muted: '#5f6372', primary: '#23305a', primary_dark: '#161f3d', accent: '#c0392b', accent_dark: '#8f2a1f', border: '#ddd6c8', soft: '#ebe5d8', map: '#ece6d9', photo_bg: '#e3dccd', warn_bg: '#f6e3dc', warn: '#8f2a1f', dash: '#c8b9a3', handle: '#bdb5a6' },
      fonts: { display: 'Shippori Mincho', display_kind: 'serif', body: 'system-sans', body_kind: 'sans' },
      map_style: 'muted',
      map: { base: 'street', saturation: 15, brightness: 108, contrast: 92, tint: 'primary', tint_strength: 9 },
    },
    nordic: {
      name: '北歐・極簡', description: '冷灰白＋深藍灰，無襯線字體，乾淨留白',
      colors: { background: '#f3f4f3', surface: '#ffffff', text: '#1d2327', muted: '#66717a', primary: '#2f4858', primary_dark: '#1f323e', accent: '#b46a3a', accent_dark: '#8f5530', border: '#dfe3e4', soft: '#eaeeef', map: '#e9eced', photo_bg: '#e1e5e6', warn_bg: '#f6ebe2', warn: '#8a5532', dash: '#c3cbcf', handle: '#bcc4c8' },
      fonts: { display: 'Inter Tight', display_kind: 'sans', body: 'Inter', body_kind: 'sans' },
      map_style: 'muted',
      map: { base: 'street', saturation: 15, brightness: 108, contrast: 92, tint: 'primary', tint_strength: 9 },
    },
    mediterranean: {
      name: '地中海・藍白陶土', description: '愛琴海藍＋陶土橘，現代襯線標題，陽光白',
      colors: { background: '#f7f1e8', surface: '#fffaf2', text: '#2a2622', muted: '#6b625a', primary: '#1f4e79', primary_dark: '#143557', accent: '#c96a3f', accent_dark: '#9a4d2b', border: '#e6dccd', soft: '#f0e7da', map: '#efe7da', photo_bg: '#e8dfd1', warn_bg: '#f7e4d8', warn: '#8a4325', dash: '#d3bfa6', handle: '#c8bba8' },
      fonts: { display: 'DM Serif Display', display_kind: 'serif', body: 'DM Sans', body_kind: 'sans' },
      map_style: 'warm',
      map: { base: 'street', saturation: 25, sepia: 15, brightness: 106, contrast: 92, tint: 'accent', tint_strength: 6 },
    },
  };

  var HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
  var FONT = /^[A-Za-z0-9 \-]{2,48}$/;
  // 字級（px）。沒設定的鍵不輸出 CSS 變數，畫面維持各元素原本的大小。
  // [說明, 最小, 最大]。label／button 至少 14，body 約 15（下限 14，低於 15 會警告）。
  var SIZE_KEYS = {
    body: ['內文與段落', 14, 24],
    label: ['標籤、眉題、時間註記、說明小字', 14, 22],
    button: ['按鈕、膠囊、分頁', 14, 24],
    title: ['項目標題', 14, 32],
    heading: ['區塊標題', 16, 64],
    display: ['頁面大標題（電腦）', 20, 96],
    display_touch: ['頁面大標題（手機、平板）', 18, 48],
  };
  var SIZE_VAR = {
    body: '--fs-body', label: '--fs-label', button: '--fs-button', title: '--fs-title',
    heading: '--fs-heading', display: '--fs-display', display_touch: '--fs-display-touch',
  };
  // 跟配色一樣，依目的地的氣質挑字，而不是只套一個預設。每個字體都要能顯示繁體中文：
  // 西文字體沒有中文字形時，stack() 會接上蘋方／Noto／微軟正黑體（見 FALLBACK）。
  var READABLE_SIZES = { body: 15, label: 14, button: 15 };
  var FONT_PLACES = [
    { keys: ['bali', 'indonesia', 'ubud', '峇里'], display: 'Cormorant Garamond', display_kind: 'serif', body: 'system-sans', body_kind: 'sans', why: '峇里島用高對比襯線標題（廟宇石刻與旅遊雜誌的感覺），內文用系統黑體，繁體中文最清楚。' },
    { keys: ['turkey', 'turkiye', 'istanbul', 'cappadocia', 'anatolia', '土耳其'], display: 'Libre Baskerville', display_kind: 'serif', body: 'Source Sans 3', body_kind: 'sans', why: '土耳其行程常以大地赭褐為主色（卡帕多奇亞、奧斯曼），標題用溫暖的文學襯線，內文用易讀黑體。' },
    { keys: ['united kingdom', 'britain', 'england', 'scotland', 'wales', 'london', 'uk', '英國'], display: 'Playfair Display', display_kind: 'serif', body: 'Libre Franklin', body_kind: 'sans', why: '英國用旗幟的藍、黑或紅當主色時，標題配高對比英式襯線，內文配俐落黑體。' },
    { keys: ['japan', 'kyoto', 'tokyo', 'osaka', '日本', '京都'], display: 'Shippori Mincho', display_kind: 'serif', body: 'system-sans', body_kind: 'sans', why: '日本用明朝標題，內文用系統黑體（中文會落到蘋方或 Noto Sans TC）。' },
    { keys: ['italy', 'rome', 'roma', 'florence', 'venice', '義大利', '羅馬'], display: 'Cormorant Garamond', display_kind: 'serif', body: 'DM Sans', body_kind: 'sans', why: '義大利用旅誌襯線標題，像大理石與舊印刷。' },
    { keys: ['greece', 'athens', 'santorini', '希臘'], display: 'DM Serif Display', display_kind: 'serif', body: 'DM Sans', body_kind: 'sans', why: '希臘用現代襯線，配愛琴海的藍白。' },
    { keys: ['france', 'paris', '法國', '巴黎'], display: 'Cormorant Garamond', display_kind: 'serif', body: 'DM Sans', body_kind: 'sans', why: '法國用古典襯線標題。' },
    { keys: ['iceland', 'norway', 'sweden', 'denmark', 'finland', 'nordic', '冰島', '挪威'], display: 'Inter Tight', display_kind: 'sans', body: 'Inter', body_kind: 'sans', why: '北歐用無襯線，冷而乾淨。' },
    { keys: ['taiwan', 'taipei', '台灣', '臺灣', '台北', '臺北'], display: 'Noto Serif TC', display_kind: 'serif', body: 'Noto Sans TC', body_kind: 'sans', why: '台灣標題與內文都用繁體中文網頁字體。' },
  ];
  var FONT_DEFAULT = { display: 'Cormorant Garamond', display_kind: 'serif', body: 'Noto Sans TC', body_kind: 'sans', why: '沒有對上已知地區：標題用旅誌襯線（中文自動落到 Noto Serif TC），內文用 Noto Sans TC，繁體中文一定看得清楚。請再依目的地的建築、文字傳統與封面照片換一組。' };
  var CJK_NOTE = '網站內容是繁體中文。西文 Google Fonts 沒有中文字時，標題會依序用 Songti TC、Noto Serif TC，內文會依序用蘋方（PingFang TC）、Noto Sans TC、微軟正黑體。襯線標題會一併載入 Noto Serif TC，給沒有內建宋體的手機。不要選只有簡體、或完全沒有中文備援的字體。';
  function placeHit(text, keys) {
    var i, k, re;
    for (i = 0; i < keys.length; i++) {
      k = keys[i];
      if (/[a-z]/i.test(k)) {
        re = new RegExp('(?:^|[^a-z0-9])' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:[^a-z0-9]|$)', 'i');
        if (re.test(text)) return true;
      } else if (String(text).toLowerCase().indexOf(k.toLowerCase()) >= 0) return true;
    }
    return false;
  }
  function suggestFonts(text) {
    var raw = String(text || ''), i, hit = null;
    for (i = 0; i < FONT_PLACES.length; i++) if (placeHit(raw, FONT_PLACES[i].keys)) { hit = FONT_PLACES[i]; break; }
    if (!hit) hit = FONT_DEFAULT;
    return {
      fonts: { display: hit.display, display_kind: hit.display_kind, body: hit.body, body_kind: hit.body_kind, sizes: { body: READABLE_SIZES.body, label: READABLE_SIZES.label, button: READABLE_SIZES.button } },
      why: hit.why,
      cjk: CJK_NOTE,
    };
  }

  // 合併預設主題與自訂覆蓋，回傳完整主題
  function resolve(theme) {
    theme = theme || {};
    var base = PRESETS[theme.preset] || PRESETS.bali;
    var colors = {}, k;
    for (k in COLOR_KEYS) colors[k] = (theme.colors && HEX.test(theme.colors[k] || '')) ? theme.colors[k] : (base.colors[k] || colors.accent);
    var f = theme.fonts || {}, bf = base.fonts;
    var fonts = {
      display: FONT.test(f.display || '') ? f.display : bf.display,
      display_kind: f.display_kind === 'sans' || f.display_kind === 'serif' ? f.display_kind : (FONT.test(f.display || '') ? 'serif' : bf.display_kind),
      body: FONT.test(f.body || '') ? f.body : bf.body,
      body_kind: f.body_kind === 'serif' || f.body_kind === 'sans' ? f.body_kind : (FONT.test(f.body || '') ? 'sans' : bf.body_kind),
      sizes: {},
    };
    // 字級：這次覆寫 > 起點範例。兩邊都沒寫的鍵留空，CSS 就維持舊版大小。
    var fsizes = f.sizes || {}, bsizes = bf.sizes || {}, sk;
    for (sk in SIZE_KEYS) {
      var raw = fsizes[sk] != null && fsizes[sk] !== '' ? fsizes[sk] : bsizes[sk];
      if (raw == null || raw === '') continue;
      var sn = +raw;
      if (!isNaN(sn)) fonts.sizes[sk] = Math.round(sn * 10) / 10;
    }
    // 地圖色調是主題的一部分：map 細調 ＞ 主題內建的地圖色調（沒換 map_style 時）＞ map_style 起點 ＞ 預設值
    var style = MAP_STYLES[theme.map_style] ? theme.map_style : base.map_style, st = MAP_STYLES[style], mo = theme.map || {}, m = { style: style };
    var pm = style === base.map_style ? (base.map || {}) : {};
    var pick = function (k) { return mo[k] != null && mo[k] !== '' ? mo[k] : pm[k] != null ? pm[k] : st[k]; };
    m.base = MAP_BASES[pick('base')] ? pick('base') : 'street';
    for (k in MAP_ADJUST) { var a = MAP_ADJUST[k], pv = pick(k), v = pv != null ? +pv : a[3]; m[k] = isNaN(v) ? a[3] : Math.max(a[1], Math.min(a[2], v)); }
    var tint = pick('tint') || '';
    if (tint && COLOR_KEYS[tint]) tint = colors[tint]; // 可用主題顏色名稱，例如 accent
    m.tint = HEX.test(tint) ? tint : '';
    return { preset: PRESETS[theme.preset] ? theme.preset : 'bali', name: theme.name || base.name, colors: colors, fonts: fonts, map_style: style, map: m };
  }
  function stack(family, kind) { return SYSTEM[family] || ("'" + family + "'," + FALLBACK[kind === 'serif' ? 'serif' : 'sans']); }
  // Google Fonts 網址（系統字體不需載入）
  function fontsUrl(t) {
    var fam = [];
    [[t.fonts.display, 'display'], [t.fonts.body, 'body']].forEach(function (p) {
      if (!SYSTEM[p[0]] && fam.indexOf(p[0]) < 0) fam.push(p[0]);
    });
    // iOS 沒有內建中文宋體：襯線標題補上 Noto Serif TC（Mac 會先用內建的宋體，不會下載）
    if (t.fonts.display_kind === 'serif' && fam.indexOf('Noto Serif TC') < 0 && t.fonts.display !== 'Noto Serif TC') fam.push('Noto Serif TC');
    if (!fam.length) return '';
    return 'https://fonts.googleapis.com/css2?' + fam.map(function (n, i) {
      return 'family=' + encodeURIComponent(n).replace(/%20/g, '+') + ':wght@400;500;600;700';
    }).join('&') + '&display=swap';
  }
  // 驗證 AI／表單送來的主題，回傳要存的物件或丟出錯誤
  function clean(input, current) {
    input = input || {};
    var out = input.reset ? {} : JSON.parse(JSON.stringify(current || {}));
    if (input.preset != null) {
      if (!PRESETS[input.preset]) throw new Error('沒有這個主題：' + input.preset + '。可用：' + Object.keys(PRESETS).join('、'));
      out = { preset: input.preset };
    }
    if (input.colors) {
      out.colors = out.colors || {};
      for (var k in input.colors) {
        if (!COLOR_KEYS[k]) throw new Error('沒有這個顏色欄位：' + k + '。可用：' + Object.keys(COLOR_KEYS).join('、'));
        var v = input.colors[k];
        if (v === null || v === '') { delete out.colors[k]; continue; }
        if (!HEX.test(v)) throw new Error(k + ' 必須是 #RRGGBB 色碼');
        out.colors[k] = v.toLowerCase();
      }
    }
    if (input.fonts) {
      out.fonts = out.fonts || {};
      ['display', 'body'].forEach(function (k) {
        var v = input.fonts[k];
        if (v === undefined) return;
        if (v === null || v === '') { delete out.fonts[k]; return; }
        if (!SYSTEM[v] && !FONT.test(v)) throw new Error('字體名稱只能是 Google Fonts 的英文名稱，例如 Playfair Display，或 system-serif／system-sans');
        out.fonts[k] = v;
      });
      ['display_kind', 'body_kind'].forEach(function (k) {
        var v = input.fonts[k];
        if (v === undefined) return;
        if (v !== 'serif' && v !== 'sans') throw new Error(k + ' 只能是 serif 或 sans');
        out.fonts[k] = v;
      });
      if (input.fonts.sizes) {
        out.fonts.sizes = out.fonts.sizes || {};
        for (var sk in input.fonts.sizes) {
          if (!SIZE_KEYS[sk]) throw new Error('沒有這個字級：' + sk + '。可用：' + Object.keys(SIZE_KEYS).join('、'));
          var sv = input.fonts.sizes[sk];
          if (sv === null || sv === '') { delete out.fonts.sizes[sk]; continue; }
          var sn = Number(sv), range = SIZE_KEYS[sk];
          if (!isFinite(sn) || sn < range[1] || sn > range[2]) throw new Error('fonts.sizes.' + sk + ' 要在 ' + range[1] + '～' + range[2] + ' px（' + range[0] + '）');
          out.fonts.sizes[sk] = Math.round(sn * 10) / 10;
        }
        if (!Object.keys(out.fonts.sizes).length) delete out.fonts.sizes;
      }
    }
    if (input.map_style != null) {
      if (!MAP_STYLES[input.map_style]) throw new Error('map_style 只能是：' + Object.keys(MAP_STYLES).join('、'));
      out.map_style = input.map_style;
      if (!input.map) delete out.map; // 換風格時清掉先前的細調
    }
    if (input.map) {
      out.map = out.map || {};
      for (var mk in input.map) {
        var mv = input.map[mk];
        if (mv === null || mv === '') { delete out.map[mk]; continue; }
        if (mk === 'base') { if (!MAP_BASES[mv]) throw new Error('map.base 只能是：' + Object.keys(MAP_BASES).join('、')); out.map.base = mv; }
        else if (mk === 'tint') { if (!HEX.test(mv) && !COLOR_KEYS[mv]) throw new Error('map.tint 要是 #RRGGBB 或主題顏色名稱（例如 accent、primary）'); out.map.tint = mv; }
        else if (MAP_ADJUST[mk]) { var n = Number(mv), r = MAP_ADJUST[mk]; if (isNaN(n) || n < r[1] || n > r[2]) throw new Error('map.' + mk + ' 要在 ' + r[1] + '～' + r[2] + ' 之間'); out.map[mk] = n; }
        else throw new Error('沒有這個地圖設定：' + mk + '。可用：base、tint、' + Object.keys(MAP_ADJUST).join('、'));
      }
      if (!Object.keys(out.map).length) delete out.map;
    }
    if (input.name !== undefined) {
      var nm = String(input.name || '').trim();
      if (nm.length > 40) throw new Error('name 最多 40 個字');
      if (nm) out.name = nm; else delete out.name;
    }
    if (!out.preset) out.preset = (current && current.preset) || 'bali';
    return out;
  }

  // WCAG 對比度，給 AI 自訂配色時檢查可讀性
  function lum(hex) {
    var h = hex.replace('#', ''); if (h.length === 3) h = h.replace(/./g, '$&$&');
    return [0, 2, 4].map(function (i) { var c = parseInt(h.substr(i, 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); })
      .reduce(function (a, c, i) { return a + c * [0.2126, 0.7152, 0.0722][i]; }, 0);
  }
  function contrast(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  // 深色模式：從主題自己的顏色推算（保留色相，換成深底淺字），所以任何自訂主題都有深色版。
  // 主題本來就是深色時不再轉換。
  function hsl(hex) {
    var h = hex.replace('#', ''); if (h.length === 3) h = h.replace(/./g, '$&$&');
    var c = [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16) / 255; }), mx = Math.max.apply(0, c), mn = Math.min.apply(0, c), d = mx - mn, l = (mx + mn) / 2, H = 0;
    if (d) H = mx === c[0] ? ((c[1] - c[2]) / d + 6) % 6 : mx === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4;
    return [H * 60, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l];
  }
  function toHex(H, s, l) {
    var a = s * Math.min(l, 1 - l);
    return '#' + [0, 8, 4].map(function (n) { var k = (n + H / 30) % 12, v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); return ('0' + Math.round(v * 255).toString(16)).slice(-2); }).join('');
  }
  function isDark(c) { return lum(c.background) < 0.18; }
  function dark(c) {
    if (isDark(c)) return c;
    var p = hsl(c.primary), base = function (l, s) { return toHex(p[0], Math.min(p[1], s), l); };
    var o = { background: base(0.07, 0.16), surface: base(0.115, 0.14), soft: base(0.175, 0.14), border: base(0.23, 0.12), map: base(0.09, 0.16), photo_bg: base(0.17, 0.12), dash: base(0.4, 0.1), handle: base(0.38, 0.08) };
    // 前景色：從指定亮度開始往上調，直到在卡片與淡色底上都夠清楚
    var fg = function (src, l, s, ratio, on) {
      var x = hsl(src), hex; s = Math.min(x[1], s);
      for (; l < 0.97; l += 0.01) { hex = toHex(x[0], s, l); if (on.every(function (b) { return contrast(hex, b) >= ratio; })) break; }
      return hex;
    };
    var bgs = [o.background, o.surface, o.soft];
    o.text = fg(c.background, 0.91, 0.18, 7, bgs);
    o.muted = fg(c.muted, 0.66, 0.1, 4.5, bgs);
    o.primary = fg(c.primary, 0.68, 0.36, 4.5, bgs);
    o.primary_dark = fg(c.primary, 0.78, 0.36, 4.5, bgs);
    o.accent = fg(c.accent, 0.62, 0.55, 4.5, bgs);
    o.accent_dark = fg(c.accent_dark, 0.7, 0.5, 4.5, bgs);
    o.selected = fg(c.selected, 0.62, 0.55, 3, bgs);
    // 實心按鈕：維持主題原本的深色主色配淺色字，只調亮到在深色底上看得出邊界
    for (var fl = Math.max(0.2, p[2]); fl < 0.5; fl += 0.01) { o.fill = toHex(p[0], Math.min(p[1], 0.7), fl); if (contrast(o.fill, o.surface) >= 1.9) break; }
    o.on = '#ffffff'; if (contrast('#f6f4ee', o.fill) >= 4.5) o.on = '#f6f4ee';
    var w = hsl(c.warn); o.warn_bg = toHex(w[0], Math.min(w[1], 0.3), 0.17);
    o.warn = fg(c.warn, 0.76, 0.55, 4.5, [o.warn_bg, o.surface]);
    return o;
  }
  // 深色模式的地圖：沿用同一份圖磚（離線下載的也能用），街道圖反相成深色；衛星、海洋與深灰底圖只調暗
  function darkMapFilter(m) {
    var f = mapFilter(m); f = f === 'none' ? '' : f + ' ';
    if (m.base === 'dark_gray') return f.trim() || 'none';
    return f + (m.base === 'satellite' || m.base === 'ocean' ? 'brightness(72%)' : 'invert(1) hue-rotate(180deg) brightness(88%) contrast(86%)');
  }
  function check(t) {
    var c = t.colors, w = [];
    [['text', 'background', 4.5], ['text', 'surface', 4.5], ['muted', 'surface', 4.5], ['surface', 'primary', 4.5, '按鈕文字（surface）在主色上'], ['accent_dark', 'surface', 4.5], ['accent', 'surface', 3], ['warn', 'warn_bg', 4.5]]
      .forEach(function (p) { var r = contrast(c[p[0]], c[p[1]]); if (r < p[2]) w.push((p[3] || (p[0] + ' 在 ' + p[1] + ' 上')) + '對比 ' + r.toFixed(1) + '，建議至少 ' + p[2]); });
    return w;
  }
  function checkType(t) {
    var s = (t.fonts && t.fonts.sizes) || {}, w = [];
    if (s.body != null && s.body < 15) w.push('body 是 ' + s.body + 'px，內文建議約 15px');
    if (s.label != null && s.label < 14) w.push('label 是 ' + s.label + 'px，標籤至少 14px');
    if (s.button != null && s.button < 14) w.push('button 是 ' + s.button + 'px，按鈕至少 14px');
    return w;
  }

  // 地圖的 CSS filter 與圖磚網址（網頁用）
  function mapFilter(m) {
    var f = [];
    if (m.grayscale) f.push('grayscale(' + m.grayscale + '%)');
    if (m.sepia) f.push('sepia(' + m.sepia + '%)');
    if (m.saturation !== 100) f.push('saturate(' + m.saturation + '%)');
    if (m.hue_rotate) f.push('hue-rotate(' + m.hue_rotate + 'deg)');
    if (m.brightness !== 100) f.push('brightness(' + m.brightness + '%)');
    if (m.contrast !== 100) f.push('contrast(' + m.contrast + '%)');
    return f.join(' ') || 'none';
  }
  function tileLayers(m) {
    var b = MAP_BASES[m.base] || MAP_BASES.street, u = function (l) { return ESRI + l + '/MapServer/tile/{z}/{y}/{x}'; };
    return { base: b.layers.map(u), labels: b.labels ? u(b.labels) : '', max: b.max };
  }
  var api = { PRESETS: PRESETS, COLOR_KEYS: COLOR_KEYS, CSS_VAR: CSS_VAR, SIZE_KEYS: SIZE_KEYS, SIZE_VAR: SIZE_VAR, CJK_NOTE: CJK_NOTE, MAP_STYLES: MAP_STYLES, MAP_BASES: MAP_BASES, MAP_ADJUST: MAP_ADJUST, mapFilter: mapFilter, darkMapFilter: darkMapFilter, dark: dark, isDark: isDark, tileLayers: tileLayers, resolve: resolve, stack: stack, fontsUrl: fontsUrl, suggestFonts: suggestFonts, clean: clean, check: check, checkType: checkType, contrast: contrast };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TRIP_THEMES = api;
})(this);
