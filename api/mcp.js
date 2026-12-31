// MCP 伺服器（Streamable HTTP，無狀態）：讓任何支援 MCP 的 AI 讀取與編輯行程。
// 端點：<網站>/mcp（也可用 /api/mcp）
const T = require('./_lib/trip');
const { MCP_NAME } = require('./_lib/env');
const { duplicateSite } = require('./_lib/duplicate');
const { syncRoutes } = require('./_lib/route');
const ST = require('./_lib/settings');
const B = require('./_lib/budget');
const D = require('./_lib/docs');
const A = require('./_lib/actor');
const P = require('./_lib/push');
const AUTH = require('./_lib/auth');
const F = require('./_lib/files');
const OA = require('./_lib/oauth');
const UPD = require('./_lib/update');
const L = require('./_lib/i18n');
const THEMES = require('../dist/themes.js');

const str = d => ({ type: 'string', description: d });
const CHECK_DETAIL = '補充說明，只寫不用勾的內容（人數、時間、注意事項、連結）。要一項一項勾的清單不要寫在這裡，用子待辦（parent_id）；大項已經有子待辦時，在這裡再寫同一份清單會被拒絕。只用純文字、「- 」條列與連結，不要用 **粗體** 這類符號（會被去掉）。每個項目獨立換行並以 - 加空格開頭；例如「- 確認早餐\n- [查看菜單](https://example.com/menu)」。使用真正的換行，不要傳字面上的反斜線加 n 或 HTML。說明需要分層時，子項的「- 」前面多空兩格（每深一層再多兩格），網站會排成可收合的分組，例如「- 取票方式\n  - 現場出示 QR code\n  - 帶護照核對姓名」。';
const ARR_NEST = ' 巢狀清單：子項是單獨一個字串、前面多空兩格，例如 ["- 必點", "  - 髒鴨飯", "  - 烤乳豬"]，網站會把「必點」排成可收合的分組。';
const SUB_CHECK = '階層式待辦：給 parent_id 就是那個待辦底下的子待辦（子待辦也可以再當大項往下分層）。每個子待辦都有自己的勾選框；有子待辦的大項在網站上可以收合、顯示進度（例如 3/7），子待辦全部完成大項就自動完成，取消任何一個大項就變回未完成。要一項一項勾的清單（隨身物品、採買）只用子待辦，每一項各呼叫一次，不要寫在 detail。寫之前先用 get_itinerary 看那個待辦的 sub_items：已經有子待辦就直接改或增加子待辦，不要另外再寫一份。';
const LINK_STYLE = '用 [名稱](https://…) 寫連結。句中連結與正文同字級、不撐行高；要顯示藥丸按鈕，就把連結放在沒有其他文字的獨立一行（陣列欄位可用單獨一個字串）。';
const ITEM_PROPS = {
  time: str('時間，例如 "19:00" 或 "約 19:00–20:00"。會依時間自動排序。只寫時間；雨備用 rain_backup 設定，不要寫「雨備」或加括號註記'),
  type: str('類型，例如 景點、餐廳、咖啡、行程、交通、住宿、按摩、購物'),
  note: str('標題下方的一句簡短說明 ' + LINK_STYLE + ' 需要分項時也可以寫成巢狀清單（子項前面多空兩格）。'),
  reserve: str('預訂狀態，例如 "需訂位"、"待購買"、"已訂"。訂好後改成「已訂」或「已購買」。需要訂位／購票的事項請另外用 add_checklist_item 建一則待辦，把連結寫在說明裡'),
  booking_url: str('預訂連結'),
  travel_mode: { type: 'string', enum: ['car', 'walk', 'boat', 'plane'], description: '從前一個地點到這裡的交通方式：car 開車（預設，地圖沿道路畫實線）、walk 步行（地圖自動算出走路的路線，畫成圓點）、boat 搭船、plane 搭飛機（地圖畫弧形虛線）。用走的到這一站就設 walk，不要留 car，否則會畫成開車繞的路。例如到佩尼達島的快艇碼頭→島上第一站用 boat' },
  food: { type: 'array', items: { type: 'string' }, description: '吃什麼／必點，每行一個字串 ' + LINK_STYLE + ARR_NEST },
  booking: { type: 'array', items: { type: 'string' }, description: '預訂方式，每行一個字串。分組條列："**訂單**"、"- 項目"、"**集合與聯絡**"…，不要寫成一大段 ' + LINK_STYLE + ARR_NEST },
  notes_for_day: { type: 'array', items: { type: 'string' }, description: '當天注意事項，每行一個字串；多件事用 "- " 條列 ' + LINK_STYLE + ARR_NEST },
  rain_plan: { type: 'array', items: { type: 'string' }, description: '下雨時這一站要怎麼改，每行一個字串；多件事用 "- " 條列。網站平常不顯示，打開雨天安排時才取代這一站的說明。只寫真的會受下雨影響的站；室內餐廳、按摩、早餐等不受影響的留空。跟下雨無關的提醒（客滿、延誤、供餐）寫在 notes_for_day。要換去別的地點時，另外用 add_place 新增那個地點並設 rain_backup: true ' + LINK_STYLE + ARR_NEST },
  rain_backup: { type: 'boolean', description: 'true＝這是雨備：只有下雨才去的備案地點。網站平常不顯示它，使用者打開雨天安排時才取代原本那一站，並自動加上「雨備」標籤。false＝改回平常就會去的站。不給＝不變。時間、標題、說明都不要再寫「雨備」、「備用行程」或【】（）註記' },
  rain_replaces: str('雨備要取代哪一站：同一天、平常會去的站的項目 id（給了就等於 rain_backup: true）。不給或空字串＝由網站選同一天時段重疊最多的那一站。add_place 沒給 time 時會沿用那一站的時間'),
};
const LOC_PROPS = {
  google_maps_url: str('Google 地圖連結（含 maps.app.goo.gl 短網址）。會自動帶入名稱與座標，最推薦'),
  place_name: str('地點名稱；沒有連結時用名稱搜尋位置（結果為近似，需提醒使用者確認）'),
  lat: { type: 'number', description: '緯度（已知精確座標時）' }, lng: { type: 'number', description: '經度' },
};
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const dayN = { type: 'integer', minimum: 1, description: '第幾天（1 起算）' };

// 翻譯參數：每個寫入文字的工具都有，欄位名稱與原文參數相同
const LIST_FIELDS = new Set(['food', 'booking', 'notes_for_day', 'rain_plan', 'paragraphs']);
const tr = (table, skip = []) => ({ translations: {
  type: 'object', additionalProperties: false,
  description: `其他語言的譯文，跟這次的中文一起存。只要這次傳的文字有中文，就要附上每個欄位的譯文（少了會拒絕儲存）；店名、地名用當地或官方拼法，數字、價格、日期、連結、${table === 'checks' ? '' : '**粗體**、'}"- " 與巢狀清單前面的縮排照留（層次要跟原文一樣），陣列行數要跟原文一樣。純日期（12/27 日）、純時間與常用分類（交通、晚餐、已訂…）會自動翻，可以不附。例如 {"en": {"title": "Tirta Empul Temple", "note": "Short visit; quieter in the morning."}}`,
  properties: Object.fromEntries(L.TARGET_LANGS.map(l => [l, { type: 'object', additionalProperties: false, description: L.I.LANGS[l].label, properties: Object.fromEntries(Object.values(L.I.FIELDS[table].cols).filter(n => !skip.includes(n)).map(n => [n, LIST_FIELDS.has(n) ? { type: 'array', items: { type: 'string' } } : { type: 'string' }])) }])),
} });

// 連接器更新工具後，舊對話看不到新工具；這句會出現在每個工具的回傳裡，舊對話也讀得到
const RECONNECT = '。找不到這兩個工具：請使用者在連接器設定把這個網站中斷後重新連線，還是沒有就開新對話（Tools missing? Ask the user to disconnect and reconnect this site in their connector settings, or start a new conversation.）';

async function itinerary(a = {}) {
  const r = await T.getItinerary(a);
  r.guide = '修改前先讀使用手冊：get_guide（或 ' + T.SITE + '/skill.md）';
  try { const n = await L.pendingCount(); if (n) { r.translations_pending = n; r.translations_next = '有內容還沒翻譯：用 get_translation_tasks 取得清單，翻好後用 save_translations 補上' + RECONNECT; } } catch (e) { /* 讀不到不影響行程 */ }
  if (!a.day) { try { const t = await ST.tripBrief(); r.trip = { title: t.title, travelers: t.travelers, start_date: t.start_date, end_date: t.end_date, theme: t.theme.preset_name, cover: t.link }; } catch (e) { /* 封面設定讀不到不影響行程 */ } }
  return r;
}

// ChatGPT（深度研究、公司知識）只認這兩個標準工具名稱與回傳格式
async function stdSearch({ query }) {
  const r = await T.search({ query });
  const it = await T.getItinerary({});
  const q = String(query || '').toLowerCase();
  const days = it.days.filter(d => `${d.title} ${d.area} ${d.summary} ${d.date}`.toLowerCase().includes(q))
    .map(d => ({ id: `d${d.day}`, title: `DAY ${d.day} · ${d.date} · ${d.title}`, url: `${T.SITE}/#d${d.day}` }));
  return { results: [...days, ...r.results.map(x => ({ id: x.id, title: `DAY ${x.day} · ${x.title}`, url: `${T.SITE}/#${x.id}` }))].slice(0, 30) };
}
async function stdFetch({ id }) {
  const m = String(id || '').match(/^d(\d+)$/);
  if (m) { const d = await T.getItinerary({ day: +m[1] }); return { id, title: `DAY ${d.day} · ${d.date} · ${d.title}`, text: F.viewText(JSON.stringify(d, null, 1)), url: d.link, metadata: { type: 'day' } }; }
  if (id === 'trip' || id === 'prep') { const t = await ST.getTrip(); return { id, title: t.title, text: F.viewText(JSON.stringify(t, null, 1)), url: t.link, metadata: { type: 'trip' } }; }
  const x = await T.getItem({ item_id: id });
  return { id, title: x.title, text: F.viewText(JSON.stringify(x, null, 1)), url: `${T.SITE}/#${id}`, metadata: { type: 'item' } };
}

async function editStatus(_a, req) {
  const locked = await AUTH.isLocked(), viewLocked = await AUTH.isViewLocked();
  const can = !locked || (req ? await AUTH.canEdit(req) : false);
  return {
    locked, view_locked: viewLocked, can_edit: can, can_view: can || (req ? await AUTH.canView(req) : !viewLocked),
    message: !locked ? '這個網站還沒有設定密碼，任何人都能看也能修改。可以用 set_edit_password 設定。'
      : can ? `這個網站有密碼，這個連線已經解鎖，可以直接修改。${viewLocked ? '看網站也要密碼（附件只有輸入過密碼的人打得開）。' : '目前只有修改要密碼，瀏覽是公開的。'}`
      : `這個網站有修改密碼，這個連線還沒解鎖。請使用者在 AI 的連接器／MCP 伺服器設定按「連線（Connect）」或「登入」，在跳出的頁面輸入修改密碼（輸入一次就會記住）；不支援登入的 AI 可以把 MCP 網址改成 ${T.SITE}/mcp?key=修改密碼。`,
  };
}
const TOOLS = [
  ['get_guide', '使用手冊（第一次修改前必讀）：卡片怎麼形成（有位置＝地圖上的一站，沒位置＝過場列）、交通的寫法與地圖線條、新增景點必備的資訊（位置、照片、訂位、必點、雨備、旅費）、分類用語、照片授權、金額格式與完成前的檢查清單。topic 可只讀一節，例如「交通」「4」「照片」。', obj({ topic: str('只讀某一節：節號或關鍵字，例如 3、交通、景點、照片、檢查；不給回傳整份') }), D.getGuide, true],
  ['get_itinerary', '讀取行程。不給 day 回傳封面摘要、全部天數的摘要、行前待辦清單與說明區塊；給 day 回傳那天每個項目的完整內容。編輯前先呼叫以取得 item id。雨備項目帶 rain_backup: true 與 rain_replaces（下雨時取代哪一站）；被取代的站帶 rain_backups。回答「接下來去哪」時，沒有特別說下雨就略過雨備。', obj({ day: dayN }), itinerary, true],
  ['get_trip', '讀取封面（旅程標題、日期、介紹、封面照片）、行前區塊的標題與說明、目前主題（配色、字體字族與字級、地圖風格），以及可用的主題、顏色欄位、字級欄位。typography_for_destination 是依目前目的地建議的字體，還沒寫進主題。', obj({}), ST.getTrip, true],
  ['update_trip', '修改封面與行前區塊：旅程標題、副標、同行的人、目的地、出發／結束日期（封面倒數用）、介紹文字、封面照片、行前區塊標題與說明、須知分頁開關（國內行程關掉、國外行程打開）。只傳要改的欄位。封面照片可用 cover_from_item（行程中某項目的照片）、cover_image_url（網路圖片或 /api/upload 回傳網址）、cover_image_base64。', obj({ ...tr('trip'),
    title: str('封面大標題，例如「峇里島跨年」'), subtitle: str('封面副標，一句話'), travelers: str('同行的人，例如「Ben & Irene」'), destination: str('目的地英文，例如「Bali, Indonesia」，顯示在封面小字'),
    start_date: str('出發日期 YYYY-MM-DD'), end_date: str('回程日期 YYYY-MM-DD'), intro: str('封面介紹文字（2–3 句）'),
    cover_from_item: str('用這個項目 id 的照片當封面'), cover_photo_index: { type: 'integer', minimum: 1, description: '搭配 cover_from_item：第幾張照片，預設 1' },
    cover_image_url: str('封面照片網址；空字串表示不用照片'), cover_image_base64: str('封面照片 base64'), cover_caption: str('封面照片說明'),
    cover_focus: str('照片對齊位置（CSS object-position），例如 center、center 30%、left top；主體被裁到時調整'),
    prep_title: str('行前區塊標題'), prep_intro: str('行前區塊說明文字'),
    notes_enabled: { type: 'boolean', description: '行前區塊要不要顯示「須知」分頁。出國行程用 true（簽證、入境申報、旅遊稅、海關等）；國內行程通常不需要，用 false，只留「待辦與預訂」' },
    languages: { type: 'array', items: { type: 'string', enum: Object.keys(L.I.LANGS) }, description: '網站提供的語言。預設 ["zh-Hant","en"]；只給 ["zh-Hant"] 會隱藏語言切換，之後修改也不用附翻譯' },
    notes_title: str('須知分頁的名稱，預設「入境與須知」；例如日本可用「入境與須知」，國內長途可用「出發須知」'),
  }), ST.updateTrip],
  ['set_theme', '設計整個網站的主題（配色、字體字族與字級、地圖底圖與色調），所有人立即看到。規劃新目的地時，字體要跟配色一樣依目的地的文化來挑，不要只改顏色：fonts 要有標題與內文（Google Fonts 英文名稱，中文會自動用蘋方／Noto／微軟正黑體），以及 sizes（body 約 15、label 與 button 至少 14）。可先看 get_trip 的 typography_for_destination。傳完整的 colors、fonts、map_style 與 map 細調，並取個 name。preset 只是起點。回傳 contrast_warnings 或 readability_warnings 時請修正再呼叫一次。', obj({
    name: str('這套主題的名稱，例如「羅馬・大理石與赭紅」'),
    preset: { type: 'string', enum: Object.keys(THEMES.PRESETS), description: '起點範例（會清除先前的自訂）：' + Object.entries(THEMES.PRESETS).map(([k, p]) => `${k}＝${p.name}`).join('；') },
    colors: { type: 'object', additionalProperties: false, properties: Object.fromEntries(Object.entries(THEMES.COLOR_KEYS).map(([k, d]) => [k, { type: 'string', description: `${d}。#RRGGBB；空字串表示回到起點範例的顏色` }])), description: '配色。background／surface 用淺色（文字是深色）；primary 要夠深（按鈕上的字是 surface 色）；accent 用來畫地圖路線與重點，要在地圖上醒目；map 是地圖底色與手機狀態列色' },
    fonts: { type: 'object', additionalProperties: false, description: '字體。標題與內文各一個字族，再加上字級。沒傳的字級維持舊版大小。網站是繁體中文：西文字體沒有中文字形時會自動接上蘋方、Noto Serif TC、Noto Sans TC、微軟正黑體。', properties: {
      display: str('標題字體（Google Fonts 英文名稱），例如 Playfair Display、Libre Baskerville、Cormorant Garamond、Noto Serif TC；或 system-serif'),
      display_kind: { type: 'string', enum: ['serif', 'sans'], description: '標題是襯線或無襯線。中文會用對應的宋體或黑體' },
      body: str('內文字體，例如 Source Sans 3、DM Sans、Noto Sans TC；system-sans 為裝置字體（蘋方／微軟正黑體，中文最清楚）'),
      body_kind: { type: 'string', enum: ['serif', 'sans'], description: '內文是襯線或無襯線' },
      sizes: { type: 'object', additionalProperties: false, description: '字級，單位 px。標籤 label 與按鈕 button 至少 14，內文 body 約 15。不傳的項目維持各元素原本的大小；空字串表示回到起點範例的字級。', properties: Object.fromEntries(Object.entries(THEMES.SIZE_KEYS).map(([k, [d, lo, hi]]) => [k, { type: 'number', minimum: lo, maximum: hi, description: `${d}（${lo}～${hi}）` }])) },
    } },
    map_style: { type: 'string', enum: Object.keys(THEMES.MAP_STYLES), description: '地圖風格起點（換風格會清掉先前的 map 細調）：' + Object.entries(THEMES.MAP_STYLES).map(([k, v]) => `${k}＝${v.name}`).join('、') },
    map: { type: 'object', additionalProperties: false, description: '地圖細調。地圖色調是主題的一部分：每個 preset 都內建搭配好的地圖色調，只改顏色時地圖會自動跟著主題色；要微調才傳這裡，逐項覆蓋，傳空字串表示回到預設。建議依目的地與主題色調整：例如海島用 ocean 或 tint 藍綠、古城用 vintage 或 sepia、極簡主題用 light_gray＋tint accent（雙色）。', properties: {
      base: { type: 'string', enum: Object.keys(THEMES.MAP_BASES), description: '底圖：' + Object.entries(THEMES.MAP_BASES).map(([k, v]) => `${k}＝${v.name}`).join('、') },
      tint: str('染色顏色：優先用主題顏色名稱（primary、accent、map…），地圖會跟著主題配色一起變；也可用 #RRGGBB。保留地圖明暗、換成這個色調'),
      ...Object.fromEntries(Object.entries(THEMES.MAP_ADJUST).map(([k, [d, lo, hi]]) => [k, { type: 'number', minimum: lo, maximum: hi, description: d }])),
    } },
    reset: { type: 'boolean', description: 'true 表示清除所有自訂，只保留 preset' },
  }), ST.setTheme],
  ['set_icon', '設定網站圖示（瀏覽器分頁 favicon、加到手機主畫面的 App 圖示、MCP 圖示）。預設依主題配色自動產生（主色底＋地圖標記），換主題會自動跟著變；想用專屬圖示時給一張圖片：image_url（網路圖片）、image_base64、或 from_item（行程中某項目的照片）。圖片會置中裁成正方形，請選主體大、背景單純、縮到 32px 也認得出來的圖（地標剪影、插畫、標誌），風景照通常太細。reset: true 回到自動圖示。圖案在圖示裡太小或太大時用 scale 調整（1＝原本大小，例如 1.3 放大 30%、0.8 縮小）；只給 scale 會沿用目前的圖片或自動圖示。手機主畫面會把圖示切成圓角或圓形，放大時圖案最外緣要留在中間約 80% 內，通常 1.4 以下。', obj({
    image_url: str('圖示圖片網址（JPEG、PNG、WebP、GIF；建議至少 512×512）'), image_base64: str('圖示圖片的 base64'),
    from_item: str('用這個項目 id 的照片'), photo_index: { type: 'integer', minimum: 1, description: '搭配 from_item：第幾張，預設 1' },
    scale: { type: 'number', minimum: 0.5, maximum: 2, description: '圖案在圖示裡的大小（0.5～2，1＝原本大小）。大於 1 放大圖案、裁掉外圈；小於 1 縮小，外圈用圖片邊緣的顏色補滿。可以單獨給，也可以和新圖片一起給；換圖或 reset 時沒給會回到 1' },
    reset: { type: 'boolean', description: 'true 表示回到依主題自動產生的圖示' },
  }), ST.setIcon],
  ['get_item', '讀取單一項目的完整內容。', obj({ item_id: str('項目 id') }, ['item_id']), T.getItem, true],
  ['search_itinerary', '用關鍵字搜尋所有項目（名稱、說明、餐點、預訂、雨備）。', obj({ query: str('關鍵字') }, ['query']), T.search, true],
  ['add_place', '在某一天新增景點／餐廳／行程，或新增交通過場列（交通不要給位置）。提供 google_maps_url 會自動帶入名稱與位置；title 可省略。下雨才去的備案地點設 rain_backup: true。新增景點時照 get_guide 第 4 節補齊照片、訂位、必點、雨備與前後交通。', obj({ ...tr('items', ['point_name']), day: dayN, title: str('名稱；有 google_maps_url 時可省略'), ...LOC_PROPS, ...ITEM_PROPS }, ['day']), T.addPlace],
  ['update_item', '修改既有項目。只需提供要改的欄位；可改時間、名稱、位置、搬到另一天（day）、設成或取消雨備（rain_backup、rain_replaces）。', obj({ ...tr('items', ['point_name']), item_id: str('項目 id'), day: { ...dayN, description: '搬到第幾天' }, title: str('名稱'), ...LOC_PROPS, clear_location: { type: 'boolean', description: 'true 表示移除地圖位置' }, ...ITEM_PROPS }, ['item_id']), T.updateItem],
  ['move_item', '把項目在當天的順序往前或往後移一格。', obj({ item_id: str('項目 id'), direction: { type: 'string', enum: ['up', 'down'] } }, ['item_id', 'direction']), T.moveItem],
  ['delete_item', '刪除項目（可用 undo_change 還原）。', obj({ item_id: str('項目 id') }, ['item_id']), T.deleteItem],
  ['update_day', '修改某一天的日期、標題、區域、摘要、早餐。', obj({ ...tr('days', ['map_note']), day: dayN, date: str('例如 "12/26 六"'), title: str('標題'), area: str('區域'), summary: str('一兩句：這天是什麼樣的一天、要先知道什麼。不列時間（行程裡已有）、不寫購買狀態（放待辦）'), breakfast: str('早餐安排') }, ['day']), T.updateDay],
  ['add_day', '在行程最後新增一天。', obj({ ...tr('days', ['map_note']), date: str('日期'), title: str('標題'), area: str('區域'), summary: str('摘要'), breakfast: str('早餐') }, ['title']), T.addDay],
  ['delete_day', '刪除整天與其所有項目。破壞性操作，執行前請先向使用者確認。', obj({ day: dayN }, ['day']), T.deleteDay],
  ['add_checklist_item', '新增行前待辦（或某個待辦底下的子待辦）。' + SUB_CHECK + ' 標題開頭寫日期（例如「12/30 Klook 套票」），網站會把它排進那一天；沒寫日期的放在「出發前・整趟」。訂位、購票也是待辦：標題寫「12/29 訂位｜餐廳名」，說明寫人數、注意事項與 [訂位頁](https://…) 連結，訂好就勾選完成。', obj({ ...tr('checks'), parent_id: str('大項待辦的 id：給了就新增成它底下的子待辦。子待辦標題不用寫日期，會跟著大項歸到同一天。'), title: str('待辦事項（純文字，不要用 **粗體** 這類符號）'), detail: str(CHECK_DETAIL + ' ' + LINK_STYLE) }, ['title']), T.checklistAdd],
  ['update_checklist_item', '修改或勾選行前待辦（done: true 表示已完成）。勾選有子待辦的大項會把底下全部一起勾選或取消；勾選子待辦時網站會自動重算大項。有子待辦的大項，清單內容改在子待辦（改某一項用它的 id、加一項用 add_checklist_item 的 parent_id、刪一項用 delete_checklist_item），不要在大項的 detail 再寫一份。', obj({ ...tr('checks'), check_id: str('待辦 id（要改清單裡的某一項，用那個子待辦的 id）'), title: str('標題（純文字，不要用 **粗體** 這類符號）'), detail: str(CHECK_DETAIL + ' ' + LINK_STYLE), done: { type: 'boolean' } }, ['check_id']), T.checklistUpdate],
  ['delete_checklist_item', '刪除行前待辦；大項底下的子待辦會一起刪除。', obj({ check_id: str('待辦 id') }, ['check_id']), T.checklistDelete],
  ['get_note_section', '讀取行前說明區塊（例如簽證與入境）的內容。', obj({ note_id: str('區塊 id') }, ['note_id']), T.getNote, true],
  ['save_note_section', '新增或修改「須知」分頁裡的說明區塊（簽證、入境申報、旅遊稅、海關等）。給 note_id 為修改，不給為新增。paragraphs 每段一個字串，網站會排成步驟清單：可先放一段前言；每個步驟用一行短標題「時間：要做的事」（例如「12/15 前：申請 e-VOA」，28 字內、不加句號），下一段寫內容，每句以「。」結尾會變成一個條列點；最後一段可以只放連結（[名稱](網址)，用｜分隔），會變成參考連結按鈕。以「- 」開頭的段落會排成清單（不會被當成步驟標題）；子項段落前面多空兩格，就是可收合的巢狀清單。國內行程通常不需要，可用 update_trip 的 notes_enabled: false 關掉須知分頁。', obj({ ...tr('notes'), note_id: str('區塊 id'), title: str('標題'), paragraphs: { type: 'array', items: { type: 'string' } } }), T.saveNote],
  ['delete_note_section', '刪除行前說明區塊。', obj({ note_id: str('區塊 id') }, ['note_id']), T.deleteNote],
  ['get_budget', '查看旅費總覽：總計與每人新台幣、已付／待付／預估、各類別小計、未報價與缺匯率的項目，以及每筆費用（含 expense_id）。金額都是依網站設定的匯率約略換算。', obj({}), B.getBudget, true],
  ['save_expense', '新增或修改一筆旅費（網站行前區塊的「旅費」分頁）。給 expense_id 為修改（只需提供要改的欄位），不給為新增。amount 用原幣（例如 IDR 1250000），網站依匯率換算新台幣；還沒有報價就不要給 amount，不要估算或捏造。網站依類別列出，不分天。', obj({ ...tr('expenses'),
    expense_id: str('要修改的費用 id；新增時不給'), title: str('名稱，例如「Bambu 晚餐」「來回機票」'),
    category: str('類別：住宿、交通、餐飲、活動、按摩、購物、其他'),
    amount: { type: ['number', 'null'], description: '原幣金額；null 表示未報價' }, currency: str('幣別代碼，例如 TWD、IDR、USD；預設 TWD'),
    tax: { type: 'string', enum: ['included', 'excluded', 'unknown'], description: 'included＝稅服後（含稅與服務費）、excluded＝稅服前（另加稅服）、unknown＝未確認' },
    status: { type: 'string', enum: ['paid', 'due', 'estimate'], description: 'paid＝已付、due＝已確定待付、estimate＝預估' },
    paid_by: str('誰付的，例如 Ben'), note: str('備註，例如報價來源與日期、[訂單](https://…) 連結'),
  }), B.saveExpense],
  ['delete_expense', '刪除一筆旅費（可用 undo_change 還原）。', obj({ expense_id: str('費用 id') }, ['expense_id']), B.deleteExpense],
  ['set_budget', '設定旅費的匯率與人數。rates 是「1 單位外幣＝多少新台幣」，例如 {"IDR": 0.00196, "USD": 32.4}，設定時請一併給 rate_date（匯率查詢日期，YYYY-MM-DD），並使用實際查到的匯率；給 null 移除某幣別。people 用來算每人金額。surcharge_percent 是稅服前金額要加計的百分比（例如峇里島餐廳常見的 ++ 標示），留空則不加。', obj({
    rates: { type: 'object', additionalProperties: { type: ['number', 'null'] }, description: '幣別 → 新台幣匯率' }, rate_date: str('匯率日期 YYYY-MM-DD'),
    people: { type: ['integer', 'null'], minimum: 1, description: '分攤人數' }, surcharge_percent: { type: ['number', 'null'], minimum: 0, description: '稅服前金額加計 %；null 表示不加' },
  }), B.setBudget],
  ['get_translation_tasks', '列出還沒翻譯的內容（例如有人在網站上改了中文，或剛開啟新語言）。翻好後用 save_translations 一次存回。', obj({ limit: { type: 'integer', minimum: 1, maximum: 100, description: '一次拿幾筆，預設 40' } }), L.getTasks, true],
  ['save_translations', '批次補上或修正譯文，不會改到中文內容。entries 的格式跟 get_translation_tasks 回傳的一樣：把 fields 裡的中文換成譯文。平常修改內容時直接在該工具附 translations 即可，不需要用這個。', obj({ entries: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['target', 'lang', 'fields'], properties: {
    target: { type: 'string', enum: ['trip', 'day', 'item', 'checklist', 'note', 'expense', 'photo', 'item_file', 'checklist_file', 'expense_file'] },
    id: str('項目、待辦等的 id；day 是第幾天；photo 是所屬項目的 id'), index: { type: 'integer', minimum: 1, description: 'photo 與 *_file：第幾個' },
    lang: { type: 'string', enum: L.TARGET_LANGS }, fields: { type: 'object', additionalProperties: true, description: '欄位 → 譯文（陣列欄位給陣列）' },
  } } } }, ['entries']), L.saveAll],
  ['add_photo', '在項目上新增照片。給 image_url（網路上的圖片網址，或先用 /api/upload 上傳本機圖片取得的網址）或 image_base64（小於約 3MB）。支援 JPEG、PNG、WebP、GIF，上限 8MB。第 1 張會顯示在地圖卡片上。', obj({ ...tr('photo'), item_id: str('項目 id'), image_url: str('圖片網址'), image_base64: str('圖片的 base64（可含 data: 開頭）'), title: str('照片標題，預設用項目名稱'), caption: str('說明，例如「官方空間照」'), credit: str('作者／授權，例如「Wikimedia / CC BY 4.0」'), source: str('來源頁面網址'), position: { type: 'integer', minimum: 1, description: '放在第幾張；預設最後' } }, ['item_id']), T.addPhoto],
  ['update_photo', '修改照片的標題、說明、來源，或調整順序（move_to=1 設為封面）。', obj({ ...tr('photo'), item_id: str('項目 id'), index: { type: 'integer', minimum: 1, description: '第幾張（get_item 的 photos.index）' }, title: str('標題'), caption: str('說明'), credit: str('作者／授權'), source: str('來源網址'), move_to: { type: 'integer', minimum: 1, description: '移到第幾張' } }, ['item_id', 'index']), T.updatePhoto],
  ['attach_file', '附上憑證或文件（門票、訂房確認、電子機票、保險單等 PDF，也接受 JPEG／PNG／WebP 截圖），上限 20MB。附在行程項目（item_id）、待辦（check_id）或旅費（expense_id）其中一個。給 file_url（網路上的 PDF，或先用 create_upload_url 拿一次性網址上傳本機檔案後取得的網址）或 file_base64（小檔案才用，大約 1MB 以上請改用 create_upload_url）。網站上會顯示成可點開、可離線看的憑證連結。檔案放在私人空間，透過網站打開：網站打開「看網站也要密碼」（get_edit_status 的 view_locked）時，只有輸入過網站密碼的人打得開；沒打開時，知道網站網址的人都看得到。附落地簽、觀光稅、保險等私人文件前先確認 view_locked 是 true，沒有就先提醒使用者。不要附信用卡號碼或密碼。', obj({ ...tr('file'), item_id: str('行程項目 id（三選一）'), check_id: str('待辦 id（三選一）'), expense_id: str('旅費 id（三選一）'), file_url: str('檔案網址'), file_base64: str('檔案的 base64（可含 data: 開頭）'), title: str('顯示名稱，例如「Klook 電子票券」「Wawa 訂房確認」'), note: str('補充，例如「入場出示 QR」'), filename: str('原始檔名（選填）') }), T.attachFile],
  ['create_upload_url', '拿一個一次性的上傳網址，把使用者電腦或對話裡的檔案直接傳到網站（不用把檔案轉成 base64 塞進工具參數，大檔案也傳得上；不用網站密碼）。用法：把檔案的二進位內容 POST 到 upload_url（例如 curl -s --data-binary @"檔案.pdf" "<upload_url>"），回傳的 url 再當 attach_file 的 file_url（kind=photo 時當 add_photo 的 image_url）。kind=file（預設）一律存進私人附件空間，PDF 與 JPEG／PNG／WebP 都可以，上限約 4.5MB。網址 15 分鐘內有效、只能用一次；多個檔案就各拿一個。', obj({ kind: { type: 'string', enum: ['file', 'photo'], description: 'file：憑證與私人文件（預設）；photo：景點照片（公開）' }, filename: str('原始檔名（選填，網址會帶上）') }), async (a, req) => {
    const { token, expires_in } = await AUTH.issueUpload(a.kind === 'photo' ? 'photo' : 'file');
    const host = req && req.headers && (req.headers['x-forwarded-host'] || req.headers.host);
    const base = host && /^[\w.-]+(:\d+)?$/.test(host) ? `https://${host}` : T.SITE;
    const url = `${base}/api/upload?ticket=${encodeURIComponent(token)}${a.filename ? `&name=${encodeURIComponent(a.filename)}` : ''}`;
    return { upload_url: url, method: 'POST', expires_in_seconds: expires_in, one_time: true, kind: a.kind === 'photo' ? 'photo' : 'file', example: `curl -s --data-binary @"檔案.pdf" "${url}"`, next: a.kind === 'photo' ? '回傳的 url 當 add_photo 的 image_url' : '回傳的 url 當 attach_file 的 file_url' };
  }],
  ['update_file', '修改已附檔案的顯示名稱或補充說明。', obj({ ...tr('file'), item_id: str('行程項目 id（三選一）'), check_id: str('待辦 id（三選一）'), expense_id: str('旅費 id（三選一）'), index: { type: 'integer', minimum: 1, description: '第幾個檔案（files.index）' }, title: str('顯示名稱'), note: str('補充') }, ['index']), T.updateFile],
  ['remove_file', '移除一個已附的檔案（可用 undo_change 還原）。', obj({ item_id: str('行程項目 id（三選一）'), check_id: str('待辦 id（三選一）'), expense_id: str('旅費 id（三選一）'), index: { type: 'integer', minimum: 1 } }, ['index']), T.removeFile],
  ['remove_photo', '從項目移除一張照片（可用 undo_change 還原）。', obj({ item_id: str('項目 id'), index: { type: 'integer', minimum: 1 } }, ['item_id', 'index']), T.removePhoto],
  ['search', '搜尋行程（天數與項目），回傳 id、標題與網址；再用 fetch 讀完整內容。', obj({ query: str('關鍵字，例如 按摩、恐龍灣、晚餐') }, ['query']), stdSearch, true],
  ['fetch', '讀取 search 找到的一筆完整內容：天數 id 如 d3、項目 id，或 trip（封面與主題）。', obj({ id: str('search 結果的 id') }, ['id']), stdFetch, true],
  ['get_history', '列出最近的修改紀錄（含 history_id，可用來還原）。', obj({ limit: { type: 'integer', minimum: 1, maximum: 100 } }), T.getHistory, true],
  ['undo_change', '還原一筆修改紀錄：撤銷新增、還原修改前內容，或救回已刪除的資料。', obj({ history_id: { type: 'integer' } }, ['history_id']), T.undoChange],
  ['get_edit_status', '查看這個網站有沒有設定修改密碼，以及目前這個連線能不能修改。修改前想先確認時用；被要求輸入密碼時，請使用者在 AI 的連接器／MCP 設定按「連線（Connect）」或「登入」輸入修改密碼（不用把密碼貼在對話裡）。', obj({}), editStatus, true],
  ['set_edit_password', '設定、修改或取消網站密碼。有密碼時修改要密碼；view_lock: true 時看網站、附件與 AI 讀取也要同一組密碼。第一次設定給 new_password；已經有密碼時，改密碼、取消密碼或切換 view_lock 一定要附 current_password（已解鎖也一樣）。只想切換 view_lock 時不用給 new_password。remove: true 取消密碼（看網站也一起改回公開）。改密碼後，其他裝置與 AI 下次要輸入新密碼。密碼最好請使用者自己在網站上設定，不要請使用者把密碼貼在對話裡，也不要把密碼寫進回覆或其他地方。', obj({
    new_password: str('新的網站密碼（至少 4 個字）'), current_password: str('目前的網站密碼（已經設定過密碼時需要）'), remove: { type: 'boolean', description: 'true＝取消密碼，任何人都能看也能修改' },
    view_lock: { type: 'boolean', description: 'true＝看網站也要密碼（保護行程、旅費、附件與 AI 讀取）；false＝只有修改要密碼' },
  }), null],
  ['check_update', '複製出去的網站：查看公版（範本網站）有沒有新功能、這個網站是否已是最新版本，以及更新前需要做什麼。只讀取，不會改任何東西。', obj({}), UPD.checkUpdate, true],
  ['update_site', '複製出去的網站：把公版最新的功能（程式碼）更新到這個網站。只更新網站功能，行程、旅費、照片等內容都不會變；Vercel 會自動重新部署，約 1–2 分鐘後上線。需要先用 set_github_token 存一次 GitHub 權杖。更新前先用 check_update 讓使用者知道有哪些新功能。', obj({}), UPD.updateSite],
  ['set_github_token', '複製出去的網站：存一個 GitHub 權杖，讓 update_site 能把公版更新寫進這個網站自己的 GitHub repo（只要做一次）。權杖只需要那個 repo 的 Contents 讀寫權限；不要把權杖寫進回覆。', obj({
    token: str('GitHub fine-grained personal access token（github_pat_ 開頭）'), repo: str('這個網站的 GitHub repo，例如 yourname/rome-2027（通常可省略，會自動偵測）'), branch: str('分支（預設自動偵測，通常是 main）'), remove: { type: 'boolean', description: 'true＝移除已存的權杖' },
  }), UPD.setGithubToken],
  ['duplicate_site', '使用者想要「複製一份自己的行程網站」時使用：部署一個全新、獨立的網站到使用者自己的 Vercel 帳號（網址、資料庫、MCP 都是他自己的，不會動到這個網站）。不帶參數呼叫會回傳要先問使用者的問題；問完再帶答案呼叫一次，回傳部署步驟（能執行指令的 AI 照步驟全自動完成，使用者只需登入 Vercel）與給聊天介面用的一鍵部署連結。這個工具本身不會修改任何資料。', obj({
    project_name: str('新網站的專案名稱（英文小寫、數字、-，例如 rome-2027），會成為網址 <名稱>.vercel.app'),
    title: str('旅程標題，例如「羅馬七日」'), travelers: str('同行的人'), destination: str('目的地（英文），例如「Rome, Italy」'),
    start_date: str('出發日期 YYYY-MM-DD'), end_date: str('回程日期 YYYY-MM-DD'),
    start_from: { type: 'string', enum: ['copy', 'import', 'plan', 'blank'], description: 'copy＝沿用這個網站目前的行程當範本；import＝使用者已有行程表，部署後貼給你整理；plan＝部署後由你依使用者偏好排行程；blank＝從空白開始' },
  }), duplicateSite, true],
];
const tripLabel = t => [t && t.travelers, t && t.title].filter(Boolean).join(' ') || '旅行行程';
const instructions = label => `這是「${label}」（${T.SITE}）的編輯介面。行程按天排列，每天有多個項目（景點、餐廳、交通等）。
**修改任何內容前，先呼叫 get_guide 讀使用手冊**（也在 ${T.SITE}/skill.md）：有位置的項目是地圖上的一站、交通寫成沒有位置的過場列並用下一站的 travel_mode 決定線條（走路過去設 walk）、新增景點必須補上照片（附授權）、訂位、必點、受天氣影響才寫的雨備與旅費，完成前照手冊的檢查清單自我檢查。雨備是獨立的設定（rain_backup、rain_replaces），網站會自己加標籤，不要把「雨備」或【】（）註記寫進標題、時間、說明；工具裡沒有這兩個參數，代表工具清單是舊的，請使用者重新連線這個連接器或開新對話。
先用 get_itinerary 了解現況並取得 id，再用 add_place / update_item 等工具修改。新增地點時優先使用 Google 地圖連結。
網站第一頁是封面＋行前資料：封面與行前說明用 update_trip，待辦用 *_checklist_item（要一項一項勾的清單只用 add_checklist_item 的 parent_id 建子待辦，大項會自動收合並顯示進度；寫之前先看現有的 sub_items，已經有子待辦就改子待辦，不要在大項的 detail 再寫一份，會被拒絕；待辦的標題與 detail 不用 ** 這類符號），說明區塊用 save_note_section，旅費用 get_budget / save_expense / set_budget（金額記原幣、附匯率日期，未知報價不捏造）；整站配色、字體、地圖風格用 set_theme；網站圖示（favicon、手機主畫面）預設跟著主題自動產生，要專屬圖示用 set_icon。
規劃新的旅程（例如「幫我規劃羅馬 7 天」）時，網站要跟著目的地變：用 update_trip 換標題、日期、介紹與一張有代表性且有授權的封面照片，再用 set_theme 依目的地文化與封面照片自己設計配色、字體（字族與字級）與地圖風格。字體跟顏色一樣看目的地：例如土耳其用赭褐配 Libre Baskerville，英國用藍、黑或紅配 Playfair Display。標籤與按鈕至少 14px，內文約 15px，而且要能顯示繁體中文。取代現有行程前先跟使用者確認。
**網站有多種語言（目前中文與英文），一定要一起更新**：任何含中文的文字，都要在同一次呼叫用 translations 附上譯文，例如 {"en": {"title": "…"}}；缺少時工具會拒絕儲存並列出要翻的欄位。讀取或修改的結果出現 translations_pending 時，用 get_translation_tasks 與 save_translations 補齊。使用者用哪種語言提問，中文內容仍寫在一般參數、英文寫在 translations。
**找不到翻譯工具時**：連接器新增工具後，進行中的對話不會自動拿到。找不到 get_translation_tasks、save_translations，或修改工具沒有 translations 參數時，先不要改中文，請使用者到連接器設定把這個網站中斷後重新連線；重連後這個對話還是找不到，就開新對話。
Missing translation tools: New connector tools do not appear in a conversation that is already open. If you cannot find get_translation_tasks or save_translations, or the edit tools have no translations parameter, do not edit the Chinese text yet: ask the user to disconnect and reconnect this site in their connector settings. If the tools are still missing after that, start a new conversation.
文字欄位用純文字；連結寫成 [文字](https://網址)。不用勾的長說明可以寫成可收合的巢狀條列：子項的「- 」前面多空兩格，例如「- 取票方式\n  - 現場出示 QR code\n  - 帶護照核對姓名」；行程各欄、須知段落與待辦的補充說明都支援，譯文要保留一樣的縮排。要勾的清單不是用這個，用子待辦。所有修改都會即時同步到網站並留下紀錄，可用 get_history 與 undo_change 還原。
刪除整天等破壞性操作前，請先向使用者確認。完整規則與「使用者問能做什麼」的回答方式見 ${T.SITE}/ai 。
使用者想要一份自己的、獨立的行程網站時，用 duplicate_site（部署到使用者自己的 Vercel，不會改到這個網站）。
網站密碼：網站主人可以設定密碼（set_edit_password）。有密碼時修改工具會要求解鎖；打開「看網站也要密碼」（view_lock）時連讀取也要先解鎖：AI 用戶端會跳出這個網站的密碼頁，使用者輸入一次就記住；被擋下時照錯誤訊息請使用者在連接器設定按「連線」或「登入」，不要請使用者把密碼貼在對話裡。
公版更新：複製出去的網站可以用 check_update 查看公版的新功能，用 update_site 一鍵更新（第一次要先用 set_github_token 存 GitHub 權杖）；只更新網站功能，行程內容不變。`;
const INSTRUCTIONS = instructions('旅行行程');

const TITLES = {
  get_guide: '使用手冊',
  get_itinerary: '查看行程', get_trip: '查看封面與風格', update_trip: '修改封面', set_theme: '設計網站風格', set_icon: '設定網站圖示', get_item: '查看項目', search_itinerary: '搜尋行程',
  add_place: '新增景點', update_item: '修改項目', move_item: '調整順序', delete_item: '刪除項目', update_day: '修改這天', add_day: '新增一天', delete_day: '刪除一天',
  add_checklist_item: '新增待辦', update_checklist_item: '修改待辦', delete_checklist_item: '刪除待辦', get_note_section: '查看說明區塊', save_note_section: '儲存說明區塊',
  delete_note_section: '刪除說明區塊', get_budget: '查看旅費', save_expense: '儲存旅費', delete_expense: '刪除旅費', set_budget: '設定匯率與人數', add_photo: '新增照片', get_translation_tasks: '查看缺少的翻譯', save_translations: '儲存翻譯', attach_file: '附上憑證檔案', create_upload_url: '取得上傳網址', update_file: '修改檔案名稱', remove_file: '移除檔案', update_photo: '修改照片', remove_photo: '移除照片', search: '搜尋', fetch: '讀取內容', get_history: '修改紀錄', undo_change: '還原修改',
  duplicate_site: '複製一份自己的網站', get_edit_status: '查看修改權限', set_edit_password: '設定修改密碼', check_update: '檢查公版更新', update_site: '更新到公版最新版', set_github_token: '設定 GitHub 權杖',
};
const LOCKED_HINT = () => `請使用者在 AI 的連接器／MCP 伺服器設定按「連線（Connect）」或「登入」，在跳出的頁面輸入這個網站的密碼（輸入一次就會記住），不要請使用者把密碼貼在對話裡。收不到登入回呼的雲端 AI：照 ${T.SITE}/ai 的「雲端配對」取得權杖。`;
// 帶著失效的權杖來：說清楚為什麼、接下來怎麼做。狀態碼與標頭維持標準的 401，AI 用戶端照常處理
const ENDED = {
  password: ['這個連線已失效：網站密碼已經更改。', 'The site password was changed. Ask the user to connect again.'],
  expired: ['這個連線已失效：權杖已過期。', 'The token has expired. Refresh it or ask the user to connect again.'],
  removed: ['這個連線已被網站的使用者移除，不能再使用。請停止使用這個網站，不要自行重新連線；使用者要求時才重新配對。', 'This connection was removed by a user of the site. Do not reconnect unless the user asks.'],
};
async function ended(req) { try { const w = await AUTH.endedReason(req); return w ? { why: w, note: ENDED[w][0], hint: w === 'removed' ? '' : LOCKED_HINT(), en: ENDED[w][1] } : { note: '', hint: LOCKED_HINT() }; } catch { return { note: '', hint: LOCKED_HINT() }; } }
const deny = (res, x) => res.setHeader('WWW-Authenticate', OA.challenge() + (x.why ? `, error="invalid_token", error_description="${x.en}"` : ''));
const GUIDE_URI = 'trip://guide';
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const ICON = `${T.SITE}/icon-192.png`;
// MCP 工具標註：讀取工具標 readOnlyHint（iPhone 小工具等用戶端只會自動執行唯讀工具）。
// TOOLS 第 5 欄另外決定權限（不需修改密碼），所以標註和權限不一致的工具在這裡個別修正。
const HINTS = {
  duplicate_site: { readOnlyHint: false, idempotentHint: false, openWorldHint: true }, // 會在使用者自己的 Vercel 部署新網站
  check_update: { openWorldHint: true }, // 讀 GitHub 上的公版
  update_site: { destructiveHint: true, openWorldHint: true }, // 用公版程式碼覆蓋這個網站
  set_github_token: { openWorldHint: true },
  undo_change: { destructiveHint: true }, // 覆蓋目前內容
  set_edit_password: { destructiveHint: true }, // 可以取消或更換密碼
};
const toolList = () => TOOLS.map(([name, description, inputSchema, , ro]) => ({
  name, title: TITLES[name] || name, description, inputSchema,
  annotations: { title: TITLES[name] || name, readOnlyHint: !!ro, destructiveHint: /^(delete_|remove_)/.test(name), idempotentHint: !!ro, openWorldHint: false, ...HINTS[name] },
}));
// 執行工具（MCP 與 /api/tools REST 共用）；修改後同步重算路線
// 開了「看網站也要密碼」時，不用密碼也能用的讀取工具（不含行程內容）
const PUBLIC_READ = new Set(['get_guide', 'get_edit_status', 'check_update']);
const needsKey = name => { const t = TOOLS.find(t => t[0] === name); return !!t && !t[4] && name !== 'set_edit_password'; };
async function callTool(name, args, req) {
  const t = TOOLS.find(t => t[0] === name);
  if (!t) { const e = new Error(`未知的工具：${name}`); e.code = 404; throw e; }
  if (name === 'set_edit_password') {
    const a = args || {};
    if (!a.new_password && !a.remove && a.view_lock !== undefined) { // 只切換「看網站也要密碼」
      if (!(await AUTH.isLocked())) { const e = new Error('要先設定網站密碼（new_password），才能讓看網站也要密碼'); e.code = 400; throw e; }
      if (!(a.current_password && await AUTH.checkPassword(a.current_password))) { const e = new Error('切換「看網站也要密碼」要附上目前的網站密碼（current_password）。最好請使用者自己到網站右上角「⋯」選單的「網站密碼」切換。'); e.code = 401; throw e; }
      const out = await AUTH.setViewLock(!!a.view_lock);
      return { ...out, message: out.view_locked ? '已打開：看網站、附件和 AI 讀取都要輸入網站密碼。' : '已關掉：瀏覽改回公開，只有修改要密碼。' };
    }
  }
  if (!t[4] || !PUBLIC_READ.has(name)) { if (!(await AUTH.canView(req || { headers: {}, query: {} }))) throw AUTH.viewLockedError(req ? (await ended(req)).note : ''); }
  if (name === 'set_edit_password') return AUTH.setPassword(args || {}, req).then(r => { delete r.token; return { ...r, next: r.locked ? '之後用 AI 修改時，AI 會請使用者輸入一次修改密碼（在連接器設定按「連線」或「登入」）。' : undefined }; });
  if (needsKey(name) && !(await AUTH.canEdit(req || { headers: {}, query: {} }))) throw AUTH.lockedError(req ? (await ended(req)).note : '');
  const result = await t[3](args || {}, req);
  if (!t[4] && name !== 'create_upload_url') { try { const r = await syncRoutes(); if (r.length) result.route_updated = true; } catch (e) { /* 路線失敗不影響修改本身 */ } if (name !== 'save_translations') P.notifySoon();
    if (result && result.pending === undefined) { try { const n = await L.pendingCount(); if (n) { result.translations_pending = n; result.translations_next = '還有內容沒翻譯：用 get_translation_tasks 取得清單，翻好後用 save_translations 補上' + RECONNECT; } } catch (e) { /* 不影響修改本身 */ } } }
  return result;
}

async function handle(msg, req) {
  const { id, method, params = {} } = msg;
  const ok = result => ({ jsonrpc: '2.0', id, result });
  if (method === 'initialize') {
    let label = '旅行行程';
    try { label = tripLabel(await ST.tripBrief()); } catch (e) { /* 讀不到封面時用通用名稱 */ }
    return ok({ protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0], capabilities: { tools: { listChanged: false }, resources: { listChanged: false } }, serverInfo: { name: MCP_NAME, title: label, version: '1.2.0', websiteUrl: T.SITE, icons: [{ src: ICON, mimeType: 'image/png', sizes: ['192x192'] }] }, instructions: instructions(label) });
  }
  if (method === 'ping') return ok({});
  if (method === 'tools/list') return ok({ tools: toolList() });
  if (method === 'resources/list') return ok({ resources: [{ uri: GUIDE_URI, name: 'guide', title: '使用手冊（修改前必讀）', description: '卡片、交通、景點必備資訊、分類、照片與檢查清單', mimeType: 'text/markdown' }] });
  if (method === 'resources/read') {
    if (params.uri !== GUIDE_URI) return { jsonrpc: '2.0', id, error: { code: -32002, message: `Resource not found: ${params.uri}` } };
    return ok({ contents: [{ uri: GUIDE_URI, mimeType: 'text/markdown', text: await D.guideText() }] });
  }
  if (method === 'resources/templates/list') return ok({ resourceTemplates: [] });
  if (method === 'prompts/list') return ok({ prompts: [] });
  if (method === 'tools/call') {
    if (!TOOLS.some(t => t[0] === params.name)) return { jsonrpc: '2.0', id, error: { code: -32602, message: `未知的工具：${params.name}` } };
    try {
      const result = await callTool(params.name, params.arguments, req);
      // 附件放在私人空間：回給 AI 的內容裡，舊的附件網址一律換成經過密碼檢查的網站網址
      const text = F.viewText(JSON.stringify(result ?? null, null, 1));
      return ok({ content: [{ type: 'text', text }], structuredContent: JSON.parse(text) });
    }
    catch (e) { return ok({ content: [{ type: 'text', text: `錯誤：${e.message || e}${e.locked ? LOCKED_HINT() : ''}` }], isError: true }); }
  }
  if (id === undefined) return null; // notification
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Authorization, Mcp-Session-Id, MCP-Protocol-Version');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS, DELETE');
  res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method === 'GET') {
    if ((req.headers.accept || '').includes('text/event-stream')) return res.status(405).json({ error: 'SSE stream not supported; use POST' });
    if (req.query.tool) { // 只讀工具可用 GET，方便只能讀網頁的 AI
      const t = TOOLS.find(t => t[0] === req.query.tool && t[4]);
      if (!t) return res.status(400).json({ error: '只有讀取類工具可用 GET；修改請用 POST（見 /llms.txt）' });
      if (!PUBLIC_READ.has(t[0]) && !(await AUTH.canView(req))) { const x = await ended(req); deny(res, x); return res.status(401).json({ error: `${x.note}這個網站需要密碼才能瀏覽。${x.hint}` }); }
      const { tool, ...args } = req.query;
      for (const k of ['day', 'limit']) if (args[k] !== undefined) args[k] = Number(args[k]);
      try { return res.status(200).json(await t[3](args)); } catch (e) { return res.status(400).json({ error: String(e.message || e) }); }
    }
    return res.status(200).json({ name: `${MCP_NAME} MCP server`, transport: 'streamable-http', endpoint: `${T.SITE}/api/mcp`, docs: `${T.SITE}/llms.txt`, guide: `${T.SITE}/skill.md`, tools: TOOLS.map(t => t[0]) });
  }
  if (req.method === 'DELETE') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).end();
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  if (!body) return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
  const batch = Array.isArray(body), msgs = batch ? body : [body];
  // 記下是誰、用哪個 AI 改的：initialize 時把用戶端名稱放進 session id，之後每個請求都會帶回來
  const init = msgs.find(m => m && m.method === 'initialize'), ci = init && init.params && init.params.clientInfo;
  if (init) res.setHeader('Mcp-Session-Id', A.sessionId(ci));
  // 開了「看網站也要密碼」、這個連線還沒解鎖：除了說明類工具，一律回 401，讓 AI 用戶端跳出這個網站的密碼頁
  const onlyPublic = msgs.every(m => !m || m.method !== 'tools/call' || PUBLIC_READ.has(m.params && m.params.name));
  const needView = msgs.some(m => m && ['tools/call', 'resources/read'].includes(m.method)) && !onlyPublic;
  if ((init || needView) && await AUTH.isViewLocked() && !(await AUTH.canView(req))) {
    const x = await ended(req); deny(res, x);
    const m = msgs.find(m => m && m.id !== undefined);
    return res.status(401).json({ jsonrpc: '2.0', id: m ? m.id : null, error: { code: -32001, message: `${x.note}這個網站需要密碼才能瀏覽。${x.hint}` } });
  }
  // 有修改密碼、這個連線還沒解鎖，又要執行修改工具：回 401，支援標準登入的 AI 會跳出這個網站的密碼頁（輸入一次就記住）
  if (msgs.some(m => m && m.method === 'tools/call' && m.params && needsKey(m.params.name)) && !(await AUTH.canEdit(req))) {
    const x = await ended(req); deny(res, x);
    const m = msgs.find(m => m && m.method === 'tools/call');
    return res.status(401).json({ jsonrpc: '2.0', id: m ? m.id : null, error: { code: -32001, message: `${x.note}需要網站密碼才能修改。${x.hint}` } });
  }
  const out = (await A.run(A.fromRequest(req, 'mcp', ci), () => Promise.all(msgs.map(m => handle(m, req))))).filter(Boolean);
  if (!out.length) return res.status(202).end();
  res.status(200).json(batch ? out : out[0]);
};

module.exports.TOOLS = TOOLS;
module.exports.TITLES = TITLES;
module.exports.callTool = callTool;
module.exports.INSTRUCTIONS = INSTRUCTIONS;
