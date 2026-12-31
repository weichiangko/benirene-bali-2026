/* 旅行行程網站 — 行程資料存在 Supabase，可直接在網站上新增／編輯／刪除 */
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const plain=s=>{const d=document.createElement('div');d.innerHTML=String(s??'');return d.textContent.replace(/\s+/g,' ').trim()};
const pad=n=>String(n).padStart(2,'0');
const byPos=(a,b)=>(a.position-b.position)||String(a.id).localeCompare(String(b.id));
const ICON={l:'<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"></path></svg>',r:'<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"></path></svg>',pin:'<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"></path><circle cx="12" cy="9.5" r="2.5"></circle></svg>'};

/* ---------- 語言：原文是繁體中文；內容的翻譯在每一列的 i18n（i18n.js），介面文字在 i18n-ui.js ---------- */
const I18=window.TRIP_I18N,UITX=window.TRIP_UI||{};
const LANG_KEY='trip-lang';
// ?lang=en 的分享連結 → 這台裝置選過的 → 系統語言（有中文就中文，否則英文）
const LANG_PREF={v:(()=>{let q='';try{const u=new URL(location.href);q=u.searchParams.get('lang')||'';if(q){u.searchParams.delete('lang');history.replaceState(history.state,'',u)}}catch(e){}
 if(I18.LANGS[q]){try{localStorage.setItem(LANG_KEY,q)}catch(e){}return q}
 let v='';try{v=localStorage.getItem(LANG_KEY)||''}catch(e){}if(I18.LANGS[v])return v;
 const ls=navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language||'zh'];return ls.some(l=>/^zh/i.test(l))?I18.SOURCE:'en'})()};
let LANGS_ON=Object.keys(I18.LANGS),LANG=LANG_PREF.v;
const isSrc=()=>LANG===I18.SOURCE;
// 介面文字：$t('第 {0} / {1} 站',i,n)；{0?stop:stops} 依數量選單複數。沒有翻譯就顯示原文
const $t=(s,...a)=>{let r=isSrc()?s:(UITX[LANG]||{})[s];if(r==null)r=s;return a.length?r.replace(/\{(\d)\?([^:{}]*):([^{}]*)\}|\{(\d)\}/g,(_,i,one,many,k)=>i!=null?(String(a[i])==='1'?one:many):a[k]):r};
// HTML 骨架裡的固定文字：記住原文，換語言時重填（已經被程式改寫的就不動）
const STATIC=[];
function collectStatic(){const w=document.createTreeWalker(document.body,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{acceptNode:n=>/^(SCRIPT|STYLE)$/.test(n.nodeName)?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT});let n;
 while((n=w.nextNode())){if(n.nodeType===3){if(I18.hasCJK(n.nodeValue))STATIC.push({n,s:n.nodeValue,v:n.nodeValue})}else for(const a of ['aria-label','aria-roledescription','placeholder','title','alt'])if(n.hasAttribute(a)&&I18.hasCJK(n.getAttribute(a)))STATIC.push({n,a,s:n.getAttribute(a),v:n.getAttribute(a)})}}
function paintStatic(){document.documentElement.lang=LANG;STATIC.forEach(o=>{const cur=o.a?o.n.getAttribute(o.a):o.n.nodeValue;if(cur!==o.v)return;o.v=$t(o.s);if(o.a)o.n.setAttribute(o.a,o.v);else o.n.nodeValue=o.v});paintLang()}
// 語言切換：並排的小膠囊，兩種語言都看得到，色塊滑到目前的語言
function paintLang(){document.querySelectorAll('.langsw').forEach(b=>{const key=LANGS_ON.join();b.hidden=LANGS_ON.length<2;
 if(b.dataset.k!==key){b.dataset.k=key;b.innerHTML=LANGS_ON.map(l=>`<button type="button" data-lang="${l}" lang="${l}" aria-label="${I18.LANGS[l].label}" title="${I18.LANGS[l].label}">${I18.LANGS[l].label}</button>`).join('')}
 b.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',x.dataset.lang===LANG))})}
const langFoot=(cls='')=>`<div class="lfoot ${cls}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3z"/></svg><div class="langsw" role="group" aria-label="${$t('語言')}"></div></div>`;
function setLang(l){if(!I18.LANGS[l]||l===LANG)return;LANG=LANG_PREF.v=l;try{localStorage.setItem(LANG_KEY,l)}catch(e){}
 paintStatic();if($('#gate')){lockout(true);return}
 if(!raw)return;
 rebuild();
 const h=$('#histList');if(h)loadHistory();offPaint()}
collectStatic();

/* ---------- 資料：Supabase ＋ 本機快取 ---------- */
const CFG=window.BALI_CONFIG||{};
// 直接打開本機檔案（file://）時，伺服器功能改用正式網站
const ORIGIN=location.protocol==='file:'?(CFG.site||''):location.origin;
const API=location.protocol==='file:'?ORIGIN:'';
// 修改紀錄記下是誰改的：每個請求帶 x-trip-actor（名字、裝置）；寫入後請伺服器通知其他裝置
const DEV=(()=>{let d=null;try{d=localStorage.getItem('trip-dev');if(!d){d='d-'+Math.random().toString(36).slice(2,10);localStorage.setItem('trip-dev',d)}}catch(e){}return d||'d-tmp'})();
const whoName=()=>{try{return(localStorage.getItem('trip-who')||'').trim()}catch(e){return''}};
const devName=()=>{const u=navigator.userAgent;return /iPad/.test(u)||(/Macintosh/.test(u)&&navigator.maxTouchPoints>1)?'iPad':/iPhone/.test(u)?'iPhone':/Android/.test(u)?'Android':/Mac/.test(u)?'Mac':/Windows/.test(u)?'Windows':'瀏覽器'};
const actorB64=()=>{const a={via:'web',device:devName(),dev:DEV},w=whoName();if(w)a.who=w;return btoa(unescape(encodeURIComponent(JSON.stringify(a))))};
let notifyT;const notifyPush=()=>{clearTimeout(notifyT);notifyT=setTimeout(()=>fetch(API+'/api/push',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"action":"notify"}',keepalive:true}).catch(()=>{}),1500)};
const sbFetch=(u,o={})=>{const h=new Headers(o.headers||{});h.set('x-trip-actor',actorB64());const m=(o.method||'GET').toUpperCase();if(m!=='GET'&&m!=='HEAD'&&/\/rest\/v1\//.test(String(u)))notifyPush();return fetch(u,{...o,headers:h})};
const sb=window.supabase&&CFG.url?window.supabase.createClient(CFG.url,CFG.key,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:sbFetch}}):null;
const CACHE_KEY='bali-trip-v2';
const TABLES=['days','items','checks','notes','trip','expenses'];
const OPTIONAL=new Set(['expenses']); // 舊資料庫還沒有這張表時當成空的
let raw=null,data={days:[],extras:[],checks:[],expenses:[],trip:null},synced=null,online=navigator.onLine;
// 沒有資料庫設定時的封面預設值（資料庫 trip 表為準）
const DEFAULT_TRIP={id:'main',title:'峇里島跨年',subtitle:'8 天 7 夜 · 烏布森林、火山日出、佩尼達島與海邊跨年',travelers:'Ben & Irene',destination:'Bali, Indonesia',start_date:'2026-12-26',end_date:'2027-01-02',intro:'',cover_image:CFG.url?'':'img/87c7e2e1df829e99.webp',cover_caption:CFG.url?'':'Mount Batur 火山日出',cover_focus:'center 45%',prep_title:'行前資料與預訂清單',notes_enabled:true,notes_title:'入境與須知',prep_intro:'勾選和內容都會同步給所有看這個網站的人；店家是否接受預約，以實際確認信為準。',theme:{preset:'bali'}};
const lsGet=k=>{try{return localStorage.getItem(k)}catch(e){return null}},lsSet=(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}};

function splitTime(rawT){const t=plain(rawT).replace(/左 右/g,'左右').replace(/（\s+/g,'（').replace(/\s+（/g,'（');const m=t.match(/\d{1,2}:\d{2}/);if(!m)return{start:'',end:'',approx:false,ttext:t,range:t};let before=t.slice(0,m.index).trim(),after=t.slice(m.index+m[0].length).trim();const approx=/^(約|~)/.test(before);before=before.replace(/^(約|~)/,'').trim();after=after.replace(/^[-–→~]\s*/,'').trim();return{start:m[0],end:[before,after].filter(Boolean).join(' '),approx,ttext:'',range:t}}
// 與伺服器 api/_lib/route.js 一致；開車不加標記
const sigOf=pts=>pts.map(p=>p[0].toFixed(5)+','+p[1].toFixed(5)+(p[2]&&p[2]!=='car'?'@'+p[2]:'')).join(';');
const pinSig=d=>sigOf(d.all.filter(x=>x.pt).map(x=>[...x.pt.latlng,x.pt.mode]));
const mapsQ=ll=>'https://www.google.com/maps/search/?api=1&query='+ll.join(',');

/* ---------- 雨天安排（規則在 plan.js）：平常只有原本的行程，雨備完全不出現；打開後雨備取代原本那一站，編號、地圖和路線跟著換 ----------
   d.all 這天全部的項目；d.base／basePins 原本的行程（封面的統計與照片用）；d.items／pins 目前畫面上的行程，由 planDay 依開關重排 */
const PLAN=window.TRIP_PLAN;
// 打開的那幾天（只算今天打開的：隔天自動回到原本的行程）
const RAIN_KEY='trip-rain',today=()=>{const d=new Date();return d.getFullYear()+'-'+(d.getMonth()+1)+'-'+d.getDate()};
const rainMap=()=>{try{return JSON.parse(lsGet(RAIN_KEY)||'{}')||{}}catch(e){return{}}};
const canRain=d=>!!d&&d.all.some(x=>x.alt||x.rain.length),rainOn=d=>canRain(d)&&rainMap()[d.id]===today();
function setRain(d,on){const m=rainMap(),t=today();for(const k in m)if(m[k]!==t)delete m[k];if(on)m[d.id]=t;else delete m[d.id];lsSet(RAIN_KEY,JSON.stringify(m));planDay(d)}
function planSetup(d){const by=new Map(d.all.map(x=>[x.id,x])),rows=d.all.map(x=>x.row),l=PLAN.links(rows);
 d.all.forEach(x=>{x.alt=PLAN.isBackup(x.row);x.orig=by.get(l[x.id])||null;if(x.alt){const t=PLAN.cleanTime(plain(x.time));Object.assign(x,splitTime(t));x.ttl=x.ttl0=PLAN.cleanTitle(x.ttl0);x.title=PLAN.cleanTitle(x.title);if(x.pt){x.pt.time=t;x.pt.name=PLAN.cleanTitle(x.pt.name)}}
  // 標籤已經分得出雨備和原本的站，說明開頭的「正式行程：」「備用行程：」不用再顯示
  for(const y of x.alt?[x,x.orig]:[])if(y){y.note=PLAN.cleanNote(y.note);y.nt=y.nt0=PLAN.cleanNote(y.nt0)}});
 const pick=on=>PLAN.order(rows,on).map(r=>by.get(r.id));d.base=pick(false);d.wetItems=pick(true);d.basePins=d.base.filter(x=>x.pt);
 // 這天需要的每一段路線：原本的走法和雨天的走法
 d.legNeed=new Set([d.base,d.wetItems].flatMap(a=>PLAN.legKeys(PLAN.points(a.map(x=>x.row)))));d.legs=legMap(d)}
// 雨天的說明：把雨備文字排成一句，取代平常的說明
const wetText=x=>x.rain.map(r=>plain(r).replace(/^[-•・*+]\s+/,'').replace(/\*\*/g,'')).filter(Boolean).join($t('；'));
function planDay(d){const on=d.rain=rainOn(d);
 d.items=on?d.wetItems:S.edit?d.base.flatMap(x=>[x,...d.all.filter(y=>y.alt&&y.orig===x)]).concat(d.all.filter(y=>y.alt&&!y.orig)):d.base;
 const pinned=d.items.filter(x=>x.pt&&(on||!x.alt));let n=0;
 d.all.forEach(x=>{x.n=0;x.wet='';x.ttl=x.ttl0;x.nt=x.nt0;x.go=''});pinned.forEach(x=>{x.n=++n});d.pins=pinned;
 if(on){d.items.forEach((x,i)=>{
   if(x.alt)x.wet='swap';else if(x.rain.length){x.wet='text';x.nt=wetText(x)}
   // 前後那一站換成雨備時，「A → B」的交通列也要跟著換，不然會照著去原本的地方
   else if(!x.pt&&/→/.test(plain(x.row.title))){const a=d.items.slice(0,i).reverse().find(y=>y.pt),b=d.items.slice(i+1).find(y=>y.pt);
    if(a&&b&&(a.alt||b.alt)){x.wet='leg';x.ttl=a.ttl0+' → '+b.ttl0;x.nt=$t('雨天改走這段，車程請看導航。');x.go='https://www.google.com/maps/dir/?api=1&origin='+a.pt.latlng.join(',')+'&destination='+b.pt.latlng.join(',')+'&travelmode=driving'}}})}
 d.routeGeometry=composeRoute(d,PLAN.points(pinned.map(x=>x.row)))}
// 伺服器算好的每一段路線 → 用起訖點找：原本整天的每一段，加上跳過雨備、換成雨備時才會用到的（alt）
function legMap(d){const g=d.row.route_geometry,m=new Map();if(!g||g.type!=='FeatureCollection')return m;
 const p=String(d.row.route_sig||'').split(';').map(x=>{const[c,mode]=x.split('@');return[...c.split(',').map(Number),mode||'car']});
 for(const f of g.features||[]){const k=f.properties&&f.properties.leg;if(Number.isInteger(k)&&p[k+1])m.set(PLAN.legKey(p[k],p[k+1]),f)}
 for(const f of g.alt||[])if(f.properties&&f.properties.key)m.set(f.properties.key,f);return m}
function composeRoute(d,pts){const g=d.row.route_geometry;if(!d.legs.size)return g&&d.row.route_sig===pinSig(d)&&d.pins.length===d.all.filter(x=>x.pt).length?g:null;
 const keys=PLAN.legKeys(pts),hit=keys.filter(k=>d.legs.has(k));if(!hit.length)return null;
 // 還沒算好的那一段先畫短虛線，伺服器算好後會補上
 return{type:'FeatureCollection',features:keys.map((k,i)=>{const f=d.legs.get(k),line=[pts[i],pts[i+1]].map(p=>[p[1],p[0]]);return f?{...f,properties:{...f.properties,leg:i}}:{type:'Feature',properties:{mode:['boat','plane'].includes(pts[i+1][2])?pts[i+1][2]:'straight',leg:i},geometry:{type:'LineString',coordinates:line}}})}}
const legMissing=d=>[...d.legNeed].some(k=>!d.legs.has(k));

function build(r){
 const T0=(r.trip&&r.trip[0])||null;LANGS_ON=I18.active(T0);const nl=LANGS_ON.includes(LANG_PREF.v)?LANG_PREF.v:I18.SOURCE;if(nl!==LANG){LANG=nl;paintStatic()}else paintLang();
 const lz=(t,x)=>I18.localize(t,x,LANG);
 const days=[...r.days].sort(byPos).map(x=>lz('days',x)).map((d,i)=>({id:d.id,idx:i+1,row:d._r,date:d.date,title:d.title,area:d.area,note:d.note,breakfast:d.breakfast,mapNote:d.map_note,items:[]}));
 const byId=new Map(days.map(d=>[d.id,d]));
 [...r.items].sort(byPos).map(x=>lz('items',x)).forEach(row=>{const d=byId.get(row.day_id);if(!d)return;
  const ll=row.lat!=null&&row.lng!=null?[+row.lat,+row.lng]:null;
  const x={id:row.id,row:row._r,day:d,time:row.time,title:row.title,type:row.type,note:row.note,reserve:row.reserve,bookUrl:row.book_url,food:row.food||[],booking:row.booking||[],extra:row.extra||[],rain:row.rain||[],photos:row.photos||[],files:row.files||[],latlng:ll,map:row.map_url||(ll?mapsQ(ll):'')};
  Object.assign(x,splitTime(x.time));x.ttl=x.ttl0=plain(x.title);x.nt=x.nt0=plain(x.note);
  x.pt=ll?{name:row.point_name||x.ttl,time:plain(row.time),latlng:ll,key:row.coord_key,mode:row.travel_mode||'car'}:null;
  x.dir=ll?'https://www.google.com/maps/dir/?api=1&destination='+ll.join(',')+'&travelmode='+(row.travel_mode==='walk'?'walking':'driving'):'';
  x.expandable=true;d.items.push(x)});
 days.forEach(d=>{d.all=d.items;planSetup(d);planDay(d)});
 const trip=lz('trip',{...DEFAULT_TRIP,...(T0||{})});
 const stamps=[...r.days,...r.items,...r.checks,...r.notes,...(r.trip||[])].map(x=>x.updated_at).filter(Boolean).sort();
 data={days,extras:[...r.notes].sort(byPos).map(x=>lz('notes',x)),checks:ckIndex([...r.checks].sort(byPos).map(x=>lz('checks',x))),expenses:[...(r.expenses||[])].sort(byPos).map(x=>lz('expenses',x)),trip,updated:stamps[stamps.length-1]||null};applyTheme(trip.theme)}

/* ---------- 主題：配色、字體（字族與字級）、地圖風格（themes.js；存在 trip.theme） ---------- */
const cv=n=>getComputedStyle(document.documentElement).getPropertyValue(n).trim();
let themeKey='',curTheme=null;
function applyTheme(th,redraw){const T=window.TRIP_THEMES;if(!T)return;const t=T.resolve(th),k=JSON.stringify(t);if(k===themeKey)return;themeKey=k;curTheme=t;
 const sizes=t.fonts.sizes||{},sizeCss=Object.entries(T.SIZE_VAR).filter(([key])=>sizes[key]!=null).map(([key,v])=>v+':'+sizes[key]+'px').join(';');
 // 深色模式跟著系統：兩套顏色寫在同一份 CSS，下次打開也由 index.html 開頭先套用，不會先閃一下淺色
 const dk=T.dark(t.colors),own=T.isDark(t.colors),vars=c=>Object.entries(T.CSS_VAR).map(([k,v])=>v+':'+c[k]).join(';');
 const css='html:root{color-scheme:'+(own?'dark':'light')+';--hero-a:'+t.colors.primary+';--hero-b:'+t.colors.primary_dark+';--hero-c:'+t.colors.accent+';'+vars(t.colors)+';--serif:'+T.stack(t.fonts.display,t.fonts.display_kind)+';--sans:'+T.stack(t.fonts.body,t.fonts.body_kind)+(sizeCss?';'+sizeCss:'')+';--map-filter:'+T.mapFilter(t.map)+'}'+(own?'':'@media (prefers-color-scheme:dark){html:root{color-scheme:dark;'+vars(dk)+';--shade:#000;--fill:'+dk.fill+';--on:'+dk.on+';--map-filter:'+T.darkMapFilter(t.map)+'}}');
 let st=document.getElementById('themeVars');if(!st){st=document.createElement('style');st.id='themeVars';document.head.appendChild(st)}st.textContent=css;
 const u=T.fontsUrl(t);let ln=document.getElementById('themeFonts');
 if(u){if(!ln){ln=document.createElement('link');ln.id='themeFonts';ln.rel='stylesheet';document.head.appendChild(ln)}if(ln.getAttribute('href')!==u)ln.setAttribute('href',u)}else if(ln)ln.remove();
 document.documentElement.dataset.map=t.map_style;const m=$('#tcL'),md=$('#tcD');if(m)m.content=t.colors.map;if(md)md.content=dk.map;
 if(!redraw)lsSet('trip-theme',JSON.stringify({css,u,map:t.map_style,tc:t.colors.map,td:dk.map}));
 setMapLayers();
 if(redraw&&map&&S._init)drawMap()}

// 系統切換深淺色：版面由 CSS 直接換，地圖上的路線顏色要重畫
matchMedia('(prefers-color-scheme:dark)').addEventListener('change',()=>{if(map&&S._init)drawMap()});

// 行程資料一律經過伺服器讀：網站打開「看網站也要密碼」時，沒輸入過密碼的裝置拿不到內容
async function fetchRemote(){const t0=Date.now();
 const r=await fetch(API+'/api/auth?op=data',{headers:authH(),cache:'no-store',credentials:'same-origin'});
 if(r.status===401){LK.why=((await r.json().catch(()=>({})))||{}).ended||'';const e=new Error($t('需要網站密碼'));e.locked=true;throw e}
 if(!r.ok)throw new Error('HTTP '+r.status);
 const j=await r.json();TABLES.forEach(t=>{if(!Array.isArray(j[t]))j[t]=[]});return ckOverlay(j,t0)}
// 存不下時（空間滿了）先拿掉可以重算的路線再存；還是不行就清掉，不要留著舊版，下次打開才不會先看到舊封面
let cacheOK=true;
function cacheRaw(){cacheOK=true;try{localStorage.setItem(CACHE_KEY,JSON.stringify(raw))}catch(e){try{localStorage.removeItem(CACHE_KEY);localStorage.setItem(CACHE_KEY,JSON.stringify({...raw,days:raw.days.map(d=>({...d,route_geometry:null,route_sig:''}))}))}catch(e2){cacheOK=false}}}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
// 先把封面照片載好再畫，畫面不會空一下（最多等 ms 毫秒）
const coverOf=r=>((r&&r.trip&&r.trip[0])||{}).cover_image||'';
function preCover(u,ms){if(!u)return;const i=new Image();i.src=u;return Promise.race([(i.decode?i.decode():Promise.resolve()).catch(()=>{}),wait(ms)])}
let refT=null,refBusy=false,refForce=false;
// quiet：定期檢查與即時同步時用，內容沒變就不重畫（避免打斷正在看的畫面）
function refresh(delay=250,quiet=false){if(!quiet)refForce=true;clearTimeout(refT);refT=setTimeout(async()=>{if(refBusy){refresh(400,true);return}refBusy=true;const quiet=!refForce;refForce=false;try{const nr=await fetchRemote();const same=quiet&&JSON.stringify(nr)===JSON.stringify(raw);if(!S.day&&coverOf(nr)!==coverOf(raw))await preCover(coverOf(nr),3000);raw=nr;synced=new Date();online=true;if(VM.dead&&Date.now()-VM.dead>18e4){VM.dead=0;vmCheck()}if(same)updateStatus();else{cacheRaw();rebuild();offTick()}}catch(e){if(e.locked){lockout();return}if(!navigator.onLine)online=false;updateStatus()}finally{refBusy=false}},delay)}
// 有天的地點變了、路線還沒重算 → 請伺服器重算（結果會透過即時同步回來）
let routeT=null,routeAt=0;
// 步行路線伺服器上次沒回應的那幾段（retry），時間到了再請伺服器試一次
const reTry=g=>!!g&&g.type==='FeatureCollection'&&[...g.features,...(g.alt||[])].some(f=>f.properties&&f.properties.retry<=Date.now());
function needRoutes(){if(!sb||!online||!raw)return;const oldFmt=g=>!!g&&!(g.type==='FeatureCollection'&&g.features.length&&g.features.every(f=>f.properties&&Number.isInteger(f.properties.leg)));const bad=data.days.some(d=>(d.row.route_sig||'')!==pinSig(d)||oldFmt(d.row.route_geometry)||reTry(d.row.route_geometry)||legMissing(d));if(!bad)return;clearTimeout(routeT);routeT=setTimeout(()=>{if(Date.now()-routeAt<15000)return;routeAt=Date.now();fetch(API+'/api/route',{method:'POST'}).catch(()=>{})},1200)}
function rebuild(){build(raw);if(S.day>data.days.length)S.day=data.days.length||0;const d=day();if(d&&S.sel&&!d.items.some(x=>x.id===S.sel))S.sel=null;renderChrome();renderPanel();drawMap();updateStatus();needRoutes()}

/* ---------- 狀態 ---------- */
const S={ptab:['notes','budget'].includes(lsGet('bali-ptab'))?lsGet('bali-ptab'):'prep',aiTab:'code',day:1,sel:null,open:new Set(),all:false,panel:true,snap:null,search:false,edit:lsGet('bali-edit')==='1',picking:null};
let map,overlay,markers={},drag=null;
const mqDesk=matchMedia('(min-width:1100px)'),mqPhone=matchMedia('(max-width:699px)');
const L_=()=>mqDesk.matches?'desk':mqPhone.matches?'phone':'tab';
let layout=L_();
const day=()=>S.day?data.days[S.day-1]:null;
const pd=v=>{if(!v)return null;const[y,m,d]=String(v).split('-').map(Number);return y?new Date(y,m-1,d):null};
const fmtD=d=>`${d.getFullYear()}.${pad(d.getMonth()+1)}.${pad(d.getDate())}`;
// 出發前／旅程中／結束後；旅程中預設打開當天
function tripPhase(){const t=data.trip||{},s=pd(t.start_date),e=pd(t.end_date)||s;if(!s)return null;const now=new Date();now.setHours(0,0,0,0);const diff=Math.round((s-now)/864e5);if(diff>0)return{k:'before',n:diff};if(now<=e)return{k:'during',n:1-diff};return{k:'after'}}
function landingDay(){const p=tripPhase();return p&&p.k==='during'&&p.n>=1&&p.n<=N()?p.n:0}
const allItems=()=>data.days.flatMap(d=>d.all);
const findItem=id=>allItems().find(x=>x.id===id);
function safeBottom(){const el=document.getElementById('sab')||document.body.appendChild(Object.assign(document.createElement('div'),{id:'sab'}));el.style.cssText='position:fixed;visibility:hidden;pointer-events:none;padding-bottom:calc(var(--sab) + var(--tb,0px))';return parseFloat(getComputedStyle(el).paddingBottom)||0}
function safeTop(){const el=document.getElementById('satp')||document.body.appendChild(Object.assign(document.createElement('div'),{id:'satp'}));el.style.cssText='position:fixed;visibility:hidden;pointer-events:none;padding-top:var(--sat)';return parseFloat(getComputedStyle(el).paddingTop)||0}
// 手機版的每日行程：面板像 Google 地圖一樣可以拉到狀態列下方，只留一小條地圖；上方控件會跟著淡出（見 topFade）
// 行前資料的類別（待辦、須知、旅費）用同一片面板打開：手機從底部，其他寬度從右側滑出。工具與紀錄也一樣
const sideL=()=>layout!=='phone';
const sheetToTop=()=>layout==='phone'&&!!S.day;
function sheetLimit(){const stage=document.querySelector('.stage')||document.documentElement,stageBottom=stage.getBoundingClientRect().bottom;if(sheetToTop())return Math.max(200,Math.round(stageBottom-Math.max(20,safeTop()+10)));const bar=document.querySelector('.mtop'),br=bar&&bar.getBoundingClientRect(),fallback=layout==='tab'?96:78,topEdge=(br&&br.height>0)?Math.max(fallback,br.bottom+12):fallback;return Math.max(200,Math.round(stageBottom-topEdge))}
// 面板頂端接近上方控件時，控件的不透明度：面板頂端在控件下緣 40px 以下為 1，碰到控件下緣就是 0（控件疊在面板上，不能留殘影）
function topFade(h){if(!sheetToTop())return 1;const m=document.querySelector('.mtop'),stage=document.querySelector('.stage');if(!m||!stage)return 1;const r=m.getBoundingClientRect();if(!r.height)return 1;const top=stage.getBoundingClientRect().bottom-h;return Math.max(0,Math.min(1,(top-r.bottom)/40))}
// Phone peek fits the current/top card instead of assigning a fixed list preview height.
function phonePeekHeight(panel,card,bottom){
 if(!panel||!card)return 204+bottom;
 const h=card.getBoundingClientRect().bottom-panel.getBoundingClientRect().top;
 return h>0?Math.ceil(h)+8+bottom:204+bottom;
}
const snapH=k=>{const h=window.visualViewport?window.visualViewport.height:innerHeight,full=sheetLimit(),half=Math.min(Math.round(h*(layout==='phone'?.57:.525)),full);
 if(k==='full'||k==='half')return k==='full'?full:half;
 const bottom=safeBottom(),p=$('#panel'),card=p&&p.querySelector('.sc-wrap .sc-carousel');
 return Math.min(sheetToTop()?phonePeekHeight(p,card,bottom):(layout==='phone'?236:212)+bottom,half,full)
};
const clampSheet=h=>Math.max(snapH('peek')-48,Math.min(snapH('full'),h));
function settleSheet(h,from,dy){const order=['peek','half','full'];let to=order.reduce((a,k)=>Math.abs(snapH(k)-h)<Math.abs(snapH(a)-h)?k:a,'peek');const i=Math.max(0,order.indexOf(from));if(to===from&&dy>40)to=order[Math.min(2,i+1)];if(to===from&&dy<-40)to=order[Math.max(0,i-1)];goSnap(to)}
const defSnap=()=>S.day===0?'full':layout==='phone'?'peek':'half';
const canEdit=()=>!!sb&&online;

/* ---------- 巢狀清單：「- 」行前面多空兩格就是上一行的子項；有子項的那行可以收合（預設收合，同一次瀏覽內記住展開了哪些） ---------- */
const LI_LEAD=/^[ \t\u3000]*/,HAS_LI=v=>/(^|\n)[ \t\u3000]*[-•・*+][ \t]+\S/.test(String(v||'')),indW=s=>[...s].reduce((n,c)=>n+(c==='\t'||c==='\u3000'?2:1),0);
// 每行 {ind:縮排寬度, html} → 樹：比上一行縮得多就是它的子項
function nestTree(items){const root=[],st=[];for(const it of items){const node={html:it.html,kids:[]};while(st.length&&st[st.length-1].ind>=it.ind)st.pop();(st.length?st[st.length-1].node.kids:root).push(node);st.push({ind:it.ind,node})}return root}
const NEST_KEY='trip-nest-open';let NEST_ST={};try{NEST_ST=JSON.parse(sessionStorage.getItem(NEST_KEY)||'{}')||{}}catch(e){}
const NCARET='<svg class="ncaret" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false"><path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// span：行前待辦的整張卡是 label，裡面只能放行內元素，所以用 span 加 role 排成清單；bare：只要 <li>（外層 <ul> 由呼叫端給）
function nestHtml(nodes,key,{span=false,cls='',bare=false,hidden=false}={}){
 const [o,c,li,lc]=span?[`<span class="${cls}" role="list"${hidden?' hidden':''}>`,'</span>','<span role="listitem"','</span>']:[`<ul class="${cls}"${hidden?' hidden':''}>`,'</ul>','<li','</li>'];
 const items=nodes.map((n,i)=>{const k=key+'.'+i;if(!n.kids.length)return `${li}>${n.html}${lc}`;const open=!!NEST_ST[k];
  return `${li} class="nk${open?' open':''}" data-nk="${esc(k)}"><span class="nrow" data-ntog><button type="button" class="ntog" aria-expanded="${open}" aria-label="${esc(plain(n.html))}">${NCARET}</button><span class="ntx">${n.html}</span><span class="ncnt" aria-hidden="true">${n.kids.length}</span></span>${nestHtml(n.kids,k,{span,cls:(cls.replace(/\bnsub\b/g,'').trim()+' nsub').trim(),hidden:!open})}${lc}`}).join('');
 return bare?items:o+items+c}
document.addEventListener('click',e=>{const r=e.target.closest&&e.target.closest('[data-ntog]');if(!r||e.target.closest('a'))return;
 e.preventDefault(); // 在行前待辦裡：只收合，不要勾選待辦
 const li=r.parentElement,open=!li.classList.contains('open');li.classList.toggle('open',open);r.querySelector('.ntog').setAttribute('aria-expanded',open);
 const sub=li.querySelector(':scope>.nsub');if(sub)sub.hidden=!open;NEST_ST[li.dataset.nk]=open;try{sessionStorage.setItem(NEST_KEY,JSON.stringify(NEST_ST))}catch(err){}});
/* ---------- markup ---------- */
// 雨備標籤：實心的「雨備」加上取代哪一站。清單卡片、地圖卡片、編輯模式都用這一個；只有雨天說明、沒換地點的站用淡色的「雨天安排」
const UMB='<svg class="umb" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v1"/><path d="M4 12a8 8 0 0 1 16 0z"/><path d="M12 12v6a2 2 0 0 1-4 0"/></svg>';
const BKL=()=>`<b class="bkl">${UMB}${$t('雨備')}</b>`;
const bkTag=(x,cls='')=>x.alt?`<span class="rbk ${cls}">${BKL()}<span class="bko">${x.day.rain?x.orig?$t('取代 {0}',esc(x.orig.ttl0)):$t('雨天才去'):x.orig?$t('平常不顯示，下雨時取代 {0}',esc(x.orig.ttl0)):$t('平常不顯示，下雨才去')}</span></span>`:'';
const wetTag=x=>x.wet&&!x.alt?`<span class="tag wet">${UMB}${$t('雨天安排')}</span>`:'';
function tagsHtml(x){const t=[];if(wetTag(x))t.push(wetTag(x));if(x.reserve)t.push(`<span class="tag ${/^需|^建議|^提前|^先/.test(x.row.reserve)?'warn':''}">${esc(x.reserve)}</span>`);if(x.food.length)t.push(`<span class="tag">${$t('餐點')}</span>`);return t.length?`<span class="tags">${t.join('')}</span>`:''}
// 卡片內文：每行一段；「- 」開頭的行排成條列、「**小標**」或只有「集合：」的行當小標、行首「集合：」的短標籤加粗、**粗體**
const bold=h=>String(h).replace(/\*\*([^*]+?)\*\*/g,'<strong>$1</strong>');
const LEAD=(h,n)=>h.replace(isSrc()?new RegExp('^([^：<>（(]{1,'+n+'})：'):/^([^：:<>（(]{1,28})(?:：|:(?=\s))/,(m,a)=>'<b>'+a+m.slice(a.length)+'</b>');
function fmtLines(ps,key='fl'){let out='',ul=[],blk=0;const flush=()=>{if(ul.length)out+=nestHtml(nestTree(ul),key+':'+(blk++));ul=[]};
 // 一個欄位裡寫了好幾行「- 」（例如說明）就拆成一行一行，才排得出巢狀清單
 const lines=[];for(const p of ps){const v=String(p);if(/\n/.test(v)&&/(^|\n)[ \t\u3000]*[-•・*+][ \t]+\S/.test(v))lines.push(...v.split(/\r?\n/).filter(l=>l.trim()));else lines.push(v)}
 for(const p of lines){const t=p.trim();let m;
  if((m=t.match(/^(?:[-•・*+]|\d+[.、])\s+(.*)$/s))){ul.push({ind:indW(p.match(LI_LEAD)[0]),html:contextualLinkLines(LEAD(bold(m[1]),8))});continue}
  flush();
  if((m=t.match(/^\*\*([^*]+)\*\*[：:]?\s*([（(][^）)]*[）)])?$/))||(m=t.match(isSrc()?/^([^：<>]{1,10})[：:]$/:/^([^：<>]{1,40})[：:]$/)))out+=`<h4>${m[1]}${m[2]?` <small>${m[2]}</small>`:''}</h4>`;
  else out+=`<p>${contextualLinkLines(LEAD(bold(t),6))}</p>`}
 flush();return out}
const block=(title,ps,k='',key)=>ps.length?`<section class="info ${k}"><h3>${title}</h3>${fmtLines(ps,key)}</section>`:'';
const ext=(u,t)=>`<a class="chip" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${t} ↗</a>`;
// 憑證與文件（PDF／截圖）：可點開；看過一次之後離線也打得開
const FDOC='<svg class="fic" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/></svg>';
// 附件放在私人空間：一律從網站的 /file/ 打開（伺服器先確認看得到網站）
const fileHref=u=>{const m=String(u||'').match(/\/storage\/v1\/object\/public\/files\/(.+)$/);return m?'/file/'+m[1]:String(u||'')};
// 備註、說明區塊等文字裡寫死的舊附件網址（公開空間已關閉，直接開會 Bucket not found）：畫面上的連結一律改走 /file/
const FILE_RE=/\/storage\/v1\/object\/public\/files\//;
// 這個網站的附件連結 → /file/…；其他連結回傳空字串。須知裡的連結寫的是正式網址，從別的網域（預覽版、別名）打開時也用目前這個網址讀
const FILE_AT=/^\/file\/\d{6}\/[0-9a-f]{24}\/[^/]+$/;
const filePath=a=>{try{const u=new URL(a.getAttribute('href'),location.href);return /^https?:$/.test(u.protocol)&&(u.origin===location.origin?u.pathname.startsWith('/file/'):FILE_AT.test(u.pathname))?u.pathname:''}catch(e){return ''}};
const fixFileLinks=root=>{if(!root||!root.querySelectorAll)return;const as=root.matches&&root.matches('a[href]')?[root]:[];as.push(...root.querySelectorAll('a[href]'));for(const a of as){const h=a.getAttribute('href')||'';if(FILE_RE.test(h)){a.setAttribute('href',fileHref(h));a.removeAttribute('rel');a.setAttribute('rel','noopener')}if(filePath(a))a.dataset.file=''}};
new MutationObserver(ms=>{for(const m of ms)for(const n of m.addedNodes)if(n.nodeType===1)fixFileLinks(n)}).observe(document.documentElement,{childList:true,subtree:true});
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[href]');if(a)fixFileLinks(a)},true);
const fileChips=(fs,label)=>fs&&fs.length?`<div class="files">${label?`<span class="pgk">${label}</span>`:''}<span class="chips">${fs.filter(f=>/^(https:\/\/|\/file\/)/.test(fileHref(f.url))).map(f=>`<a class="chip fchip" href="${esc(fileHref(f.url))}" target="_blank" rel="noopener" title="${esc(f.note||f.title||'')}">${FDOC}<span>${esc(f.title||$t('憑證'))}</span><small>${f.type==='application/pdf'?'PDF':$t('圖片')}</small></a>`).join('')}</span></div>`:'';
// 憑證收合時也看得到、點了直接打開（不必先展開卡片）
const cardFiles=x=>(x.files||[]).length?`<div class="cfiles">${fileChips(x.files)}</div>`:'';
function bodyHtml(x){const ph=x.photos;if(x.wet==='leg')return `<div class="body"><div class="chips">${ext(x.go,$t('導航'))}</div></div>`;
 const wetLines=x.wet==='swap'?(x.orig?x.orig.rain:[]):x.wet==='text'?x.rain:[],wetB=block($t('雨天安排'),wetLines,'rain',x.id+':rain');return `<div class="body">${ph.length?`<div class="ph ${ph.length>1?'multi':''}">${ph.map((p,i)=>`<button class="phb" data-photo="${x.id}|${i}" aria-label="${$t('放大照片：{0}',esc(p.title))}"><img src="${esc(p.image)}" alt="${esc(p.title)}" loading="lazy" decoding="async"></button>`).join('')}</div>`:''}<div class="chips">${x.pt?`<button class="chip pri only-touch" data-showmap="${x.id}">${$t('在地圖上看')}</button>`:''}${x.map?ext(x.map,$t('Google 地圖')):''}${x.dir?ext(x.dir,$t('導航')):''}${x.bookUrl?ext(x.bookUrl,$t('預訂方式')):''}</div>${wetB}${block($t('吃什麼／必點'),x.food,'',x.id+':food')}${block($t('預訂方式')+(x.reserve?' · '+esc(x.reserve):''),x.booking,'',x.id+':booking')}${block($t('當天注意事項'),x.extra,'',x.id+':extra')}${!x.food.length&&!x.booking.length&&!x.extra.length&&!wetB&&x.note?(HAS_LI(x.note)?`<div class="info nnote">${fmtLines([x.note],x.id+':note')}</div>`:`<p class="simple">${contextualLinkLines(x.note)}</p>`):''}</div>`}
// 雨備跟著它取代的那一站走，不用自己排順序
const movable=d=>d.items.filter(x=>!x.alt);
function editBar(x,d){const its=movable(d),i=its.indexOf(x);return `<div class="ebar"><button type="button" class="ebtn" data-edit="${x.id}">${$t('✎ 編輯')}</button><button type="button" class="ebtn ic" data-move="${x.id}|-1" aria-label="${$t('上移「{0}」',esc(x.ttl))}" ${i<=0?'disabled':''}>↑</button><button type="button" class="ebtn ic" data-move="${x.id}|1" aria-label="${$t('下移「{0}」',esc(x.ttl))}" ${i<0||i===its.length-1?'disabled':''}>↓</button><button type="button" class="ebtn del" data-del="${x.id}">${$t('刪除')}</button></div>`}
// 「入境與須知」展開了哪些區塊：切分頁、重新整理畫面、資料更新後都保持原樣（同一次瀏覽內記住）
const NOTE_KEY='trip-note-open';let NOTE_ST={};try{NOTE_ST=JSON.parse(sessionStorage.getItem(NOTE_KEY)||'{}')||{}}catch(e){}
const noteOpen=(id,def)=>Object.prototype.hasOwnProperty.call(NOTE_ST,id)?!!NOTE_ST[id]:def;
document.addEventListener('toggle',e=>{const d=e.target;if(!d||!d.matches||!d.matches('details.det[data-note]'))return;NOTE_ST[d.dataset.note]=d.open;try{sessionStorage.setItem(NOTE_KEY,JSON.stringify(NOTE_ST))}catch(err){}},true);
function rowHtml(x,_,arr,extra=''){const d=x.day,sel=S.sel===x.id,exp=x.expandable&&(S.all||S.open.has(x.id)),stop=!!x.n;
 // 平板兩欄：連續的景點兩兩並排；一列裡只剩一張（單獨一站，或奇數串的最後一張）就佔滿整列
 let solo=false;if(stop&&arr){const i=_;let a=i,b=i;while(a>0&&arr[a-1].n)a--;while(b<arr.length-1&&arr[b+1].n)b++;solo=(i-a)%2===0&&i===b}
 const tcol=`<div class="tcol">${x.approx?`<i>${$t('約')}</i>`:''}${x.start?`<b>${x.start}</b>${x.end&&stop?`<small>${esc(x.end)}</small>`:''}`:`<small class="tt">${esc(x.ttext)}</small>`}</div>`;
 const kl=stop?`<span class="kl"><b class="idot">${x.n}</b><span class="kr">${esc(x.range)} · </span>${esc(x.type)}</span>`:`<span class="kl"><span>${esc(x.range)}</span><span class="kk"> · ${esc(x.type)}</span></span><span class="tdash"></span>`;
 const ttl=stop?`<span class="ttl">${esc(x.ttl)}</span>`:`<span class="ttl"><span class="tk">${esc(x.type)} · </span>${esc(x.ttl)}</span>`;
 return `<div class="row ${stop?'stop':'tr'}${solo?' solo':''}${sel?' sel':''}" id="r-${esc(x.id)}">${tcol}<div class="rail"><i></i>${stop?`<b class="dot">${x.n}</b>`:''}</div><article class="card${x.alt?' isbk':''}">${bkTag(x,'strip')}<button class="head" data-pick="${esc(x.id)}" aria-expanded="${exp}"><span class="hmain">${kl}${ttl}<span class="nt">${esc(x.nt)}</span>${stop?tagsHtml(x):wetTag(x)?`<span class="tags">${wetTag(x)}</span>`:''}</span><span class="sign" aria-hidden="true">${exp?'−':'+'}</span></button>${cardFiles(x)}${exp?bodyHtml(x):''}${extra}${S.edit?editBar(x,d):''}</article></div>`}
// 平板（非編輯模式）：交通等沒有地點的項目收進前一站卡片底部，景點卡片才能兩兩並排、清單不會拉很長
function legHtml(t){const sel=S.sel===t.id,exp=t.expandable&&(S.all||S.open.has(t.id));
 return `<div class="tleg${sel?' sel':''}" id="r-${esc(t.id)}">${bkTag(t,'strip')}<button class="tlh" data-pick="${esc(t.id)}" aria-expanded="${exp}"><span class="tlk">${esc(t.start?t.range:t.ttext)}</span><span class="tlt"><b>${esc(t.type)}</b> · ${esc(t.ttl)}</span>${t.nt?`<span class="tln">${t.wet?UMB:''}${esc(t.nt)}</span>`:''}${t.expandable?`<span class="sign" aria-hidden="true">${exp?'−':'+'}</span>`:''}</button>${cardFiles(t)}${exp?bodyHtml(t):''}</div>`}
function tabRows(items){const lead=[],groups=[];items.forEach(x=>{if(x.n)groups.push({x,after:[]});else if(groups.length)groups[groups.length-1].after.push(x);else lead.push(x)});
 const stops=groups.map(g=>g.x);return lead.map((x,i,a)=>rowHtml(x,i,a)).join('')+groups.map((g,i)=>rowHtml(g.x,i,stops,g.after.map(legHtml).join(''))).join('')}
function curIdx(d){const i=d.pins.findIndex(x=>x.id===S.sel);return i<0?0:i}
function curNone(d){return `<span class="cnt">${$t('全天 {0} 站 · 點一站看路段',d.pins.length)}</span>`}
function curFloat(d){if(!d||!d.pins.length)return'';if(!S.sel){const dp=dayPhotos()[data.days.indexOf(d)];return `<div class="cur-top"><span class="thumb" aria-hidden="true">${dp?`<img src="${esc(dp.image)}" alt="">`:ICON.pin}</span><span class="cur-txt"><span class="eb">${$t('DAY {0} · 全天路線',pad(d.idx))}${d.rain?' · '+$t('雨天安排'):''}</span><span class="ct">${esc(d.title)}</span><span class="cn">${esc(d.area)}</span></span></div><div class="cur-nav"><button class="mbtn" data-step="-1" aria-label="${$t('最後一站')}">${ICON.l}</button>${curNone(d)}<button class="mbtn" data-step="1" aria-label="${$t('第一站')}">${ICON.r}</button></div>`}const i=curIdx(d),x=d.pins[i],p=x.photos[0];return `<div class="cur-top">${p?`<button class="thumb" data-photo="${x.id}|0" aria-label="${$t('放大照片：{0}',esc(p.title))}"><img src="${esc(p.image)}" alt=""></button>`:`<span class="thumb" aria-hidden="true">${ICON.pin}</span>`}<span class="cur-txt">${bkTag(x)}<span class="eb">${x.n} · ${esc(x.range)} · ${esc(x.type)}${wetTag(x)?' · '+$t('雨天安排'):''}</span><span class="ct">${esc(x.ttl)}</span><span class="cn">${esc(x.nt)}</span></span></div><div class="cur-nav"><button class="mbtn" data-step="-1" aria-label="${$t('上一站')}">${ICON.l}</button><span class="cnt">${$t('第 {0} / {1} 站',i+1,d.pins.length)}</span><button class="mbtn" data-step="1" aria-label="${$t('下一站')}">${ICON.r}</button><a class="go" href="${x.dir}" target="_blank" rel="noopener noreferrer">${$t('導航 ↗')}</a></div>`}
// The overview is a preview, not an extra stop in the pagination.
function briefProgress(count,index){
 if(count<2)return '';
 const label=index<0?`${$t('全天 {0} 站',count)}`:`${$t('第 {0}／{1} 站',index+1,count)}`;
 const marks=count<=8?Array.from({length:count},(_,j)=>`<i${j===index?' class="active"':''}></i>`).join(''):index<0?`${$t('{0} 站',count)}`:`${$t('{0}／{1}',index+1,count)}`;
 return `<span class="scprogress"><span class="sr">${label}</span><span class="${count<=8?'scdots':'sccount'}" aria-hidden="true">${marks}</span></span>`
}
function briefArrow(k,overview){
 const label=overview?(k<0?$t('最後一站'):$t('第一站')):(k<0?$t('上一站'):$t('下一站'));
 return `<button type="button" class="mbtn scstep ${k<0?'scprev':'scnext'}" data-step="${k}" aria-label="${label}">${k<0?ICON.l:ICON.r}</button>`
}
function curSheet(d){
 if(!d||!d.pins.length)return '';
 const n=d.pins.length,overview=!S.sel,i=overview?-1:curIdx(d),x=overview?null:d.pins[i];
 const card=overview
  ?`<div class="sc"><span class="sct"><span class="eb">${$t('全天路線')}${d.rain?' · '+$t('雨天安排'):''}</span><span class="ct">${esc(d.title)}</span></span></div>`
  :`<div class="sc sc-stop"><span class="sct">${bkTag(x)}<span class="eb">${esc(x.range||x.ttext||'')}${x.type?' · '+esc(x.type):''}${wetTag(x)?' · '+$t('雨天安排'):''}</span><span class="ct">${esc(x.ttl)}</span>${x.nt?`<span class="sc-detail">${esc(x.nt)}</span>`:''}</span>${x.dir?`<div class="sc-actions"><a class="chip pri sc-go" href="${esc(x.dir)}" target="_blank" rel="noopener noreferrer">${$t('導航 ↗')}</a></div>`:''}</div>`;
 return `<div class="sc-carousel${n===1?(overview?' single':' single is-stop'):''}">${n>1?briefArrow(-1,overview):''}<div class="sc-track">${card}</div>${n>1||overview?briefArrow(1,overview):''}${briefProgress(n,i)}</div>`
}
const grab=(title,meta)=>`<div class="grab" id="grab"><button class="handle" id="handle" aria-label="${S.snap==='full'?$t('收合行程清單'):$t('展開行程清單')}"><span></span></button><div class="sheethead"><h1>${esc(title)}</h1>${meta?`<span class="meta">${esc(meta)}</span>`:''}</div></div>`;
const fmtTime=s=>{if(!s)return'';const d=new Date(s);return `${d.getFullYear()}/${d.getMonth()+1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`};
const footTime=s=>{if(!s)return'—';const d=new Date(s);return `${d.getMonth()+1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`};
// 頁尾：每天的連結與更新時間。工具、分享、語言都在右上角的「⋯」選單
const ftDays=()=>`<nav class="ftg ftdays" aria-label="${$t('每日行程')}"><h3>${$t('每日行程')}</h3><ul>${data.days.map(d=>`<li><a href="#d${d.idx}"><span>DAY ${pad(d.idx)}</span>${esc(d.title)}</a></li>`).join('')}</ul></nav>`;
const foot=(d,cls='')=>`<footer class="ft ${d?'inday':''} ${cls}">${d?`<nav class="ftg" aria-label="${$t('更多')}"><ul><li><a href="#prep">${$t('行前預訂清單')}</a></li></ul></nav>`:layout==='phone'?'':`<div class="ftgs">${ftDays()}</div>`}<div class="ftb"><p><span>${$t('最後更新 {0}',footTime(data.updated))}</span><span class="sync" id="sync"></span></p></div></footer>`;
const N=()=>data.days.length;
const SHORT=()=>plain((data.trip||{}).title)||$t('旅行行程');
const LABEL=()=>[plain((data.trip||{}).travelers),SHORT()].filter(Boolean).join($t(' 的'));
// 一句話：AI 讀完 /ai 會把行程的 MCP 接到自己身上，再打開網站
const AI_PROMPT=()=>`${$t('閱讀 {0}/ai ，幫我連上「{1}」並打開網站',ORIGIN,LABEL())}`;
const DUP_PROMPT=()=>`${$t('閱讀 {0}/duplicate ，幫我複製一份自己的行程網站',ORIGIN)}`;
const MCP_URL=ORIGIN+'/mcp';
// AI 圖示：Lobe Icons（MIT），內嵌 SVG；Grok Bot、ChatGPT Dots 依官方圖示重畫
const AI_IC={"muse": "<svg class=\"aiic\" aria-hidden=\"true\" focusable=\"false\" viewBox=\"0 0 24 24\" xmlns=\"http://www.w3.org/2000/svg\"><path d=\"M5.91 3.869C6.777 3.869 7.396 4.546 7.396 5.607 7.396 6.669 7.225 7.626 6.941 9.659 6.738 11.084 6.389 13.258 6.243 14.162 6.523 13.628 7.178 12.378 7.294 12.144 8.666 9.375 10.096 6.901 10.508 6.246 11.054 5.372 11.535 5.021 12.278 5.021 12.664 5.022 13.124 5.217 13.352 5.477 13.66 5.829 13.725 6.398 13.714 7.019 13.698 7.97 13.574 9.486 13.405 11.177 13.33 11.929 13.185 13.466 13.087 14.496 13.965 12.925 15.591 10.035 16.246 9.025 16.817 8.146 17.392 7.579 18.164 7.579 18.83 7.579 19.651 8.05 19.603 9.302 19.531 11.149 19.264 15.174 19.143 16.979 19.96 15.79 21.033 14.029 21.436 13.367 21.842 12.698 22.26 12.157 22.894 12.139 23.544 12.12 23.979 12.562 23.999 13.244 24.019 13.927 23.612 14.694 23.072 15.565 22.486 16.511 21.831 17.523 21.033 18.468 20.236 19.413 19.502 20.131 18.384 20.131 17.382 20.131 16.677 19.465 16.628 18.246 16.602 17.607 16.723 16.234 16.814 15.16 16.92 13.917 17.048 12.717 17.137 11.923 16.256 13.535 14.402 16.912 13.568 18.23 12.752 19.52 12.355 19.974 11.493 19.975 10.631 19.975 10.253 19.354 10.241 18.42 10.227 17.407 10.988 11.324 11.246 9.297 10.828 10.191 9.801 12.385 9.157 13.69 8.534 14.953 7.489 17.135 6.73 18.393 6.184 19.298 5.57 19.975 4.66 19.975 3.75 19.975 3.236 19.363 3.236 18.379 3.236 17.395 3.521 15.756 3.827 13.723 3.98 12.739 4.155 11.667 4.352 10.53 4.496 9.708 4.746 8.26 4.9 7.371 4.2 8.461 2.941 10.423 2.558 11.014 2.131 11.671 1.749 12.15 1.115 12.15 0.416 12.15 0 11.605 0 10.971 0 10.337 0.322 9.848 0.846 8.988 1.518 7.883 2.726 6.377 3.388 5.586 4.168 4.654 4.947 3.869 5.91 3.869Z\" fill=\"url(#museG)\"></path><defs><linearGradient gradientUnits=\"userSpaceOnUse\" id=\"museG\" x1=\"31.979\" x2=\"5.981\" y1=\"26.171\" y2=\"-3.014\"><stop offset=\".255\" stop-color=\"#0082FB\"></stop><stop offset=\".697\" stop-color=\"#0064E0\"></stop><stop offset=\"1\" stop-color=\"#0040DC\"></stop></linearGradient></defs></svg>", "claude": "<svg class=\"aiic\" aria-hidden=\"true\" focusable=\"false\" viewBox=\"0 0 24 24\" xmlns=\"http://www.w3.org/2000/svg\"><path d=\"M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z\" fill=\"#D97757\" fill-rule=\"nonzero\"></path></svg>", "openai": "<svg class=\"aiic\" aria-hidden=\"true\" focusable=\"false\" fill=\"currentColor\" fill-rule=\"evenodd\" viewBox=\"0 0 24 24\" xmlns=\"http://www.w3.org/2000/svg\"><path d=\"M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z\"></path></svg>", "dots": "<svg class=\"aiic\" aria-hidden=\"true\" focusable=\"false\" viewBox=\"0 0 24 24\" xmlns=\"http://www.w3.org/2000/svg\"><defs><mask id=\"dotsEyes\"><rect width=\"24\" height=\"24\" fill=\"#fff\"/><path d=\"M6.3 12.4q2-2.4 4 0M13.2 11q2-2.4 4 0\" fill=\"none\" stroke=\"#000\" stroke-width=\"1.5\" stroke-linecap=\"round\"/></mask></defs><g fill=\"currentColor\" mask=\"url(#dotsEyes)\"><circle cx=\"12\" cy=\"12\" r=\"9.1\"/><circle cx=\"12.9\" cy=\"5.56\" r=\"3.9\"/><circle cx=\"17.6\" cy=\"8.69\" r=\"3.9\"/><circle cx=\"18.07\" cy=\"14.31\" r=\"3.9\"/><circle cx=\"13.98\" cy=\"18.19\" r=\"3.9\"/><circle cx=\"8.39\" cy=\"17.41\" r=\"3.9\"/><circle cx=\"5.52\" cy=\"12.55\" r=\"3.9\"/><circle cx=\"7.53\" cy=\"7.28\" r=\"3.9\"/></g></svg>", "grok": "<svg class=\"aiic\" aria-hidden=\"true\" focusable=\"false\" viewBox=\"0 0 24 24\" xmlns=\"http://www.w3.org/2000/svg\"><defs><mask id=\"gbEyes\"><rect width=\"24\" height=\"24\" fill=\"#fff\"/><rect x=\"13.61\" y=\"5.32\" width=\"1.86\" height=\"4.23\" rx=\".93\" transform=\"rotate(-25 14.54 7.43)\" fill=\"#000\"/><rect x=\"18\" y=\"4.47\" width=\"1.7\" height=\"4.06\" rx=\".85\" transform=\"rotate(-25 18.85 6.5)\" fill=\"#000\"/></mask></defs><circle cx=\"12\" cy=\"12\" r=\"11\" fill=\"currentColor\" mask=\"url(#gbEyes)\"/></svg>", "codex": "<svg class=\"aiic\" aria-hidden=\"true\" focusable=\"false\" fill=\"currentColor\" fill-rule=\"evenodd\" viewBox=\"0 0 24 24\" xmlns=\"http://www.w3.org/2000/svg\"><path clip-rule=\"evenodd\" d=\"M8.086.457a6.105 6.105 0 013.046-.415c1.333.153 2.521.72 3.564 1.7a.117.117 0 00.107.029c1.408-.346 2.762-.224 4.061.366l.063.03.154.076c1.357.703 2.33 1.77 2.918 3.198.278.679.418 1.388.421 2.126a5.655 5.655 0 01-.18 1.631.167.167 0 00.04.155 5.982 5.982 0 011.578 2.891c.385 1.901-.01 3.615-1.183 5.14l-.182.22a6.063 6.063 0 01-2.934 1.851.162.162 0 00-.108.102c-.255.736-.511 1.364-.987 1.992-1.199 1.582-2.962 2.462-4.948 2.451-1.583-.008-2.986-.587-4.21-1.736a.145.145 0 00-.14-.032c-.518.167-1.04.191-1.604.185a5.924 5.924 0 01-2.595-.622 6.058 6.058 0 01-2.146-1.781c-.203-.269-.404-.522-.551-.821a7.74 7.74 0 01-.495-1.283 6.11 6.11 0 01-.017-3.064.166.166 0 00.008-.074.115.115 0 00-.037-.064 5.958 5.958 0 01-1.38-2.202 5.196 5.196 0 01-.333-1.589 6.915 6.915 0 01.188-2.132c.45-1.484 1.309-2.648 2.577-3.493.282-.188.55-.334.802-.438.286-.12.573-.22.861-.304a.129.129 0 00.087-.087A6.016 6.016 0 015.635 2.31C6.315 1.464 7.132.846 8.086.457zm-.804 7.85a.848.848 0 00-1.473.842l1.694 2.965-1.688 2.848a.849.849 0 001.46.864l1.94-3.272a.849.849 0 00.007-.854l-1.94-3.393zm5.446 6.24a.849.849 0 000 1.695h4.848a.849.849 0 000-1.696h-4.848z\"></path></svg>"};
const aiIc=(...k)=>`<span class="aiics">${k.map(x=>AI_IC[x]).join('')}</span>`;
const aiBox=()=>`<section class="aibox"><h2>${$t('用 AI 編輯行程')}</h2><p>${$t('接上之後，直接用聊天告訴 AI 想改什麼，或問它「我能改什麼」。改完網站立刻更新，所有修改都能在修改紀錄還原。')}</p>
<div class="aitabs" role="tablist"><button type="button" role="tab" class="aitab" aria-selected="${S.aiTab==='code'}" data-aitab="code">${aiIc('grok','claude','muse','dots')}<span class="lg">${$t('Grok Bot・Claude Duet・Muse・Dots 等')}</span><span class="sh">${$t('其他 Agent')}</span></button><button type="button" role="tab" class="aitab" aria-selected="${S.aiTab==='claude'}" data-aitab="claude">${aiIc('claude')}<span class="lg">${$t('Claude 聊天')}</span><span class="sh">Claude</span></button><button type="button" role="tab" class="aitab" aria-selected="${S.aiTab==='chatgpt'}" data-aitab="chatgpt">${aiIc('openai')}<span>ChatGPT</span></button></div>
${S.aiTab==='claude'?`<ol class="aisteps"><li><a href="https://claude.ai/customize/connectors?modal=add-custom-connector&amp;connectorName=${encodeURIComponent(SHORT())}&amp;connectorUrl=${encodeURIComponent(MCP_URL)}" target="_blank" rel="noopener">${$t('打開 claude.ai 的新增連接器')}</a>${$t('：名稱和網址都已經填好，按「新增」（沒有自動填好的話，名稱填「{0}」、網址貼上下面這行）',esc(SHORT()))}</li><li>${$t('回到對話，在輸入框的「＋」→ 連接器打開「{0}」，就可以開始聊（手機 App 也能用）',esc(SHORT()))}</li>${LK.locked?`<li>${$t('這個網站有密碼：第一次請 AI')} `+(LK.vlocked?$t('讀取或修改'):$t('修改'))+`${$t('時，會跳出網站的密碼頁（或在連接器按「連線」），輸入一次就會記住')}</li>`:''}</ol><pre>${MCP_URL}</pre><button type="button" class="chip pri" data-copy="${MCP_URL}">${$t('複製網址')}</button><p class="aisub">${$t('免費方案可加 1 個自訂連接器；Team／Enterprise 需由管理員先加入。')}</p>`
:S.aiTab==='chatgpt'?`<ol class="aisteps"><li>${$t('ChatGPT 網頁版 → 設定 → 應用程式（Apps）→ 進階設定，開啟「開發者模式」')}</li><li>${$t('按「建立應用程式」：名稱「{0}」，MCP 伺服器網址貼上下面這行，驗證選「OAuth」（欄位都留空），勾選信任後建立；會跳出網站的頁面，{1}即可',esc(SHORT()),LK.locked?$t('輸入網站密碼'):$t('按「允許」'))}</li><li>${$t('新對話的「＋」→ 更多 → 選「{0}」，就可以開始聊',esc(SHORT()))}</li></ol><pre>${MCP_URL}</pre><button type="button" class="chip pri" data-copy="${MCP_URL}">${$t('複製網址')}</button><p class="aisub">${$t('開發者模式需要付費方案。免費帳號：建立一個自訂 GPT，在「動作」用「從網址匯入」貼上 {0}/openapi.json ，驗證選「無」，隱私權政策填 {1}/privacy.html 。',ORIGIN,ORIGIN)}</p>`
:`<p>${$t('把這句貼給 Grok Bot、Claude Duet、Muse、ChatGPT Dots、Claude Code、Codex、Cursor、Gemini CLI 等能執行指令的 Agent，它會自己完成連線：')}</p><pre id="aiPrompt">${esc(AI_PROMPT())}</pre><button type="button" class="chip pri" data-copyai>${$t('複製這句')}</button><p class="aisub">${$t('有雲端電腦的 Agent（Muse、Claude Duet、Grok Bot、Dots）會在自己的工作區寫一個小程式直接連上行程，不用安裝。它說網路被擋時，到它的網路存取設定允許 {0}（例如 Claude Duet 的 Network access），允許後馬上就能連。電腦上的 Claude Code 會自動連好這台電腦的 Claude Code 和 Claude 桌面版。',esc(ORIGIN.replace(/^https?:\/\//,'')))}</p>`}</section>`;
// 更新通知：有人改了行程就通知這台裝置（iPhone／iPad 要先加入主畫面）
const PUSH={on:false,busy:false,err:''};
const pushOK=()=>'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
const isIOS=()=>/iPad|iPhone|iPod/.test(navigator.userAgent)||(/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1);
const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const pushBox=()=>{const ios=isIOS(),need=ios&&!standalone(),ok=pushOK()&&!need,denied=ok&&Notification.permission==='denied';
 return `<section class="aibox pushbox" id="pushBox"><h2>${$t('更新通知')}</h2><p>${$t('有人改了行程（不管是在網站上，還是用 AI 改），這台裝置會收到通知，內容寫著用哪個 AI 或哪台裝置改了什麼；同一台改的不會通知自己。')}</p>
 ${need?`<p class="pnote">${$t('iPhone、iPad 要先把網站加入主畫面：在 Safari 按「分享」→「加入主畫面」，再從主畫面打開，回到這裡開啟通知。')}</p>`
 :!pushOK()?`<p class="pnote">${$t('這個瀏覽器不支援通知，請改用 Chrome、Edge、Safari 或 Firefox 的新版本。')}</p>`
 :denied?`<p class="pnote">${$t('通知被封鎖了：請到瀏覽器或系統設定，允許這個網站傳送通知，再回來開啟。')}</p>`
 :`<div class="prow"><button type="button" class="chip ${PUSH.on?'':'pri'}" data-push="${PUSH.on?'off':'on'}" ${PUSH.busy?'disabled':''}>${PUSH.busy?$t('處理中…'):PUSH.on?$t('關閉通知'):$t('開啟通知')}</button><span class="pst">${PUSH.err?esc(PUSH.err):PUSH.on?$t('已開啟：這台裝置會收到更新通知'):$t('尚未開啟')}</span></div>`}</section>`};
const b64u=s=>{const p='='.repeat((4-s.length%4)%4),b=atob((s+p).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(b,c=>c.charCodeAt(0))};
async function pushReg(){return navigator.serviceWorker&&(await navigator.serviceWorker.getRegistration()||await navigator.serviceWorker.ready)}
async function pushSync(){if(!pushOK())return;try{const r=await pushReg(),sub=r&&await r.pushManager.getSubscription();const on=!!sub&&Notification.permission==='granted';if(on!==PUSH.on){PUSH.on=on;renderPush()}}catch(e){}}
// 選單裡直接用開關；iPhone 還沒加入主畫面、瀏覽器不支援或被封鎖時，改成打開說明
const pushEasy=()=>pushOK()&&!(isIOS()&&!standalone())&&Notification.permission!=='denied';
function renderPush(){document.querySelectorAll('#pushBox').forEach(b=>{b.outerHTML=pushBox()});repaintMore()}
async function pushSend(sub){const r=await fetch(API+'/api/push',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'subscribe',sub:sub.toJSON(),who:whoName(),dev:DEV,device:devName()})});if(!r.ok)throw new Error((await r.json().catch(()=>({}))).error||$t('伺服器錯誤'))}
async function pushOn(){PUSH.busy=true;PUSH.err='';renderPush();
 try{const perm=await Notification.requestPermission();if(perm!=='granted'){PUSH.err=perm==='denied'?$t('通知被封鎖了，請到設定允許'):$t('沒有允許通知');return}
  const r=await pushReg();if(!r)throw new Error($t('離線功能還沒準備好，請重新整理後再試'));
  const{publicKey}=await (await fetch(API+'/api/push')).json();if(!publicKey)throw new Error($t('伺服器沒有通知金鑰'));
  let sub=await r.pushManager.getSubscription();if(!sub)sub=await r.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64u(publicKey)});
  await pushSend(sub);PUSH.on=true;toast($t('已開啟更新通知'))}
 catch(e){PUSH.err=$t('開啟失敗：')+(e.message||e)}finally{PUSH.busy=false;renderPush()}}
async function pushOff(){PUSH.busy=true;PUSH.err='';renderPush();
 try{const r=await pushReg(),sub=r&&await r.pushManager.getSubscription();if(sub){await fetch(API+'/api/push',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'unsubscribe',endpoint:sub.endpoint})}).catch(()=>{});await sub.unsubscribe()}PUSH.on=false;toast($t('已關閉更新通知'))}
 catch(e){PUSH.err=$t('關閉失敗：')+(e.message||e)}finally{PUSH.busy=false;renderPush()}}
// 做一份自己的網站：獨立區塊，不管選哪個 AI 分頁都看得到
const dupBox=()=>`<section class="aibox dupbox" id="dupBox"><h2>${$t('做一份自己的行程網站')}</h2><p>${$t('自己的網址與資料庫，部署到你的 Vercel 帳號，不會改到這個網站。複製下面這句，依你用的 AI 結果不同：')}</p><pre>${esc(DUP_PROMPT())}</pre><button type="button" class="chip pri" data-copy="${esc(DUP_PROMPT())}" data-copymsg="${$t('已複製，貼給你的 AI 即可')}">${$t('複製這句')}</button>
<ul class="duprows"><li>${aiIc('grok','claude','codex')}<span><b>${$t('Grok Bot、Claude Code、Codex 等能執行指令的 AI')}</b>${$t('全自動完成：會先問你幾個問題，你只需要登入 Vercel（第一次用要在瀏覽器按一次同意）。')}</span></li>
<li>${aiIc('claude','openai')}<span><b>${$t('Claude 聊天、ChatGPT 等只能聊天的 AI')}</b>${$t('不會自動部署：它會給你一個 Vercel 一鍵部署連結，你自己點開按 Deploy，完成後把新網址貼回給它，再請它幫你改內容。')}</span></li></ul></section>`;
async function copyText(v,msg){try{await navigator.clipboard.writeText(v)}catch(e){const t=document.createElement('textarea');t.value=v;document.body.appendChild(t);t.select();try{document.execCommand('copy')}catch(_){}t.remove()}toast(msg)}
// 分享：跟一般網站一樣傳連結（在某一天就傳那一天）。有系統分享就用系統的，沒有就複製連結；連結裡不放密碼
const pageUrl=()=>ORIGIN+'/'+(S.day?'#d'+S.day:'');
const copyLink=()=>copyText(pageUrl(),LK.vlocked?$t('已複製連結。旅伴第一次打開要輸入網站密碼'):$t('已複製連結'));
async function shareSite(){const d=day();
 if(navigator.share){try{await navigator.share({title:d?`${LABEL()}｜DAY ${pad(d.idx)} ${d.title}`:LABEL(),url:pageUrl()});return}catch(e){if(e&&e.name==='AbortError')return}}
 copyLink()}
async function copyAI(){try{await navigator.clipboard.writeText(AI_PROMPT())}catch(e){const t=document.createElement('textarea');t.value=AI_PROMPT();document.body.appendChild(t);t.select();try{document.execCommand('copy')}catch(_){}t.remove()}toast($t('已複製，貼給 AI 即可'))}


// 雨天打開時，清單最上面一行說明換了什麼，也可以直接改回來
const wetCount=d=>[d.wetItems.filter(x=>x.alt).length,d.wetItems.filter(x=>!x.alt&&x.rain.length).length];
const wetSum=d=>{const[a,b]=wetCount(d);return[a?$t('{0} 站換成備案',a):'',b?$t('{0} 項有雨天說明',b):''].filter(Boolean).join($t('、'))};
const rainBar=d=>d.rain?`<div class="rainbar">${UMB}<span><b>${$t('雨天安排已打開')}</b><small>${wetSum(d)}</small></span><button type="button" class="linkbtn" data-rain>${$t('改回原行程')}</button></div>`:'';
function panelDay(d){const n=pad(d.idx),cnt=d.pins.length;
 const eday=S.edit?`<div class="ebar day"><button type="button" class="ebtn" data-editday="${d.id}">${$t('✎ 編輯這天')}</button></div>`:'';
 const add=S.edit?`<button type="button" class="addbtn" data-add="${d.id}">${$t('＋ 新增景點')}</button>`:'';
 const addTop=S.edit?`<button type="button" class="pill addpill" data-add="${d.id}">${$t('＋ 新增景點')}</button>`:'';
 return grab(d.title,`${d.area} · ${$t('{0} 個地標',cnt)}`)+`<div class="sc-wrap">${curSheet(d)}</div><div class="scroll" id="scroll"><header class="dh only-desk"><span class="eyebrow">DAY ${n} · ${esc(d.date)}</span><h1>${esc(d.title)}</h1><span class="meta">${$t('{0} · 2 人同行 · {1} 個地標',esc(d.area),cnt)}</span><p>${esc(d.note)}</p></header><p class="sum only-touch">${layout==='phone'?esc(d.area)+' · ':''}${esc(d.note)}</p>${addTop?`<div class="tools touchtools only-touch">${addTop}</div>`:''}${eday}<div class="tools only-desk">${addTop}<button class="pill allbtn" data-all aria-pressed="${S.all}">${S.all?$t('全部收合'):$t('全部展開')}</button></div>${rainBar(d)}<div class="tl">${d.items.length?(layout==='tab'&&!S.edit?tabRows(d.items):d.items.map(rowHtml).join('')):`<p class="simple">${$t('這天還沒有項目。{0}',S.edit?$t('點「新增景點」貼上 Google 地圖連結就能加入。'):$t('按「編輯」即可新增，或請 AI 幫忙加入。'))}</p>`}</div>${add}<div class="daybtns only-desk"><a href="${d.idx===1?'#prep':'#d'+(d.idx-1)}">${d.idx===1?$t('← 封面・行前'):$t('← 前一天')}</a>${d.idx===N()?'':`<a class="next" href="#d${d.idx+1}">${$t('後一天 →')}</a>`}</div>${foot(d)}</div>`}
// 純文字裡的 [文字](網址) 與裸網址，改成句子裡的小按鈕（網站名稱＋↗），不顯示一長串網址
const SITE_NAMES=[[/airbnb\./,'Airbnb'],[/(maps\.app\.goo\.gl|google\.[a-z.]+\/maps|goo\.gl\/maps)/,'Google 地圖'],[/klook\./,'Klook'],[/booking\.com/,'Booking.com'],[/agoda\./,'Agoda'],[/kkday\./,'KKday'],[/instagram\./,'Instagram'],[/facebook\.|fb\.com/,'Facebook'],[/wa\.me|whatsapp\./,'WhatsApp'],[/tripadvisor\./,'Tripadvisor'],[/momence\./,'Momence'],[/telkomsel\./,'Telkomsel'],[/evisa\.imigrasi|imigrasi\.go\.id/,'印尼 e-Visa'],[/lovebali\./,'Love Bali'],[/youtube\.|youtu\.be/,'YouTube']];
function siteName(u){const v=String(u).toLowerCase();for(const[re,n]of SITE_NAMES)if(re.test(v))return $t(n);try{const h=new URL(u).hostname.replace(/^www\./,'');const p=h.split('.');return p.length>2&&p[p.length-2].length<=3?p[p.length-3]:p[p.length-2]||h}catch(e){return $t('連結')}}
const lkBtn=(u,label)=>`<a class="lk" href="${esc(u)}" target="_blank" rel="noopener noreferrer" title="${esc(u)}">${esc(label)}<span aria-hidden="true">↗</span></a>`;
function linkify(t){const parts=[];let s=String(t??'').replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g,(_,a,u)=>{parts.push(lkBtn(u,a));return `\u0000${parts.length-1}\u0000`});
 s=s.replace(/https?:\/\/[^\s<>"'（）)｜|，,。]+/g,u=>{u=u.replace(/[.;:；：]+$/,'');parts.push(lkBtn(u,siteName(u)));return `\u0000${parts.length-1}\u0000`});
 // 網址拿掉後留下的「（房源： ）」「： 」這類空殼收乾淨
 return esc(s).replace(/\s+(?=\u0000)/g,' ').replace(/(\u0000\d+\u0000)\s+(?=[）)；。，])/g,'$1').replace(/\u0000(\d+)\u0000/g,(_,i)=>parts[+i])}
// A text line that consists only of links keeps pills; prose uses links that share its line height.
function contextualLinks(html){
 if(!/<a\b/i.test(html))return html;
 const t=document.createElement('template');t.innerHTML=html;
 const links=[...t.content.querySelectorAll('a[href]')];if(!links.length)return html;
 const rest=t.content.cloneNode(true);rest.querySelectorAll('a[href]').forEach(a=>a.remove());
 const standalone=!rest.textContent.replace(/[\s｜|]/g,'');
 for(const a of links){
  a.classList.toggle('lk',standalone);
  a.classList.toggle('lk-inline',!standalone);
 }
 return t.innerHTML;
}
const contextualLinkLines=html=>String(html??'').split(/\r?\n|<br\s*\/?\s*>/i).map(contextualLinks).join('\n');
// Checklist details accept Markdown bullet lines and retain existing plain text and links.
function checkDetailHtml(value,key='ck'){
 let out='',run=[],blk=0;
 const flush=()=>{if(run.length){out+=nestHtml(nestTree(run),key+':'+(blk++),{span:true,cls:'checklist-bullets'});run=[]}};
 for(const line of String(value??'').split(/\r?\n/)){
  const m=line.match(/^([ \t\u3000]*)[-*+•][ \t]+(\S.*)$/);
  if(m){run.push({ind:indW(m[1]),html:contextualLinks(linkify(m[2]))});continue}
  flush();out+=contextualLinks(linkify(line))+'\n';
 }
 flush();return out.replace(/\n$/,'');
}
// 須知：「時間：標題」這種短行當成步驟，下一段拆成條列；整段只有連結的收成按鈕；第一段若是說明就當前言
const lkify=h=>String(h).replace(/<a ([^>]*)>(.*?)<\/a>/g,(_,attr,t)=>`<a class="lk" ${attr}>${t}<span aria-hidden="true">↗</span></a>`);
function noteHtml(n){const te=p=>String(p).replace(/\s+$/,''),src=((n._r||n).paragraphs||[]).map(te),tx=(n.paragraphs||[]).map(te),same=src.length===tx.length;
 // 結構（哪幾段是步驟標題）看原文，換語言時版面才會一樣
 const heads=same?src.filter((_,i)=>tx[i]):tx.filter(p=>p.trim()),ps=tx.filter(p=>p.trim());
 const isHead=h=>{const t=plain(h);return t.length<=28&&!/[。.]$/.test(t)&&!/<a /.test(h)&&!HAS_LI(h)};
 const onlyLinks=h=>/<a /.test(h)&&!plain(h.replace(/<a [^>]*>.*?<\/a>/g,'')).replace(/[｜|、,，\s]/g,'');
 const bullets=h=>h.split(I18.hasCJK(plain(h))?/(?<=。)/:/(?<=[^\s.][.!?]\)?)(?<!\b(?:Jl|No|Mt|St|Mr|Ms|Dr|Rp|vs|approx|incl|excl|e\.g|i\.e|a\.m|p\.m)\.)\s+(?=[A-Z0-9<“])/).map(x=>x.trim()).filter(x=>plain(x)).map(x=>`<li>${lkify(x)}</li>`).join('');
 // 「- 」開頭的段落排成巢狀清單（前面空兩格是上一行的子項，可收合），其他段落照舊一句一點
 const bl=(arr,key)=>{let o='',run=[],b=0;const fl=()=>{if(run.length){o+=nestHtml(nestTree(run),key+':'+(b++),{bare:true,cls:'nul'});run=[]}};
  for(const p of arr)for(const l of (HAS_LI(p)?String(p).split(/\r?\n/).filter(x=>x.trim()):[p])){const m=l.match(/^([ \t\u3000]*)[-•・*+][ \t]+(\S[\s\S]*)$/);if(m){run.push({ind:indW(m[1]),html:lkify(m[2])});continue}fl();o+=bullets(l.trim())}
  fl();return o};
 let intro='',steps=[],refs=[],cur=null,rest=[];
 ps.forEach((p,i)=>{if(onlyLinks(p)){refs.push(p);return}if(isHead(heads[i])){const t=plain(p),m=t.match(isSrc()?/^(.+?)[：:]\s*(.+)$/:/^(.+?)(?:：|:\s)\s*(.+)$/),d=!m&&t.match(/^(\d{1,2}\/\d{1,2}(?:[-–]\d{1,2})?)\s*(.+)$/);cur={when:m?m[1]:d?d[1]:'',title:m?m[2]:d?d[2]:t,body:[]};steps.push(cur);return}
  if(cur)cur.body.push(p);else if(!steps.length&&i===0&&!HAS_LI(p))intro=p;else rest.push(p)});
 if(!steps.length)return `<div class="nbody">${intro?`<ul class="nul">${bullets(intro.trim())}</ul>`:''}${rest.length?`<ul class="nul">${bl(rest,n.id+':r')}</ul>`:''}${refs.length?`<div class="nrefs"><span class="pgk">${$t('參考連結')}</span><span>${refs.map(lkify).join(' ')}</span></div>`:''}</div>`;
 return `<div class="nbody">${intro?`<p class="nintro">${lkify(intro.trim())}</p>`:''}<ol class="nsteps">${steps.map((st,si)=>`<li><div class="nsh">${st.when?`<span class="nwhen">${esc(st.when)}</span>`:''}<b>${esc(st.title)}</b></div>${st.body.length?`<ul class="nul">${bl(st.body,n.id+':s'+si)}</ul>`:''}</li>`).join('')}</ol>${rest.length?`<ul class="nul">${bl(rest,n.id+':r')}</ul>`:''}${refs.length?`<div class="nrefs"><span class="pgk">${$t('參考連結')}</span><span class="nrl">${refs.map(lkify).join('')}</span></div>`:''}</div>`}
// 須知的步驟數（分頁與摘要上的數字）：沒有步驟格式的區塊算 1
const noteSteps=()=>data.extras.length; // one row per note section, matching what the tab shows
// 待辦依標題裡的日期排序（1 月排在 12 月之後），沒日期的照原順序放後面，已完成的沉到最下面
const ckDate=c=>{const m=plain((c._r||c).title).match(/(\d{1,2})\/(\d{1,2})/);if(!m)return 9999;const mo=+m[1];return (mo<7?mo+12:mo)*40+ +m[2]};
// Keep the date in the stored title for grouping, sorting, and views without a day heading.
function ckTitleInDay(title,dayDate){
 if(!dayDate)return title;
 const dates=title.match(/\b\d{1,2}\/\d{1,2}\b/g)||[];
 const normalize=date=>date.split('/').map(Number).join('/');
 if(dates.length!==1||normalize(dates[0])!==normalize(dayDate))return title;
 return title.replace(/^\s*\d{1,2}\/\d{1,2}\s*[｜|]\s*(?=\S)/,'');
}
/* 階層式待辦：子待辦的 id 是「大項 id~代號」（不用改資料表，可以再往下分層）。
   有子待辦的大項由子待辦決定完成與否：全部勾完才算完成；勾大項會把底下全部一起勾選或取消。 */
const ckParent=id=>{const s=String(id),i=s.lastIndexOf('~');return i>0?s.slice(0,i):null};
let CKK=new Map();
// 把子待辦收到大項底下，回傳最上層的待辦（找不到大項的子待辦當成一般待辦）
function ckIndex(list){const ids=new Set(list.map(c=>String(c.id)));CKK=new Map();return list.filter(c=>{const p=ckParent(c.id);if(p&&ids.has(p)){if(!CKK.has(p))CKK.set(p,[]);CKK.get(p).push(c);return false}return true})}
const ckKids=c=>CKK.get(String(c.id))||[];
const ckDone=c=>{const k=ckKids(c);return k.length?k.every(ckDone):!!c.done};
const ckLeaves=c=>{const k=ckKids(c);return k.length?k.flatMap(ckLeaves):[c]};
// 勾選或取消一個待辦：底下全部跟著改，往上每一層重算；回傳有變的 [id, 完成與否]
function ckPlan(id,want){const by=new Map(raw.checks.map(x=>[String(x.id),!!x.done])),ch=new Map([[id,want]]);
 for(const k of by.keys())if(k.startsWith(id+'~'))ch.set(k,want);for(const [k,v] of ch)by.set(k,v);
 const dd=k=>{const kids=[...by.keys()].filter(x=>ckParent(x)===k);return kids.length?kids.every(dd):by.get(k)};
 for(let p=ckParent(id);p&&by.has(p);p=ckParent(p))ch.set(p,dd(p));
 return raw.checks.filter(x=>ch.has(String(x.id))&&!!x.done!==ch.get(String(x.id))).map(x=>[String(x.id),ch.get(String(x.id))])}
// 勾選先改畫面，背景再存。CKQ 記還沒確認的勾選：v 要存的值、prev 伺服器上的值、sent 已送出的值、at 存好的時間
const CKQ=new Map();let ckBusy=false,ckT=null;
const ckRow=id=>raw.checks.find(x=>String(x.id)===id);
// 只更新跟勾選有關的地方：頁面上的行前入口與打開的面板；其他（封面照片、地圖）不重畫
function ckPaint(id){build(raw);const d=$('#ps'),pl=$('#prepList');if(d&&d.open&&pl&&!S.day){const n=toFrag(panelCover()).querySelector('#prepList');if(n)morph(pl,n);const y=($('#pp')||{}).scrollTop;syncSheet();const pp=$('#pp');if(pp&&pp.scrollTop!==y)pp.scrollTop=y;updateStatus()}else renderPanel();clearTimeout(ckT);ckT=setTimeout(cacheRaw,400);const c=id&&document.querySelector(`#ps[open] [data-check="${CSS.escape(id)}"]`);if(c)c.focus({preventScroll:true})}
function ckTick(id,want){for(const [k,v] of ckPlan(id,want)){const x=ckRow(k),o=CKQ.get(k);CKQ.set(k,{v,prev:o&&!o.at?o.prev:!!x.done,sent:o&&!o.at?o.sent:undefined});x.done=v}ckPaint(id);ckFlush()}
// 同一批的勾選一次送出；存的時候又勾了別的，就接著送下一批
async function ckFlush(){if(ckBusy)return;ckBusy=true;try{for(;;){const todo=[...CKQ].filter(([,q])=>!q.at);if(!todo.length)break;const v=todo[0][1].v,ids=todo.filter(([,q])=>q.v===v).map(([k])=>k);
  ids.forEach(k=>{CKQ.get(k).sent=v});const rows=await writeApi({action:'update_many',table:'checks',ids,patch:{done:v}},{keepalive:true}),now=Date.now();
  for(const k of ids){const q=CKQ.get(k);if(!q)continue;q.prev=v;if(q.v===v)q.at=now}
  for(const n of rows||[]){const x=ckRow(String(n.id));if(x)Object.assign(x,n,{done:x.done})}}
  cacheRaw()}
 catch(e){for(const [k,q] of CKQ)if(!q.at){const x=ckRow(k);if(x)x.done=q.prev;CKQ.delete(k)}ckPaint();if(e.cancel)toast($t('沒有儲存：修改需要密碼'));else{console.error(e);toast($t('勾選沒有存到，已改回原本的樣子：')+(e.message||e))}refresh(0)}
 finally{ckBusy=false}}
// 關掉網頁時還有沒送出的勾選：趕快送出去
addEventListener('pagehide',()=>{for(const v of [true,false]){const ids=[...CKQ].filter(([,q])=>!q.at&&q.sent!==q.v&&q.v===v).map(([k])=>k);if(ids.length)writeApi({action:'update_many',table:'checks',ids,patch:{done:v}},{keepalive:true,quiet:true}).catch(()=>{})}});
// 重新讀到的資料可能比剛才的勾選舊：還沒存好、或讀取開始後才存好的，以畫面上的為準
function ckOverlay(j,t0){for(const [k,q] of CKQ){if(q.at&&q.at<t0){CKQ.delete(k);continue}const x=j.checks.find(x=>String(x.id)===k);if(x)x.done=q.v}return j}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-cktog]');if(b){e.preventDefault();const w=b.closest('.checkw'),open=!w.classList.contains('open'),sub=w.querySelector(':scope>.cksub');w.classList.toggle('open',open);b.setAttribute('aria-expanded',open);if(sub)sub.hidden=!open;NEST_ST['ck:'+b.dataset.cktog]=open;try{sessionStorage.setItem(NEST_KEY,JSON.stringify(NEST_ST))}catch(err){}return}
 const a=e.target.closest&&e.target.closest('[data-addsub]');if(a){const id=a.dataset.addsub,kids=raw.checks.filter(x=>ckParent(x.id)===id),h=[...crypto.getRandomValues(new Uint8Array(5))].map(x=>x.toString(16).padStart(2,'0')).join('');NEST_ST['ck:'+id]=true;openEditor('check',{id:`${id}~c-${h}`,_new:1,position:nextPos(kids),title:'',detail:'',done:false})}});
const ckSort=C=>[...C].sort((a,b)=>(ckDone(a)-ckDone(b))||(ckDate(a)-ckDate(b))||(a.position-b.position));
// 每天挑一張代表照片：優先景點、餐廳（略過交通、航班）
const photoScore=x=>{const t=plain(x.row.type);return /景點|市集|海灘/.test(t)?3:/跨年|晚餐|音療/.test(t)?2.5:/早餐|住宿|休息|交通|退房|機場|入住|航|行程|按摩/.test(t)?0:2};
function dayPhotos(){const used=new Set();return data.days.map(d=>{const c=d.base.filter(x=>x.photos&&x.photos[0]&&x.photos[0].image).sort((a,b)=>photoScore(b)-photoScore(a));const x=c.find(x=>!used.has(x.photos[0].image))||c[0];if(!x)return null;used.add(x.photos[0].image);return x.photos[0]})}
/* ---------- 旅費：原幣金額 × 匯率（trip.budget）＝約新台幣；與 api/_lib/budget.js 的 twdOf 一致 ---------- */
const CUR=c=>String(c||'TWD').trim().toUpperCase();
const ECATS=['住宿','交通','餐飲','活動','按摩','購物','其他']
const BPAL=['var(--green)','var(--gold)','var(--brown)','color-mix(in srgb,var(--green) 50%,var(--paper))','color-mix(in srgb,var(--gold) 50%,var(--paper))','color-mix(in srgb,var(--ink) 30%,var(--paper))','var(--dash)'];;
const EST={paid:'已付',due:'待付',estimate:'預估'},ETAX={incl:'稅服後',excl:'稅服前'};
const CURN={TWD:'新台幣',IDR:'印尼盾',USD:'美元',JPY:'日圓',EUR:'歐元',SGD:'新加坡幣',AUD:'澳幣'};
// 類別存的是原文；畫面上換成目前語言
const catL=k=>{const e=data.expenses.find(e=>e._r&&e._r.category===k);return e?e.category:I18.pick(null,'p',k,LANG)};
const bset=()=>((data.trip||{}).budget)||{};
const noAmt=e=>e.amount==null||e.amount==='';
function twdOf(e,b=bset()){if(noAmt(e))return null;const c=CUR(e.currency),rate=c==='TWD'?1:Number((b.rates||{})[c]);if(!rate)return null;let v=Number(e.amount)*rate;if(e.tax==='excl'&&Number(b.surcharge)>0)v*=1+Number(b.surcharge)/100;return v}
const nt=n=>'NT$'+Math.round(n).toLocaleString('en-US');
const ntS=n=>n>=10000&&!isSrc()?'NT$'+(n/1000).toFixed(n>=100000?0:1).replace(/\.0$/,'')+'k':n>=10000?'NT$'+String(+(n/10000).toFixed(n>=100000?0:1))+' 萬':nt(n);
const amtF=(n,c)=>CUR(c)+' '+Number(n).toLocaleString('en-US',{maximumFractionDigits:2});
function budgetSum(){const b=bset(),rows=data.expenses.map(e=>({e,t:twdOf(e,b)}));const s=f=>rows.filter(f).reduce((a,r)=>a+(r.t||0),0);
 const cats={};rows.forEach(r=>{if(r.t!=null){const k=(r.e._r||r.e).category||'其他';cats[k]=(cats[k]||0)+r.t}});
 return{b,rows,total:s(()=>true),paid:s(r=>r.e.status==='paid'),due:s(r=>r.e.status==='due'),est:s(r=>r.e.status==='estimate'),cats:Object.entries(cats).sort((a,c)=>c[1]-a[1]),noQuote:rows.filter(r=>noAmt(r.e)).length,noRate:[...new Set(rows.filter(r=>r.t==null&&!noAmt(r.e)).map(r=>CUR(r.e.currency)))],people:+b.people||0}}
const rateTxt=(c,r)=>r<0.01?`${c} 10,000 ≈ NT$${+(r*1e4).toFixed(2)}`:`1 ${c} ≈ NT$${+r.toFixed(4)}`;
function budgetHtml(bud){const{b,rows}=bud,ed=S.edit;
 const expHtml=({e,t})=>{const c=CUR(e.currency);
  const meta=[`<span class="est ${esc(e.status)}">${$t(EST[e.status]||'')||esc(e.status)}</span>`,esc(catL((e._r||e).category||'其他')),ETAX[e.tax]?$t(ETAX[e.tax]):$t('稅服未確認'),e.paid_by?esc(e.paid_by)+$t(' 付'):''].filter(Boolean).join('<i aria-hidden="true">·</i>');
  const amt=noAmt(e)?`<b class="nq">${$t('未報價')}</b>`:t==null?`<b>${esc(amtF(e.amount,c))}</b><small class="nq">${$t('缺 {0} 匯率',esc(c))}</small>`:`<b>${c==='TWD'&&e.tax!=='excl'?'':$t('約 ')}${nt(t)}</b>${c!=='TWD'?`<small>${esc(amtF(e.amount,c))}</small>`:e.tax==='excl'&&+b.surcharge>0?`<small>${$t('稅服前 {0}',esc(amtF(e.amount,c)))}</small>`:''}`;
  return `<div class="expw"><div class="exp"><div><b>${esc(e.title)}</b><span class="em">${meta}</span></div><div class="ea">${amt}</div>${e.note?`<div class="en">${linkify(e.note)}</div>`:''}${(e.files||[]).length?`<div class="en">${fileChips(e.files)}</div>`:''}</div>${ed?`<div class="ebar"><button type="button" class="ebtn" data-editexp="${esc(e.id)}">${$t('✎ 編輯')}</button><button type="button" class="ebtn del" data-delexp="${esc(e.id)}">${$t('刪除')}</button></div>`:''}</div>`};
 // 類別占比：甜甜圈圖＋圖例；點圖例或圓環上的類別可篩選下面的清單（再點一次或按「全部」取消）
 const PAL=BPAL;
 const catOf=e=>(e._r||e).category||'其他',cnt={};rows.forEach(r=>{const k=catOf(r.e);cnt[k]=(cnt[k]||0)+1});
 // 有金額的類別依金額排序；只有未報價項目的類別放在最後，也能篩選
 const legend=[...bud.cats,...Object.keys(cnt).filter(k=>!bud.cats.some(([c])=>c===k)).sort((a,c)=>ECATS.indexOf(a)-ECATS.indexOf(c)).map(k=>[k,0])];
 if(S.bcat&&!cnt[S.bcat])S.bcat=null;
 const sel=S.bcat,R=52,CIRC=2*Math.PI*R;let off=0;
 const segs=bud.total?bud.cats.map(([k,v],i)=>{const len=v/bud.total*CIRC,gap=bud.cats.length>1?Math.min(2,len/2):0,s=`<circle data-bcat="${esc(k)}" class="${sel&&sel!==k?'dim':''}" r="${R}" cx="70" cy="70" fill="none" stroke-width="18" style="stroke:${PAL[i%PAL.length]}" stroke-dasharray="${Math.max(0,len-gap)} ${CIRC}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"></circle>`;off+=len;return s}).join(''):'';
 const selV=sel?(bud.cats.find(([k])=>k===sel)||[,0])[1]:0;
 const mid=sel?`<text x="70" y="66" text-anchor="middle" class="dnk">${esc(catL(sel))}${selV&&bud.total?' '+Math.round(selV/bud.total*100)+'%':''}</text><text x="70" y="84" text-anchor="middle" class="dnv">${selV?ntS(selV):$t('未報價')}</text>`:`<text x="70" y="66" text-anchor="middle" class="dnk">${$t('{0} 類',bud.cats.length)}</text><text x="70" y="84" text-anchor="middle" class="dnv">${ntS(bud.total)}</text>`;
 const chart=legend.length?`<div class="bchart"><svg class="donut" viewBox="0 0 140 140" role="img" aria-label="${$t('各類別花費占比：{0}',esc(bud.cats.map(([k,v])=>`${catL(k)} ${Math.round(v/bud.total*100)}%`).join($t('、'))))}"><circle r="${R}" cx="70" cy="70" fill="none" stroke-width="18" style="stroke:var(--line)"></circle>${segs}${mid}</svg>
 <ul class="blegend" aria-label="${$t('依類別篩選')}">${legend.map(([k,v],i)=>`<li><button type="button" data-bcat="${esc(k)}" aria-pressed="${sel===k}" class="${sel&&sel!==k?'dim':''}"><i style="background:${v?PAL[i%PAL.length]:'transparent'};${v?'':'box-shadow:inset 0 0 0 1.5px var(--muted)'}"></i><span>${esc(catL(k))}<em>${$t('{0} 筆',cnt[k])}</em></span><b>${v?nt(v):$t('未報價')}</b><small>${v&&bud.total?Math.round(v/bud.total*100)+'%':''}</small></button></li>`).join('')}</ul></div>`:'';
 const shown=[...rows].filter(r=>!sel||catOf(r.e)===sel).sort((a,c)=>((c.t??-1)-(a.t??-1))||(a.e.position-c.e.position));
 const fbar=sel?`<div class="bfilter" role="status"><span>${$t('只顯示「{0}」{1} 筆{2}',esc(catL(sel)),shown.length,selV?`${$t('，約 {0}',nt(selV))}`:'')}</span><button type="button" class="linkbtn" data-bcat="">${$t('顯示全部')}</button></div>`:'';
 const rates=Object.entries(b.rates||{}).filter(([,r])=>+r>0);
 const warn=[bud.noQuote?bud.noQuote+$t(' 項未報價'):'',bud.noRate.length?`${$t('缺 {0} 匯率的項目',bud.noRate.join($t('、')))}`:''].filter(Boolean);
 const fx=`<p class="foot bfx">${rates.length?`${$t('匯率：{0}{1}。',rates.map(([c,r])=>rateTxt(c,+r)).join($t('；')),b.rate_date?`${$t('（{0} 查詢）',esc(String(b.rate_date).replace(/-/g,'/')))}`:$t('（未註明日期）'))}`:$t('還沒有設定外幣匯率，外幣金額不會計入總額。')}${$t('{0}新台幣金額為約略換算，實際以付款時的匯率與帳單為準。{1}',+b.surcharge>0?`${$t('稅服前的金額已加計 {0}% 稅與服務費。',+b.surcharge)}`:'',ed?` <button type="button" class="linkbtn" data-editbudget>${$t('設定匯率與人數')}</button>`:'')}</p>`;
 if(!rows.length&&!ed)return `<p class="simple">${$t('還沒有記錄旅費。按「編輯」就能新增，或請 AI 用 save_expense 記錄；外幣記原幣金額，網站會依匯率換算新台幣。')}</p>${fx}`;
 return `<div class="bsum"><div class="btot"><small>${$t('旅費總計')}</small><b>${bud.total?$t('約 ')+nt(bud.total):'—'}</b><span>${bud.people>1&&bud.total?`${$t('每人約 {0}（{1} 人分攤）',nt(Math.round(bud.total)/bud.people),bud.people)}`:$t('{0} 筆費用',rows.length)}</span></div>
 <dl class="bstat"><div><dt>${$t('已付')}</dt><dd>${nt(bud.paid)}</dd></div><div><dt>${$t('待付')}</dt><dd>${nt(bud.due)}</dd></div><div><dt>${$t('預估')}</dt><dd>${nt(bud.est)}</dd></div></dl>
 ${warn.length?`<p class="bwarn">${$t('{0}，沒有計入總額。',warn.join($t('、')))}</p>`:''}</div>
 ${chart}
 ${ed?`<button type="button" class="addbtn" data-addexp="">${$t('＋ 新增費用')}</button>`:''}
 ${fbar}<div class="exps">${shown.map(expHtml).join('')}</div>${fx}`}
function panelCover(){const t=data.trip||DEFAULT_TRIP,C=data.checks,done=C.filter(ckDone).length,pct=C.length?Math.round(done/C.length*100):0,ph=tripPhase(),s=pd(t.start_date),e=pd(t.end_date);
 const nights=s&&e?Math.round((e-s)/864e5):null,len=nights!=null?`${$t('{0} 天 {1} 夜',nights+1,nights)}`:`${$t('{0} 天',N())}`;
 const range=s?`${fmtD(s)}${e?' — '+fmtD(e):''}`:'';
 const cd=!ph?'':ph.k==='before'?`<div class="cd"><b>${ph.n}</b><small>${$t('天後出發')}</small></div>`:ph.k==='during'?`<a class="cd now" href="#d${Math.min(ph.n,N())}"><small>${$t('旅程進行中')}</small><b>DAY ${pad(ph.n)}</b></a>`:`<div class="cd"><small>${$t('旅程已結束')}</small><b>${$t('回憶')}</b></div>`;
 const pins=data.days.reduce((a,d)=>a+d.basePins.length,0);
 const eats=data.days.reduce((a,d)=>a+d.base.filter(x=>/餐|咖啡|甜點/.test(plain(x.row.type))&&!/早餐|機上/.test(plain(x.row.type))).length,0);
 const img=t.cover_image?`<img class="hero-img" src="${esc(t.cover_image)}" alt="${esc(t.cover_caption||t.title)}" decoding="sync" style="object-position:${esc(t.cover_focus||'center')}" fetchpriority="high">`:'';
 const ebar=S.edit?`<div class="cvedit"><button type="button" class="ebtn" data-edittrip>${$t('✎ 編輯封面')}</button></div>`:'';
 const dps=dayPhotos(),cards=data.days.map((d,i)=>{const p=dps[i];return `<a class="dcard" href="#d${d.idx}"><span class="dimg">${p?`<img src="${esc(p.image)}" alt="" loading="lazy">`:''}<span class="dno">${pad(d.idx)}</span></span><span class="dtx"><small>DAY ${pad(d.idx)} · ${esc(d.date)}</small><b>${esc(d.title)}</b><span class="dar">${esc(d.area)}</span>${d.breakfast?`<span class="dbf">${$t('早餐｜{0}',esc(d.breakfast))}</span>`:''}</span></a>`}).join('');
 const ckHtml=(c,dayDate,lv=0)=>{const kids=ckKids(c),done=ckDone(c),k=kids.length,open=k&&!!NEST_ST['ck:'+c.id],lf=k?ckLeaves(c):[],nd=lf.filter(x=>x.done).length,ttl=lv?linkify(c.title):linkify(ckTitleInDay(c.title,dayDate));
  const lab=`<label class="check${lv?' sub':''} ${done?'done':''}"><input type="checkbox" data-check="${esc(c.id)}" ${done?'checked':''} ${canEdit()?'':'disabled'}><span><strong>${ttl}</strong>${c.detail?`<small>${checkDetailHtml(c.detail,'ck:'+c.id)}</small>`:''}${fileChips(c.files)}</span></label>`;
  const tog=k?`<button type="button" class="cktog" data-cktog="${esc(c.id)}" aria-expanded="${!!open}" aria-label="${esc($t('「{0}」的 {1} 個子項目',plain(c.title),k))}"><span class="ckpg${nd===lf.length?' ok':''}">${nd}/${lf.length}</span>${NCARET}</button>`:'';
  const bar=S.edit?`<div class="ebar"><button type="button" class="ebtn" data-editcheck="${esc(c.id)}">${$t('✎ 編輯')}</button><button type="button" class="ebtn" data-addsub="${esc(c.id)}">${$t('＋ 子項目')}</button><button type="button" class="ebtn del" data-delcheck="${esc(c.id)}">${$t('刪除')}</button></div>`:'';
  return `<div class="checkw${k?' ckp':''}${lv?' ckc':''}${open?' open':''}">${k?`<div class="ckhead">${lab}${tog}</div>`:lab}${bar}${k?`<div class="cksub"${open?'':' hidden'}>${kids.map(x=>ckHtml(x,dayDate,lv+1)).join('')}</div>`:''}</div>`};
 const notesOn=t.notes_enabled!==false,tab=S.ptab==='notes'&&!notesOn?'prep':S.ptab,bud=budgetSum();
 const notes=data.extras.map(n=>`<details class="det" data-note="${esc(n.id)}" ${noteOpen(n.id,data.extras.length===1)?'open':''}><summary>${esc(n.title)}</summary><div class="dc">${noteHtml(n)}</div></details>${S.edit?`<div class="ebar nbar"><button type="button" class="ebtn" data-editnote="${esc(n.id)}">${$t('✎ 編輯')}</button><button type="button" class="ebtn del" data-delnote="${esc(n.id)}">${$t('刪除')}</button></div>`:''}`).join('');
 // 待辦清單（訂位、購票也都是待辦）：沒有日期的放「出發前・整趟」，其餘依標題日期歸到那一天
 const dayOf=c=>{const m=plain((c._r||c).title).match(/(\d{1,2})\/(\d{1,2})/);if(!m)return null;return data.days.find(d=>plain(d.row.date).startsWith(`${+m[1]}/${+m[2]}`))||null};
 const byDay=new Map(),general=[];ckSort(C).forEach(c=>{const d=dayOf(c);if(d){if(!byDay.has(d.id))byDay.set(d.id,[]);byDay.get(d.id).push(c)}else general.push(c)});
 const grp=(label,sub,items,links,key,addDate)=>`<div class="pg" ${key?`data-pg="${key}"`:''}><div class="pgh"><span class="pgd">${label}</span><span class="pgt">${sub}</span></div><div class="pgb">${items.length?`<div class="checks">${items.map(c=>ckHtml(c,addDate)).join('')}</div>`:''}${links?`<div class="pgl"><span class="pgk">${$t('預訂入口')}</span><span class="chips">${links}</span></div>`:''}${S.edit?`<button type="button" class="addbtn sm" data-addcheck="${esc(addDate||'')}">${$t('＋ {0}',addDate?$t('在這天新增待辦'):$t('新增整趟待辦'))}</button>`:''}</div></div>`;
 const groups=[general.length||S.edit?grp($t('出發前'),`<b>${$t('整趟旅程')}</b><small>${$t('住宿、網卡、交通等')}</small>`,general,'','pre',''):'',...data.days.map(d=>{const its=byDay.get(d.id)||[];const md=(plain(d.row.date).match(/\d{1,2}\/\d{1,2}/)||[''])[0];return its.length||S.edit?grp(`D${d.idx}`,`<b>${esc(d.title)}</b><small>${esc(d.date)}</small>`,its,'',d.idx,md):''})].join('');
 const jg=[general.length?['pre',$t('出發前'),general]:null,...data.days.map(d=>{const its=byDay.get(d.id)||[];return its.length?[d.idx,`D${d.idx}`,its]:null})].filter(Boolean);
 const jumpH=jg.length>2?`<nav class="pjump" aria-label="${$t('跳到某一天')}">${jg.map(([k,l,its])=>{const n=its.filter(ckDone).length;return `<button type="button" data-pgjump="${k}" class="${n===its.length?'ok':''}"><b>${l}</b><small>${n===its.length?'✓':`${n}/${its.length}`}</small></button>`}).join('')}</nav>`:'';
 const pbodyH=`  ${tab==='prep'?`<div class="prog"><span id="progT">${$t('已確認 {0} / {1} 項 · 依日期排列，完成的排在每組最後',done,C.length)}</span><div class="bar"><i id="progB" style="width:${pct}%"></i></div></div>${S.edit?`<button type="button" class="addbtn" data-addcheck="">${$t('＋ 新增待辦')}</button>`:''}${jumpH}<div class="pgs">${groups||`<p class="simple">${$t('還沒有待辦或預訂。')}</p>`}</div><p class="foot">${$t('預訂入口會開啟店家或票券的官方頁面；出發前請再核對最新規定。')}</p>`
  :tab==='budget'?budgetHtml(bud)
  :`<div class="notes">${notes||`<p class="simple">${$t('還沒有說明區塊。')}</p>`}</div>${S.edit?`<button type="button" class="addbtn" data-addnote>${$t('＋ 新增說明區塊')}</button>`:''}`}`;
 // 手機：卡片換成三行摘要，點了從底部滑出面板（面板內只有一層捲動）
 const nextCk=ckSort(C).find(c=>!ckDone(c)),noteN=data.extras.length;
 let acc=0;const mini=bud.total?`conic-gradient(${bud.cats.map(([k,v],i)=>{const a=acc;acc+=v/bud.total*100;return `${BPAL[i%BPAL.length]} ${a}% ${acc}%`}).join(',')})`:'var(--line)';
 const DOC='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/></svg>';
 const ent=(k,ic,title,sub,val)=>`<button type="button" class="pent" data-psheet="${k}" aria-haspopup="dialog">${ic}<span class="pet"><b>${title}</b><small>${sub}</small></span><span class="pev">${val}</span><span class="pech" aria-hidden="true">›</span></button>`;
 const entries=`<div class="pentries">${ent('prep',`<span class="pei pring" style="--p:${pct}" aria-hidden="true">${pct}%</span>`,$t('待辦與預訂'),nextCk?$t('下一項：')+esc(plain(nextCk.title)):$t('全部確認完成'),`${done}/${C.length}`)}${notesOn?ent('notes',`<span class="pei pdoc">${DOC}</span>`,esc(t.notes_title||$t('入境與須知')),noteN?esc(data.extras.map(n=>plain(n.title)).join($t('、'))):$t('還沒有說明'),`${$t('{0} 項',noteSteps())}`):''}${ent('budget',`<span class="pei pmini" style="--mini:${mini}" aria-hidden="true"></span>`,$t('旅費'),bud.total?`${bud.people>1?`${$t('每人 {0}',nt(Math.round(bud.total)/bud.people))}`:`${$t('{0} 筆費用',data.expenses.length)}`}`:$t('還沒有記錄'),bud.total?ntS(bud.total):'—')}</div>`;
 SHEET=TOOL_SHEETS.has(S.sheet)?toolSheet(S.sheet)
  :{kind:tab,title:{prep:$t('待辦與預訂'),notes:esc(t.notes_title||$t('入境與須知')),budget:$t('旅費')}[tab],meta:{prep:`${done}/${C.length}`,notes:`${$t('{0} 項',noteSteps())}`,budget:bud.total?ntS(bud.total):''}[tab],body:sheetBody(tab,pbodyH)};
 return `<div class="scroll cover" id="scroll">
<section class="hero${img?'':' noimg'}${S.heroAnim?' anim':''}"${img?` style="background-image:url(${esc(JSON.stringify(t.cover_image))});background-position:${esc(t.cover_focus||'center')}"`:''}>${img}<div class="hero-shade"></div>
 <div class="hero-in cv-in">
  <div class="hero-txt"><span class="hero-eb">${esc(t.destination)}${range?`<i></i>${range}`:''}</span><h1>${esc(t.title)}</h1>${t.subtitle?`<p class="hero-sub">${esc(t.subtitle)}</p>`:''}
   <div class="hero-cta"><a class="cbtn pri" href="#d1">${ph&&ph.k==='during'?$t('看今天的行程'):$t('從第一天開始')} <span aria-hidden="true">→</span></a><button type="button" class="cbtn ghost" data-scrollto="prepList">${$t('行前準備 {0}/{1}',done,C.length)}</button></div></div>
  <div class="hero-side">${t.travelers?`<span class="who">${esc(t.travelers)}</span>`:''}${cd}</div>
 </div>${t.cover_caption&&img?`<span class="hero-cap">${esc(t.cover_caption)}</span>`:''}${ebar}
</section>
<section class="cv-intro cv-in">${t.intro?`<p class="lede">${esc(t.intro)}</p>`:''}<dl class="stats"><div><dt>${$t('天數')}</dt><dd>${len}</dd></div><div><dt>${$t('地點')}</dt><dd>${pins}<small> ${$t('站')}</small></dd></div><div><dt>${$t('美食')}</dt><dd>${eats}<small> ${$t('家')}</small></dd></div><div><dt>${$t('行前準備')}</dt><dd>${done}<small> / ${C.length}</small></dd></div></dl></section>
<section class="cv-sec cv-in"><div class="cv-head"><span class="eyebrow">THE JOURNEY</span><h2>${$t('旅程一覽')}</h2><p>${$t('{0} · 點選任一天看路線地圖與每站細節',len)}</p></div><div class="dgrid">${cards}</div>${S.edit?`<button type="button" class="addbtn" data-addday>${$t('＋ 新增一天')}</button>`:''}</section>
<section class="cv-sec cv-in" id="prepList"><div class="cv-head"><span class="eyebrow">BEFORE YOU GO</span><h2>${esc(t.prep_title||$t('行前資料與預訂清單'))}</h2>${t.prep_intro?`<p>${esc(t.prep_intro)}</p>`:''}</div>
 ${entries}</section>
${foot(null,'cv-in')}</div>`}

/* ---------- render ---------- */
/* 右上角「⋯」選單（參考 Notion 的頁面選單）：分組卡片、一列一件事。手機是底部面板，其他寬度是右側抽屜；
   說明、紀錄這類內容多的，在同一片面板裡往下一層，標題列有返回。每一頁都能用，不只封面 */
const TOOL_SHEETS=new Set(['more','off','ai','dup','push','lock','conn','hist']);
const sheetBody=(k,b)=>`<div class="ppanel" id="pp" role="region" aria-labelledby="psT" data-tab="${k}">${b}</div>`;
const MIC={plug:'<path d="M9 3v5"/><path d="M15 3v5"/><path d="M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v4"/>',off:'<circle cx="12" cy="12" r="9"/><path d="M12 7.5v8.5"/><path d="M8.5 12.5L12 16l3.5-3.5"/>',box:'<path d="M4 8l1.6-3.4A1 1 0 0 1 6.5 4h11a1 1 0 0 1 .9.6L20 8v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M4 8h16"/><path d="M10 12h4"/>',link:'<path d="M10 13.5a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.4 1.4"/><path d="M14 10.5a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.4-1.4"/>',rain:'<path d="M12 3v1"/><path d="M4 12a8 8 0 0 1 16 0z"/><path d="M12 12v6a2 2 0 0 1-4 0"/>',lock:'<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/>',ai:'<path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9z"/><path d="M18.5 15.5l.8 1.9 1.9.8-1.9.8-.8 1.9-.8-1.9-1.9-.8 1.9-.8z"/>',dup:'<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',bell:'<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',hist:'<path d="M3.5 12a8.5 8.5 0 1 0 2.5-6"/><path d="M3.5 4v4h4"/><path d="M12 7.5V12l3 2"/>',share:'<path d="M12 3v12"/><path d="M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/>'};
// 一列：圖示＋名稱（下面可以有一行說明）＋右邊的值／箭頭／開關
const mRow=(id,ic,title,attr,{sub='',val='',sw=null,warn=false,go=false,bar=null}={})=>`<button type="button" class="mrow${warn?' warn':''}" id="${id}" ${attr}${sw===null?'':` role="switch" aria-checked="${!!sw}"`}><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${MIC[ic]}</svg><span class="mrt"><b>${title}</b>${sub?`<small>${sub}</small>`:''}${bar===null?'':`<span class="bar" aria-hidden="true"><i style="width:${bar}%"></i></span>`}</span>${val?`<em>${val}</em>`:''}${sw!==null?'<span class="msw" aria-hidden="true"></span>':go?'<span class="mgo" aria-hidden="true"></span>':''}</button>`;
const mCard=(...rows)=>{const r=rows.filter(Boolean);return r.length?`<div class="mcard">${r.join('')}</div>`:''};
const mGo=(id,ic,title,k,o={})=>mRow(id,ic,title,`data-psheet="${k}"`,{go:true,...o});
function moreSheet(){const d=day(),easy=pushEasy();
 const lang=LANGS_ON.length<2?'':`<div class="mcard mlang" role="group" aria-label="${$t('語言')}">${LANGS_ON.map(l=>`<button type="button" id="mLang-${l}" data-lang="${l}" lang="${l}" aria-pressed="${l===LANG}"><b aria-hidden="true">${I18.LANGS[l].short}</b><span>${I18.LANGS[l].label}</span></button>`).join('')}</div>`;
 return{kind:'more',title:$t('更多'),body:sheetBody('more',lang
  +mCard(d?canRain(d)?mRow('mRain','rain',$t('雨天安排'),'data-rain',{sw:d.rain,sub:d.rain?$t('已打開：{0}',wetSum(d)):$t('打開後，{0}',wetSum(d))}):mRow('mRain','rain',$t('雨天安排'),'disabled',{sub:$t('這天沒有需要換的行程')}):'')
  +mCard(navigator.share?mRow('mShare','share',$t('分享給旅伴'),'data-share',{sub:LK.vlocked?$t('對方第一次打開要輸入網站密碼'):''}):'',mRow('mLink','link',$t('複製連結'),'data-copylink',{val:d?`DAY ${pad(d.idx)}`:''}))
  +mCard(offRow(),mGo('mOffInfo','box',$t('離線內容'),'off',{val:offHas()?mb(offMeta().bytes||0):''}))
  +mCard(mGo('mAi','ai',$t('用 AI 編輯行程'),'ai'),mGo('mDup','dup',$t('做一份自己的行程網站'),'dup'))
  +mCard(easy?mRow('mPush','bell',$t('更新通知'),`data-push="${PUSH.on?'off':'on'}"`,{sw:PUSH.on,sub:PUSH.busy?$t('處理中…'):PUSH.err?esc(PUSH.err):$t('有人改行程時通知這台裝置')}):mGo('mPush','bell',$t('更新通知'),'push'),mGo('mLock','lock',$t('網站密碼'),'lock',{val:LK.locked?$t('已設定'):$t('未設定')}),LK.locked?mGo('mConn','plug',$t('已連線的 AI 與裝置'),'conn',{val:CN.rows?String(CN.rows.filter(r=>r.state==='ok').length):''}):'',mGo('mHist','hist',$t('修改紀錄'),'hist',{val:footTime(data.updated)})))}}
const toolSheet=k=>k==='more'?moreSheet():k==='off'?offSheet():k==='ai'?{kind:k,title:$t('用 AI 編輯行程'),body:sheetBody(k,aiBox())}
 :k==='dup'?{kind:k,title:$t('做一份自己的行程網站'),body:sheetBody(k,dupBox())}
 :k==='push'?{kind:k,title:$t('更新通知'),body:sheetBody(k,pushBox())}
 :k==='lock'?{kind:k,title:$t('網站密碼'),body:sheetBody(k,lockBox())}
 :k==='conn'?{kind:k,title:$t('已連線的 AI 與裝置'),body:sheetBody(k,connBox())}
 :{kind:'hist',title:$t('修改紀錄'),meta:$t('可還原'),body:sheetBody('hist',`<div class="hlist" id="histList"><p class="simple">${$t('載入中…')}</p></div>`)};
const moreBtn=()=>[...document.querySelectorAll('[data-more]')].find(b=>b.offsetParent);
function repaintMore(){const d=$('#ps');if(d&&d.open&&d.dataset.kind==='more')syncSheet()}
// 同一片面板裡換層：進去時焦點放在返回，回來時放回剛才那一列、捲到原來的位置
function intoTool(k){const d=$('#ps'),pp=$('#pp');if(d.open&&d.dataset.kind==='more'){S.moreTop=pp?pp.scrollTop:0;S.sheetBack=true;S.sheetDir='in'}S.sheet=k}
function backToMore(){const k=S.sheet;S.sheetBack=false;S.sheet='more';S.sheetDir='out';renderPanel();const pp=$('#pp'),b=document.querySelector(`#ps .mrow[data-psheet="${k}"]`);if(pp)pp.scrollTop=S.moreTop||0;if(b)b.focus({preventScroll:true})}
let SHEET=null;
// 行前資料的面板：<dialog>，手機是底部面板（可往下拖）、其他寬度是右側抽屜；點背景、Esc 或返回鍵關閉
// 面板會蓋住頁面右上角的編輯按鈕，所以有可編輯內容的面板，標題列也放一顆（同一個狀態）
const ED_KINDS=new Set(['prep','notes','budget']);
// 切換後按鈕列會撐開或收起內容：記住正在看的那一列，切換後留在原來的高度
async function sheetEdit(){const top=()=>$('#ps .psh').getBoundingClientRect().bottom,rows=()=>[...document.querySelectorAll('#ps [data-check]')].filter(x=>x.offsetParent);const a=rows().find(x=>x.getBoundingClientRect().top>=top()),y=a&&a.getBoundingClientRect().top;
 await toggleEdit();const d=$('#ps');if(!d||!d.open)return;if(a){const b=rows().find(x=>x.dataset.check===a.dataset.check),pp=d.querySelector('#pp');if(b&&pp&&pp.scrollTop>0)pp.scrollTop+=b.getBoundingClientRect().top-y}const e=d.querySelector('.psed');if(e)e.focus({preventScroll:true})}
// 把舊內容就地改成新的 HTML：沒變的節點完全不動，畫面才不會閃（整段 innerHTML 重建會讓選中的膠囊、進度條重跑一次轉場）
const mKey=n=>{if(n.nodeType!==1)return null;const d=n.dataset||{};if(n.classList.contains('checkw')){const c=n.querySelector('[data-check]');return c&&'c'+c.dataset.check}const k=d.pg||d.pgjump||d.note||d.psheet;return k?n.nodeName+k:n.id?'#'+n.id:null};
function morph(a,b){
 if(a.nodeType!==1){if(a.nodeValue!==b.nodeValue)a.nodeValue=b.nodeValue;return}
 // 日期列的「目前位置」是捲動時標上去的，新的 HTML 沒有，要留著
 const cur=a.dataset&&a.dataset.pgjump&&a.classList.contains('cur');
 if(cur){b.classList.add('cur');b.setAttribute('aria-current','true')}
 for(const x of [...a.attributes])if(!b.hasAttribute(x.name))a.removeAttribute(x.name);
 for(const x of b.attributes)if(a.getAttribute(x.name)!==x.value)a.setAttribute(x.name,x.value);
 if(a.nodeName==='INPUT'&&a.type==='checkbox')a.checked=b.hasAttribute('checked');
 morphKids(a,b)}
function morphKids(a,b){const old=new Map();for(const n of a.childNodes){const k=mKey(n);if(k)old.set(k,n)}
 let at=a.firstChild;const skip=()=>{while(at===TOAST)at=at.nextSibling};
 for(const n of [...b.childNodes]){skip();const k=mKey(n);let m=k?old.get(k):at&&!mKey(at)?at:null;if(m&&(m.nodeType!==n.nodeType||m.nodeName!==n.nodeName))m=null;
  // 只有一張往後移（例如勾完排到組底）：搬那一張就好，不要把後面每一張都往前搬
  if(m&&at&&m!==at&&at.nextSibling===m){const x=at;at=m;a.appendChild(x)}
  if(m){old.delete(k);if(m===at)at=at.nextSibling;else a.insertBefore(m,at);morph(m,n)}else a.insertBefore(n,at)}
 skip();while(at){const x=at.nextSibling;if(at!==TOAST)at.remove();at=x}}
const toFrag=h=>{const t=document.createElement('template');t.innerHTML=h;return t.content};
function syncSheet(){const d=$('#ps');if(!d||!d.open)return;const tool=TOOL_SHEETS.has(S.sheet);if(tool)SHEET=toolSheet(S.sheet);if((S.day&&!tool)||!SHEET){closeSheet(false,true);return}
 d.classList.toggle('ptool',tool);const dir=S.sheetDir,h0=dir?d.offsetHeight:0;S.sheetDir='';
 if(SHEET.kind==='hist'&&d.dataset.kind==='hist'&&$('#histList'))return;const same=d.dataset.kind===SHEET.kind;d.dataset.kind=SHEET.kind;
 const html=`<div class="psh"><span class="psbar" aria-hidden="true"></span><div class="pshr">${S.sheetBack?`<button type="button" class="psb" data-psback aria-label="${$t('返回')}" title="${$t('更多')}"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button>`:''}<h2 id="psT">${SHEET.title}${SHEET.meta?`<small>${SHEET.meta}</small>`:''}</h2><button type="button" class="psx" data-psclose aria-label="${$t('關閉')}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>${ED_KINDS.has(SHEET.kind)?`<button type="button" class="psed${S.edit?' on':''}" data-psedit><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${S.edit?'<path d="M5 12.5l4.5 4.5L19 7.5"/>':'<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'}</svg><span>${S.edit?$t('完成'):$t('編輯')}</span></button>`:''}</div></div>${SHEET.body}`;if(same&&d.querySelector('.psh'))morphKids(d,toFrag(html));else d.innerHTML=html;placeToast();if(SHEET.kind==='hist')loadHistory();if(SHEET.kind==='conn'&&!same)loadConns();
 if(!dir)return;const pp=$('#pp'),b=d.querySelector('.psb');if(b)b.focus({preventScroll:true});if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 pp.animate([{opacity:0,transform:`translateX(${dir==='in'?28:-28}px)`},{opacity:1,transform:'none'}],{duration:220,easing:'cubic-bezier(.2,.8,.2,1)'});
 const h1=d.offsetHeight;if(h1!==h0)d.animate([{height:h0+'px'},{height:h1+'px'}],{duration:260,easing:'cubic-bezier(.2,.8,.2,1)'})}
function openSheet(push=true){const d=$('#ps');if(!d)return;if(d.open&&d._end)d._end();if(d.open){renderPanel();return}d.classList.remove('closing');d.style.transform='';d.style.transition='';
 d.showModal();renderPanel();const pp=$('#pp');if(pp)pp.scrollTop=0;
 if(push)history.pushState({...(history.state||{}),ps:1},'')}
// 關閉時立刻收起（不等 history.back 的 popstate），自己按的返回用 psSkip 略過那次 popstate
let psSkip=false;
function closeSheet(fromPop=false,instant=false){const d=$('#ps');if(!d||!d.open)return;if(d.classList.contains('closing')){if(instant&&d._end)d._end();return}
 if(!fromPop&&history.state&&history.state.ps){psSkip=true;history.back()}
 const kind=d.dataset.kind;S.sheetBack=false;let fin=false;const end=d._end=()=>{if(fin)return;fin=true;d._end=null;d.close();d.dataset.kind='';d.classList.remove('closing','ptool');d.style.transform='';d.style.transition='';d.innerHTML='';placeToast();if(!S.day)renderPanel();if(TOOL_SHEETS.has(kind)){const b=moreBtn();if(b)b.focus({preventScroll:true})}else if(sideL()&&!S.day){const b=document.querySelector(`.pent[data-psheet="${kind}"]`);if(b)b.focus({preventScroll:true})}};
 if(instant||matchMedia('(prefers-reduced-motion: reduce)').matches){end();return}
 d.classList.add('closing');d.style.transition='transform .24s cubic-bezier(.4,0,1,1)';requestAnimationFrame(()=>{d.style.transform=sideL()?'translateX(100%)':'translateY(100%)'});d.addEventListener('transitionend',end,{once:true});setTimeout(end,320)}
// 待辦的日期跳轉列：在面板內捲到那一組；捲動時標示目前所在的日期
function pgJump(k){const pp=$('#ps[open] #pp')||$('#pp'),g=pp&&pp.querySelector(`.pg[data-pg="${k}"]`);if(!g)return;const nav=pp.querySelector('.pjump'),off=(nav?nav.offsetHeight:0)+8;const gy=g.getBoundingClientRect().top-pp.getBoundingClientRect().top+pp.scrollTop;
 if(pp.scrollHeight>pp.clientHeight+4)pp.scrollTo({top:gy-off,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});else g.scrollIntoView({behavior:'smooth',block:'start'})}
function pgSpy(){document.querySelectorAll('#pp').forEach(pp=>{const nav=pp.querySelector('.pjump');if(!nav||pp._spy)return;pp._spy=1;let raf=0;
 const upd=()=>{raf=0;const lim=pp.getBoundingClientRect().top+nav.offsetHeight+24;let cur=null;pp.querySelectorAll('.pg[data-pg]').forEach(g=>{if(g.getBoundingClientRect().top<=lim)cur=g.dataset.pg});if(pp.scrollTop+pp.clientHeight>=pp.scrollHeight-4){const all=pp.querySelectorAll('.pg[data-pg]');if(all.length)cur=all[all.length-1].dataset.pg}
  nav.querySelectorAll('button').forEach(b=>{const on=b.dataset.pgjump===cur;b.classList.toggle('cur',on);if(on)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current')});const a=nav.querySelector('.cur');if(a&&(a.offsetLeft<nav.scrollLeft||a.offsetLeft+a.offsetWidth>nav.scrollLeft+nav.clientWidth))nav.scrollTo({left:a.offsetLeft-12})};
 pp.addEventListener('scroll',()=>{if(!raf)raf=requestAnimationFrame(upd)},{passive:true});upd()})}
// 封面照片沒換就沿用原本的節點，只更新文字：重建會讓照片重新解碼，那一瞬間按鈕的毛玻璃會透出底色
function keepHero(a){const b=$('#panel .hero');if(!a||!b)return;const ia=a.querySelector('.hero-img'),ib=b.querySelector('.hero-img');if(!ia||!ib||ia.getAttribute('src')!==ib.getAttribute('src')||a.getAttribute('style')!==b.getAttribute('style'))return;
 const keep=n=>n.classList.contains('hero-img')||n.classList.contains('hero-shade');[...a.children].forEach(n=>{if(!keep(n))n.remove()});ia.alt=ib.alt;[...b.children].forEach(n=>{if(!keep(n))a.append(n)});a.classList.remove('anim');b.replaceWith(a)}
// 平板寬度的封面頁：捲過封面照片後，上方浮動按鈕後面墊一條底色，內容才不會跟按鈕疊在一起
function underBar(){const sc=$('#scroll'),h=sc&&sc.querySelector('.hero');document.documentElement.classList.toggle('underbar',layout==='tab'&&!!h&&h.getBoundingClientRect().bottom<90)}
document.addEventListener('scroll',e=>{if(e.target&&e.target.id==='scroll')underBar()},{capture:true,passive:true});
function renderPanel(keepScroll=true){const sc=$('#scroll'),top=keepScroll&&sc?sc.scrollTop:0,pp0=$('#pp'),ppTab=pp0&&(pp0.dataset.tab||pp0.getAttribute('aria-labelledby')),ppTop=pp0?pp0.scrollTop:0;const hero0=S.heroAnim?null:$('#panel .hero');$('#panel').innerHTML=S.day?(day()?panelDay(day()):''):panelCover();S.heroAnim=false;keepHero(hero0);paintLang();syncSheet();if($('#scroll'))$('#scroll').scrollTop=top;const pp1=$('#pp');if(pp1&&keepScroll&&(pp1.dataset.tab||pp1.getAttribute('aria-labelledby'))===ppTab)pp1.scrollTop=ppTop;bindGrab();renderCur();updateStatus();pgSpy();underBar()}
function renderCur(){const d=day(),f=$('#curf');f.innerHTML=curFloat(d);f.hidden=!d||!d.pins.length;const w=$('.sc-wrap');if(w)w.innerHTML=curSheet(d);if(sheetToTop()&&S.snap==='peek'&&!drag)applySnap(false)}
function dayMenuHtml(){const days=data.days.map(d=>`<a href="#d${d.idx}" ${S.day===d.idx?'aria-current="page"':''}><span class="dmn">${pad(d.idx)}</span><span class="dmt"><b>${esc(d.date)}</b><small>${esc(d.title)}</small></span></a>`).join('');return `<a href="#prep" ${S.day===0?'aria-current="page"':''}><span class="dmn">✦</span><span class="dmt"><b>${$t('封面・行前資料')}</b><small>${$t('{0} · 待辦與預訂',esc((data.trip||{}).title||$t('旅程總覽')))}</small></span></a><div class="dsep"></div>`+days}
function setDayMenu(open){const menu=$('#dmenu'),btn=$('#mlabel');if(!menu||!btn)return;menu.hidden=!open;btn.setAttribute('aria-expanded',String(open));if(open)closeSearch()}
function dayOverflow(center){const n=$('#days');if(!n)return;
 if(center){const c=n.querySelector('[aria-current=page]');if(c){const prev=n.style.scrollBehavior;n.style.scrollBehavior='auto';n.scrollLeft=c.offsetLeft-(n.clientWidth-c.offsetWidth)/2;n.style.scrollBehavior=prev}}
 const max=n.scrollWidth-n.clientWidth,x=n.scrollLeft,L=x>4,R=x<max-4;
 n.classList.toggle('fade-l',L);n.classList.toggle('fade-r',R);
 $('#dscrL').hidden=!L;$('#dscrR').hidden=!R;}
function renderChrome(){
 $('#days').innerHTML=`<a href="#prep" class="cvtab" ${S.day===0?'aria-current="page"':''}><span class="dn">✦</span><span class="dd">${$t('封面・行前')}</span></a><i class="dsep2" aria-hidden="true"></i>`+data.days.map(d=>`<a href="#d${d.idx}" ${S.day===d.idx?'aria-current="page"':''}><span class="dn">${pad(d.idx)}</span><span class="dd">${esc(d.date)}</span></a>`).join('')+'';
 dayOverflow(true);requestAnimationFrame(()=>dayOverflow(true));
 const d=day();$('#mlabel').innerHTML=d?`<small>DAY ${pad(d.idx)} / ${pad(N())}</small><b>${esc(d.date)}<i aria-hidden="true"></i></b>`:`<small>OVERVIEW</small><b>${$t('封面・行前')}<i aria-hidden="true"></i></b>`;
 $('#mlabel').setAttribute('aria-label',d?`${$t('選擇日期，目前第 {0} 天，{1}',d.idx,d.date)}`:$t('選擇日期，目前為行前資料'));
 $('#dmenu').innerHTML=dayMenuHtml();
 $('#mprev').disabled=S.day===0;$('#mnext').disabled=S.day===N();
 document.documentElement.classList.toggle('cover',S.day===0);
 $('#panel').hidden=layout==='desk'&&!S.panel&&S.day!==0;
 const tp=$('#togglePanel');tp.setAttribute('aria-expanded',S.panel);tp.setAttribute('aria-label',S.panel?$t('收合行程清單'):$t('顯示行程清單'));$('#tpFill').setAttribute('fill',S.panel?'var(--soft)':'none');
 ['#editT','#editM'].forEach(s=>{const b=$(s);if(b)b.setAttribute('aria-pressed',S.edit)});
 document.documentElement.classList.toggle('editing',S.edit);
 const tt=data.trip||{};document.title=d?`${$t('D{0} {1}｜{2}',d.idx,plain(d.title),plain(tt.title))}`:[plain(tt.travelers),plain(tt.title)].filter(Boolean).join($t('｜'))||$t('旅行行程');
 const br=$('.brand');if(br){const y=[tt.start_date,tt.end_date].filter(Boolean).map(s=>String(s).slice(0,4)).filter((v,i,a)=>a.indexOf(v)===i).join(' — ');
  br.querySelector('b').textContent=plain(tt.travelers)||plain(tt.title)||$t('旅行行程');br.querySelector('small').textContent=[String(plain(tt.destination)||'').split(',')[0].toUpperCase(),y].filter(Boolean).join(' · ')}
}
function updateStatus(){if(synced)lsSet('bali-synced',+synced);const el=$('#sync');if(!el)return;el.textContent=!sb?$t('未連線到資料庫，顯示內建版本'):online?(synced?'':$t('同步中…')):+lsGet('bali-synced')?$t('離線中：顯示 {0} 同步的內容，暫時無法編輯',fmtTime(+lsGet('bali-synced'))):$t('離線中：顯示上次同步的內容，暫時無法編輯')}
function setSheet(h,anim=true){const p=$('#panel'),R=document.documentElement;p.classList.toggle('anim',anim);p.classList.toggle('compact-peek',sheetToTop()&&S.snap==='peek'&&!drag&&!!p.querySelector('.sc-wrap .sc'));R.style.setProperty('--sheet',h+'px');const o=topFade(h);R.classList.toggle('sheetanim',anim);R.style.setProperty('--topo',o.toFixed(3));R.classList.toggle('topoff',o<.35);R.classList.toggle('topgone',o<.01);document.documentElement.classList.toggle('sheethigh',layout!=='desk'&&h>innerHeight-220);$('#mapbtn').classList.toggle('show',layout!=='desk'&&S.snap==='full'&&!drag)}
function applySnap(anim=true){if(layout==='desk'){document.documentElement.style.setProperty('--sheet','0px');document.documentElement.style.setProperty('--topo','1');document.documentElement.classList.remove('topoff','topgone');$('#mapbtn').classList.remove('show');return}setSheet(snapH(S.snap),anim);const h=$('#handle');if(h)h.setAttribute('aria-label',S.snap==='full'?$t('收合行程清單'):$t('展開行程清單'))}
function goSnap(k){S.snap=k;applySnap();if(k!=='full')setTimeout(()=>focusMap(false),260)}

/* ---------- map ---------- */
function insets(){const sat=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sat'))||0;if(layout==='desk')return{tl:[50,80],br:[50,S.day&&day()&&day().pins.length?200:50]};const sh=S.snap==='full'?snapH('half'):snapH(S.snap);return{tl:[30,Math.round(90+sat)],br:[30,sh+24]}}
// 底圖依主題（themes.js MAP_BASES）：底圖層 → 染色層 → 地名層 → 路線與標記
let tileSet={base:['https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'],labels:'',max:19},mapLayers=[],mapLayerKey='';
function setMapLayers(){if(!map||!window.TRIP_THEMES||!curTheme)return;const m=curTheme.map,ts=TRIP_THEMES.tileLayers(m),key=JSON.stringify(ts);
 const tint=map.getPane('tint');tint.firstChild.style.cssText=m.tint&&m.tint_strength?`background:${m.tint};opacity:${m.tint_strength/100}`:'display:none';
 const lp=map.getPane('labels');lp.style.opacity=m.label_opacity/100;lp.style.filter=m.label_warmth?`sepia(${m.label_warmth}%) saturate(${100+m.label_warmth*1.6}%) brightness(${100-m.label_warmth*.12}%)`:'none';
 if(key===mapLayerKey)return;mapLayerKey=key;tileSet=ts;mapLayers.forEach(l=>map.removeLayer(l));
 mapLayers=ts.base.map(u=>smartTiles(u,{maxZoom:19,maxNativeZoom:ts.max,attribution:'Tiles &copy; Esri'}).addTo(map));
 if(ts.labels)mapLayers.push(smartTiles(ts.labels,{pane:'labels',maxZoom:19,maxNativeZoom:ts.max}).addTo(map))}
/* 圖磚：放大到哪一層就載入那一層；那個地點沒有更細的資料（Esri 的「Map data not yet available」灰圖）
   或離線時沒下載到，就拿上一層（再上一層…）對應的那一塊放大補上，不會出現灰圖或空白 */
const PH_LEN=2521,PH_SHA='9eafd300d61393184a4abc1d458564cfd1cd9b6f9c4e9c74687045c0a0e5b858',tileMem=new Map();
// 讀不到內容時（例如舊版離線下載存的圖磚）改用一般圖片載入：仍可顯示，只是無法辨識灰圖
const imgTile=url=>new Promise(res=>{const i=new Image();i.onload=()=>res(i.naturalWidth>1?i:null);i.onerror=()=>res(null);i.src=url});
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
/* 離線地圖：沒有網路（或圖磚伺服器連不上）而且存過離線資料時，整張地圖改用自己畫的（offline-map.mjs），不跟零星的舊圖磚混在一起 */
const VM={D:null,p:null,mod:null,on:false,dead:0};
const vmLoad=()=>VM.D?Promise.resolve(VM.D):VM.p||(VM.p=(async()=>{const c=await caches.open(OFFC),r=await c.match(mapKey());if(!r)return null;VM.mod=await import('./offline-map.mjs');const buf=await new Response((await r.blob()).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();return VM.D=VM.mod.decode(buf)})().catch(e=>{console.error(e);return null}).finally(()=>{VM.p=null}));
const VM_ATTR='&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>, <a href="https://overturemaps.org" target="_blank" rel="noopener">Overture Maps</a>';
async function vmCheck(){if(!map||!window.caches)return;const want=!navigator.onLine||!!VM.dead,on=want&&!!await vmLoad();if(on===VM.on)return;VM.on=on;const a=map.attributionControl,e=mapLayers.filter(l=>l.options.attribution);if(on){a.addAttribution(VM_ATTR);e.forEach(l=>a.removeAttribution(l.options.attribution))}else{a.removeAttribution(VM_ATTR);e.forEach(l=>a.addAttribution(l.options.attribution))}map.getContainer().classList.toggle('vmap',on);if(map._loaded)mapLayers.forEach(l=>l.redraw())} // 還沒定位（停在封面）時不用重畫，打開某一天才會畫
const vmDead=()=>{if(!VM.dead){VM.dead=Date.now();vmCheck()}};
function tileBits(url){let p=tileMem.get(url);if(p){tileMem.delete(url);tileMem.set(url,p);return p}
 let miss=false;
 p=(async()=>{try{const r=await Promise.race([fetch(url,{mode:'cors'}),wait(8000).then(()=>{throw new Error('timeout')})]);if(!r.ok){miss=r.status>=500;return null}const b=await r.blob();
  if(b.size<200){miss=true;vmDead();return null} // 離線又沒存過這一塊：service worker 回 1×1 空白
  if(b.size===PH_LEN&&window.crypto&&crypto.subtle&&hex(await crypto.subtle.digest('SHA-256',await b.arrayBuffer()))===PH_SHA)return null; // 這裡沒有這麼細的資料
  return await createImageBitmap(b)}catch(e){miss=true;vmDead();return imgTile(url)}})();
 tileMem.set(url,p);p.then(()=>{if(miss)tileMem.delete(url)}); // 網路問題不記住，恢復連線後會重抓
 if(tileMem.size>400)tileMem.delete(tileMem.keys().next().value);
 return p}
let SmartCls=null;const smartTiles=(u,o)=>new (SmartCls=SmartCls||L.TileLayer.extend({
 createTile(c,done){const S=this.getTileSize(),r=Math.min(2,Math.ceil(window.devicePixelRatio||1)),cv=document.createElement('canvas');cv.width=S.x*r;cv.height=S.y*r;
  const url=(z,x,y)=>this._url.replace('{z}',z).replace('{x}',x).replace('{y}',y);
  (async()=>{if(VM.on&&VM.D){await wait(0);if(!this.options.pane||this.options.pane==='tilePane')VM.mod.drawTile(VM.D,cv.getContext('2d'),c.z,c.x,c.y,S.x,r);done(null,cv);return} // wait(0)：Leaflet 要先登記這塊圖磚，done 才算數
   for(let dz=0;dz<=8&&c.z-dz>=0;dz++){const k=2**dz,bm=await tileBits(url(c.z-dz,Math.floor(c.x/k),Math.floor(c.y/k)));if(!bm)continue;
    const w=(bm.naturalWidth||bm.width)/k,ctx=cv.getContext('2d');ctx.imageSmoothingQuality='high';ctx.drawImage(bm,(c.x%k)*w,(c.y%k)*w,w,w,0,0,cv.width,cv.height);break}
   done(null,cv)})();
  return cv}}))(u,o);
function initMap(){if(typeof L==='undefined'){$('#map').innerHTML=`<p style="padding:90px 24px;text-align:center;color:var(--muted)">${$t('互動地圖暫時無法載入，請使用各項目的 Google 地圖連結。')}</p>`;return}
 map=L.map('map',{zoomControl:false,attributionControl:true,scrollWheelZoom:true,zoomSnap:.5});
 map.createPane('tint').style.zIndex=250;map.getPane('tint').innerHTML='<div class="map-tint"></div>';map.createPane('labels').style.zIndex=260;map.getPane('labels').style.pointerEvents='none';
 setMapLayers();
 map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
 overlay=L.layerGroup().addTo(map);
 map.on('click',e=>{if(S.picking){const cb=S.picking;endPick();cb([+e.latlng.lat.toFixed(6),+e.latlng.lng.toFixed(6)])}else if(S.sel&&S.day)deselect()})}
function pinIcon(html,cls){return L.divIcon({className:'pinw',html:`<div class="pin ${cls}">${html}</div>`,iconSize:[0,0],iconAnchor:[0,0]})}
function drawMap(){if(!map)return;map.invalidateSize(false);overlay.clearLayers();markers={};const d=day();
 if(!d&&S.day===0)return;
 if(!d){const ps=[];data.days.forEach(dd=>dd.pins.forEach(x=>{ps.push(x);const m=L.marker(x.pt.latlng,{icon:pinIcon('D'+dd.idx,'daypin'),keyboard:true,title:`D${dd.idx} ${x.pt.name}`}).addTo(overlay);m.bindTooltip(`<b>D${dd.idx} · ${esc(x.pt.name)}</b><br>${esc(x.pt.time)}`,{direction:'top',offset:[0,-16],className:'map-tip'});m.on('click',()=>{location.hash='d'+dd.idx;setTimeout(()=>select(x.id,{open:true,scroll:true,pan:true}),60)})}));if(ps.length)fitAll();return}
 ROUTE.legs={};ROUTE.split=false;ROUTE.arc=[];if(d.routeGeometry)drawRoute(d.routeGeometry);
 else if(d.pins.length>1)L.polyline(d.pins.flatMap((x,i)=>{const p=i&&d.pins[i-1].pt.latlng,q=x.pt.latlng;if(!i||!isArc(x.pt.mode,p,q))return[q];const c=arcPts(p,q);ROUTE.arc.push(...c);return c}),{color:cv('--gold'),weight:3,dashArray:'6 8',opacity:.9,interactive:false}).addTo(overlay);
 d.pins.forEach(x=>{if(x.pt.key==='batur')L.circle(x.pt.latlng,{radius:1500,color:cv('--gold'),weight:1,fillOpacity:.07,dashArray:'5 6',interactive:false}).addTo(overlay)});
 // 同一個地點的站（例如起點和終點都是住宿）合成一個標記，標成「1·5」，不然後面的號碼會蓋住前面的
 const groups=[];d.pins.forEach(x=>{const g=groups.find(g=>L.latLng(g[0].pt.latlng).distanceTo(x.pt.latlng)<40);g?g.push(x):groups.push([x])});
 groups.forEach(g=>{const x=g[0],multi=g.length>1;
  const m=L.marker(x.pt.latlng,{icon:pinIcon(g.map(y=>y.n).join('·')+(g.some(y=>y.alt)?`<i class="pbk">${UMB}</i>`:''),multi?'multi':''),keyboard:true,draggable:S.edit&&canEdit(),title:g.map(y=>`${$t('第 {0} 站：{1}',y.n,y.ttl)}`).join($t('；'))}).addTo(overlay);
  m.bindTooltip(multi?g.map(y=>`${y.alt?BKL()+' ':''}<b>${y.n} · ${esc(y.pt.name)}</b> ${esc(y.pt.time)}`).join('<br>')+(S.edit?`<br><small>${$t('拖動會一起移動這幾站')}</small>`:''):`${x.alt?BKL()+'<br>':''}<b>${esc(x.pt.name)}</b><br>${esc(x.pt.time)}${S.edit?`<br><small>${$t('拖動可移動位置')}</small>`:''}`,{direction:'top',offset:[0,-22],className:'map-tip'});
  // 合併的標記：再點一次換到下一站
  m.on('click',()=>{const i=g.findIndex(y=>y.id===S.sel);if(i===g.length-1)return deselect();select(g[i+1].id,{open:true,scroll:true,pan:false})});
  m.on('dragend',()=>{const p=m.getLatLng(),ll=[+p.lat.toFixed(6),+p.lng.toFixed(6)];g.forEach(y=>moveItemTo(y,ll))});
  g.forEach(y=>markers[y.id]=m)});
 fitDay();updatePins()}
// 開車：沿道路實線；步行：沿步行路線的主色圓點；搭船：長虛線；搭飛機：點線；算不出路線（straight）：短虛線
const MODE_STYLE={car:null,walk:{dashArray:'0.1 10.5',weight:5.5,lineCap:'round',tone:'--green'},boat:{dashArray:'12 9',weight:3},plane:{dashArray:'2 9',weight:3.5,lineCap:'round'},straight:{dashArray:'6 8',weight:3}};
// 步行路線的資料來源標示（字要短，手機一行放得下）：步行伺服器（FOSSGIS）的使用規定要求標 OpenStreetMap，並附「修正地圖」連結；有畫步行路線時才出現
const walkAttr=()=>`&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> · <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">${$t('修正地圖')}</a>`;
const MODE_NAME={car:'開車',walk:'步行',boat:'搭船',plane:'搭飛機',straight:'示意路線（查無道路）'};
// 不沿道路走的路線（飛機、船、跨海或很遠又查不到道路）畫成弧線。一律往行進方向的右邊彎，去程和回程各走一邊，不會疊在一起
const FAR_M=20000,ARC=.3;
const isArc=(m,a,b)=>m==='plane'||m==='boat'||L.latLng(a).distanceTo(b)>FAR_M;
function arcPts(a,b){const P=L.CRS.EPSG3857,A=P.project(L.latLng(a)),B=P.project(L.latLng(b)),x=(A.x+B.x)/2+(B.y-A.y)*ARC,y=(A.y+B.y)/2-(B.x-A.x)*ARC,n=96,out=[];
 for(let i=0;i<=n;i++){const t=i/n,u=1-t,q=P.unproject(L.point(u*u*A.x+2*u*t*x+t*t*B.x,u*u*A.y+2*u*t*y+t*t*B.y));out.push([q.lat,q.lng])}return out}
// 資料庫存的是起點到終點的直線，畫的時候才換成弧線，已經存在手機裡的行程也適用
function arcFeature(f){const m=f.properties&&f.properties.mode,c=f.geometry&&f.geometry.type==='LineString'?f.geometry.coordinates:[];if(!m||m==='car'||m==='walk'||c.length!==2)return f;
 const[a,b]=c.map(p=>[p[1],p[0]]);if(!isArc(m,a,b))return f;const pts=arcPts(a,b);ROUTE.arc.push(...pts);return{...f,geometry:{type:'LineString',coordinates:pts.map(p=>[p[1],p[0]])}}}
// ROUTE.legs[k]：第 k 段（第 k+1 站到第 k+2 站）的圖層；舊資料沒有 leg 編號時 split=false，整條一起亮
const ROUTE={legs:{},split:false,arc:[]};
function drawRoute(g){const feats=g.type==='FeatureCollection'?g.features:[{type:'Feature',properties:{mode:'car'},geometry:g}];
 ROUTE.legs={};ROUTE.split=feats.length>0&&feats.every(f=>f.properties&&Number.isInteger(f.properties.leg));
 const add=(f,style,op,tip,attribution)=>{const l=L.geoJSON(f,{style:{...style,opacity:op},interactive:!!tip,attribution});if(tip)l.bindTooltip(tip,{sticky:true,className:'map-tip'});l.addTo(overlay);const k=ROUTE.split?f.properties.leg:-1;(ROUTE.legs[k]=ROUTE.legs[k]||[]).push({l,op})};
 feats.map(arcFeature).forEach(f=>{const m=(f.properties&&f.properties.mode)||'car',st=m in MODE_STYLE?MODE_STYLE[m]:MODE_STYLE.straight;
  // 路線要跟底圖道路分得開：白色光暈 → 深色描邊 → 強調色主線
  const R={lineJoin:'round',lineCap:'round',interactive:false};
  if(!st){add(f,{...R,color:cv('--paper'),weight:12},.9);add(f,{...R,color:cv('--brown'),weight:7.5},1);add(f,{...R,color:cv('--gold'),weight:4.5},1)}
  else{const{tone,...sty}=st;add(f,{...R,color:cv('--paper'),weight:st.weight+7},.85);add(f,{color:cv(tone||'--gold'),...sty,weight:st.weight+1.5,lineCap:st.lineCap||'butt'},1,$t(MODE_NAME[m]),m==='walk'?walkAttr():undefined)}})}
// 選到某站：亮它到下一站那段（最後一站亮抵達那段）；選到交通等沒有位置的項目：亮它所在的那段；沒選：整條都亮
function activeLeg(d){if(!d||!S.sel||d.pins.length<2)return -1;const n=d.pins.length,p=d.pins.findIndex(x=>x.id===S.sel);
 if(p>=0)return p<n-1?p:p-1;
 let last=-1;for(const x of d.items){if(x.id===S.sel)break;const i=d.pins.indexOf(x);if(i>=0)last=i}
 return last>=0&&last<n-1?last:-1}
function styleRoute(){const k=ROUTE.split?activeLeg(day()):-1;
 Object.entries(ROUTE.legs).forEach(([leg,ls])=>{const on=k<0||+leg===k;ls.forEach(({l,op})=>l.setStyle({opacity:on?op:op*.25}))});
 if(k>=0&&ROUTE.legs[k])ROUTE.legs[k].forEach(({l})=>l.bringToFront())}
function routeCoords(g){if(!g)return[];const fs=g.type==='FeatureCollection'?g.features.map(f=>f.geometry):[g];return fs.flatMap(x=>x.coordinates.map(c=>[c[1],c[0]]))}
function updatePins(){const d=day();if(!d)return;const st=new Map();d.pins.forEach(x=>{const m=markers[x.id];if(!m)return;const o=st.get(m)||{sel:false};o.sel=o.sel||x.id===S.sel;st.set(m,o)});st.forEach((o,m)=>{const el=m.getElement();if(!el)return;const p=el.firstChild;p.classList.toggle('sel',o.sel);el.classList.toggle('on',o.sel)});styleRoute()}
function fitDay(){const d=day();if(!map||!d)return fitAll();const ps=d.pins.map(x=>x.pt.latlng),i=insets();if(ps.length>1)map.fitBounds(L.latLngBounds([...ps,...ROUTE.arc]),{paddingTopLeft:i.tl,paddingBottomRight:i.br,maxZoom:14});else if(ps.length)map.setView(ps[0],14);else map.setView([-8.55,115.2],10)}
function fitAll(){if(!map)return;const ps=data.days.flatMap(d=>d.pins.map(x=>x.pt.latlng)),i=insets();if(ps.length)map.fitBounds(L.latLngBounds(ps),{paddingTopLeft:i.tl,paddingBottomRight:i.br});else map.setView([-8.55,115.2],10)}
// 選站時把「這站到下一站」那段整段放進畫面：已經完整可見、而且夠大就不動；否則縮放到剛好看得見
function focusLeg(){const d=day(),k=ROUTE.split?activeLeg(d):-1;if(!map||k<0||!ROUTE.legs[k])return false;
 let b=null;ROUTE.legs[k].forEach(({l})=>{const lb=l.getBounds();if(lb.isValid())b=b?b.extend(lb):L.latLngBounds(lb.getSouthWest(),lb.getNorthEast())});
 const x=d.pins.find(x=>x.id===S.sel);if(x){b=b||L.latLngBounds(x.pt.latlng,x.pt.latlng);b.extend(x.pt.latlng)}
 if(!b||!b.isValid()||b.getNorthEast().equals(b.getSouthWest()))return false;
 const i=insets(),sz=map.getSize(),ne=map.latLngToContainerPoint(b.getNorthEast()),sw=map.latLngToContainerPoint(b.getSouthWest());
 const inView=sw.x>=i.tl[0]&&ne.y>=i.tl[1]&&ne.x<=sz.x-i.br[0]&&sw.y<=sz.y-i.br[1],span=Math.max(ne.x-sw.x,sw.y-ne.y);
 if(inView&&span>=Math.max(160,.3*Math.min(sz.x-i.tl[0]-i.br[0],sz.y-i.tl[1]-i.br[1])))return true;
 map.fitBounds(b,{paddingTopLeft:[i.tl[0]+30,i.tl[1]+30],paddingBottomRight:[i.br[0]+30,i.br[1]+30],maxZoom:17,animate:!matchMedia('(prefers-reduced-motion:reduce)').matches});return true}
function focusMap(zoom){const d=day();if(!map||!d)return;const x=d.pins.find(x=>x.id===S.sel);if(!x)return fitDay();const i=insets();if(zoom&&map.getZoom()<14)map.setView(x.pt.latlng,15);map.panInside(x.pt.latlng,{paddingTopLeft:i.tl,paddingBottomRight:i.br})}

/* ---------- actions ---------- */
function deselect(){const id=S.sel;if(!id)return;S.sel=null;S.open.delete(id);renderPanel();updatePins()}
// 只捲動清單本身（#scroll）。scrollIntoView 會連整個頁面一起捲，iOS 版面會整個往上移、上方按鈕跑出畫面
function scrollInList(el,block){const sc=$('#scroll');if(!el)return;const smooth=!matchMedia('(prefers-reduced-motion:reduce)').matches;
 if(!sc||!sc.contains(el)){el.scrollIntoView({behavior:smooth?'smooth':'auto',block});return}
 const r=el.getBoundingClientRect(),c=sc.getBoundingClientRect(),top=c.top+Math.max(12,parseFloat(getComputedStyle(el).scrollMarginTop)||0),bottom=Math.min(c.bottom,innerHeight)-12;let dy=0;
 if(block==='start')dy=r.top-top;else if(r.top<top)dy=r.top-top;else if(r.bottom>bottom)dy=Math.min(r.bottom-bottom,r.top-top);
 if(dy)sc.scrollTo({top:sc.scrollTop+dy,behavior:smooth?'smooth':'auto'});
 if(document.scrollingElement.scrollTop)document.scrollingElement.scrollTop=0}
function select(id,{open=false,toggle=false,scroll=false,pan=true}={}){const d=day();if(!d)return;const x=d.items.find(x=>x.id===id);if(!x)return;if(toggle&&S.sel===id)return deselect();S.sel=id;if(toggle||open)S.open.add(id);renderPanel();updatePins();if(!focusLeg()&&pan&&x.pt)focusMap(false);if(scroll){const r=document.getElementById('r-'+id);if(r)scrollInList(r.classList.contains('tleg')?r:r.querySelector('.card'),'nearest')}}
function step(k){const d=day();if(!d||!d.pins.length)return;
 const keepFocus=document.activeElement?.matches('.sc-wrap [data-step]');
 const i=curIdx(d),j=S.sel?(i+k+d.pins.length)%d.pins.length:k>0?0:d.pins.length-1,x=d.pins[j];
 select(x.id,{open:true,scroll:true,pan:true});
 const status=$('#brief-status');if(status)status.textContent=`${$t('第 {0}／{1} 站：{2}',j+1,d.pins.length,x.ttl)}`;
 if(keepFocus)document.querySelector(`.sc-wrap [data-step="${k}"], .sc-wrap .sc-go`)?.focus({preventScroll:true})
}
function route(){const h=decodeURIComponent(location.hash.slice(1));let n,itemId=null;
 const PSH={todo:'prep',notes:'notes',budget:'budget'};
 if(h==='prep'||h==='prepList'||PSH[h])n=0;
 else if(!h)n=landingDay();
 else{const it=findItem(h);if(it){n=it.day.idx;itemId=it.id}else{n=Number((h.match(/^d(\d+)$/)||[])[1]);if(!(n>=1&&n<=N()))n=0}}
 const changed=n!==S.day||!S._init;S._init=true;
 if(changed){S.day=n;S.heroAnim=n===0;S.open=new Set();S.all=false;S.sel=null;S.snap=defSnap()}
 const swap=itemId&&showItem(findItem(itemId));if(itemId){S.sel=itemId;S.open.add(itemId)}
 renderChrome();renderPanel(false);applySnap(false);if(changed||swap)drawMap();else{updatePins();focusMap(false)}
 if(itemId)setTimeout(()=>select(S.sel,{scroll:true}),50);closeSearch();setDayMenu(false);
 if(PSH[h]){S.ptab=S.sheet=PSH[h];setTimeout(()=>openSheet(false),60)}}
// 快取裡還沒有的項目／天數（例如 AI 剛新增的連結），同步後重新導向
function reroute(){const h=decodeURIComponent(location.hash.slice(1));if(!h){const n=landingDay();if(n!==S.day)route();return}if(['prep','todo','notes','budget'].includes(h))return;const it=findItem(h);if(it){if(it.day.idx!==S.day||S.sel!==it.id)route();return}const n=Number((h.match(/^d(\d+)$/)||[])[1]);if(n>=1&&n<=N()&&n!==S.day)route()}
// 直接打開某一項（連結、搜尋）但目前的行程裡沒有它：雨備就打開雨天安排，被雨備取代的就改回原行程
function showItem(x){const d=x&&x.day;if(!d||d.items.includes(x))return false;setRain(d,x.alt);return d.items.includes(x)}
function rain(on){const d=day();if(!d||!canRain(d))return;const x=S.sel&&findItem(S.sel);setRain(d,typeof on==='boolean'?on:!d.rain);
 // 選著的那一站被換掉時，改選取代它的那一站
 if(x&&!d.items.includes(x)){const y=x.alt?x.orig:d.items.find(y=>y.alt&&y.orig===x);if(y&&S.open.delete(x.id))S.open.add(y.id);S.sel=y?y.id:null}
 // 網址還停在某一項時改成這一天，資料同步後才不會又被帶回去
 if(findItem(decodeURIComponent(location.hash.slice(1))))history.replaceState(history.state,'','#d'+d.idx);
 renderChrome();renderPanel();drawMap();if(S.sel)focusLeg()}

/* ---------- sheet drag ---------- */
function bindGrab(){const g=$('#grab');if(!g)return;g.onpointerdown=e=>{if(layout==='desk'||(e.button!==undefined&&e.button!==0))return;const startY=e.clientY,startH=snapH(S.snap),from=S.snap;drag={moved:false};
 const mv=ev=>{const dy=startY-ev.clientY;if(Math.abs(dy)>6)drag.moved=true;if(drag.moved)setSheet(clampSheet(startH+dy),false)};
 const up=ev=>{removeEventListener('pointermove',mv);removeEventListener('pointerup',up);removeEventListener('pointercancel',up);const moved=drag&&drag.moved;drag=null;if(!moved){applySnap();return}g.dataset.dragged='1';settleSheet(startH+(startY-ev.clientY),from,startY-ev.clientY)};
 addEventListener('pointermove',mv);addEventListener('pointerup',up);addEventListener('pointercancel',up)};
 $('#handle').onclick=()=>{if(g.dataset.dragged){delete g.dataset.dragged;return}goSnap({peek:'half',half:'full',full:'peek'}[S.snap])};
 const sc=$('#scroll');if(!sc||layout==='desk')return;
 if(S.day){
  const updateFade=()=>{const depth=Math.min(28,Math.max(0,sc.scrollTop));sc.style.setProperty('--brief-fade-depth',`${depth}px`);sc.classList.toggle('brief-scrolled',depth>0)};
  updateFade();sc.addEventListener('scroll',updateFade,{passive:true});
 }
 let st=null;
 sc.addEventListener('touchstart',e=>{if(e.touches.length!==1)return;st={y:e.touches[0].clientY,h:snapH(S.snap),from:S.snap,on:false}},{passive:true});
 sc.addEventListener('touchmove',e=>{if(!st||e.touches.length!==1)return;const dy=st.y-e.touches[0].clientY;if(!st.on){if(sc.scrollTop>1){st=null;return}if(dy<-10)st.on=true;else if(dy>8){st=null;return}else return}if(sc.scrollTop>1){st=null;return}e.preventDefault();drag={moved:true};setSheet(clampSheet(st.h+dy),false)},{passive:false});
 sc.addEventListener('touchend',e=>{if(!st)return;const on=st.on,dy=st.y-(e.changedTouches[0]?e.changedTouches[0].clientY:st.y),h=st.h+dy,from=st.from;st=null;drag=null;if(on)settleSheet(h,from,dy)});
 sc.addEventListener('touchcancel',()=>{if(st&&st.on)applySnap();st=null;drag=null})}

/* ---------- 目前這站卡片：左右滑動切換上下一站 ---------- */
// 手機/平板：在面板頂端的目前這站卡片上左右滑，向左＝下一站、向右＝上一站，跟按 ‹ › 一樣會帶動地圖。
// 只有明確的水平滑動才算（先移動 10px 再判斷方向），直向手勢照舊留給面板拖曳和清單捲動。
function bindCardSwipe(){let g=null,eatUntil=0;const R=document.documentElement,still=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const back=c=>{c.style.transition='transform .22s ease,opacity .22s ease';c.style.transform='';c.style.opacity='';setTimeout(()=>{c.style.transition=''},240)};
document.addEventListener('pointerdown',e=>{if(!R.classList.contains('touch')||(e.button!==undefined&&e.button>0))return;const c=e.target.closest('.sc-wrap .sc'),d=day();if(!c||!d||d.pins.length<2)return;g={c,id:e.pointerId,x:e.clientX,y:e.clientY,t:e.timeStamp,dir:0,dx:0}});
document.addEventListener('pointermove',e=>{if(!g||e.pointerId!==g.id)return;const dx=e.clientX-g.x,dy=e.clientY-g.y;if(!g.dir){if(Math.hypot(dx,dy)<10)return;if(Math.abs(dx)<Math.abs(dy)*1.3){g=null;return}g.dir=1;try{g.c.setPointerCapture(g.id)}catch(_){}g.c.style.transition='none'}g.dx=dx;g.c.style.transform=`translateX(${dx}px)`;g.c.style.opacity=String(Math.max(.35,1-Math.abs(dx)/(g.c.offsetWidth*1.1)))},{passive:true});
const end=e=>{if(!g||e.pointerId!==g.id)return;const s=g;g=null;if(!s.dir)return;eatUntil=performance.now()+400;const dx=s.dx,v=Math.abs(dx)/Math.max(1,e.timeStamp-s.t);
if(e.type==='pointercancel'||!(Math.abs(dx)>60||(Math.abs(dx)>25&&v>.45)))return back(s.c);
const k=dx<0?1:-1,w=s.c.offsetWidth;if(still()){s.c.style.transform='';s.c.style.opacity='';step(k);return}
s.c.style.transition='transform .16s ease-in,opacity .16s ease-in';s.c.style.transform=`translateX(${dx<0?-w:w}px)`;s.c.style.opacity='0';
setTimeout(()=>{step(k);const n=document.querySelector('.sc-wrap .sc');if(!n)return;n.style.transition='none';n.style.transform=`translateX(${dx<0?w*.45:-w*.45}px)`;n.style.opacity='0';void n.offsetWidth;n.style.transition='transform .24s cubic-bezier(.2,.8,.2,1),opacity .2s ease-out';n.style.transform='';n.style.opacity='';setTimeout(()=>{n.style.transition=''},260)},160)};
document.addEventListener('pointerup',end);document.addEventListener('pointercancel',end);
// 滑完放手時不要順便觸發卡片上的按鈕
document.addEventListener('click',e=>{if(performance.now()<eatUntil&&e.target.closest('.sc-wrap')){e.stopPropagation();e.preventDefault()}},true)}
bindCardSwipe();

/* ---------- search ---------- */
function doSearch(inp,box){const q=inp.value.trim().toLowerCase();if(!q){box.classList.remove('show');return}const hits=[];data.days.forEach(d=>d.all.forEach(x=>{const at=f=>{let t=f(x),p=t.toLowerCase().indexOf(q);if(p<0&&!isSrc()){t=f(x.row);p=t.toLowerCase().indexOf(q)}return p<0?null:t.slice(Math.max(0,p-15),p+80)};
 // 只有雨天文字符合的，標「雨天」，點了會打開那天的雨天安排
 let snip=at(o=>plain([o.title,o.note,...(o.food||[]),...(o.booking||[]),...(o.extra||[])].join(' '))),wet=x.alt;if(snip==null){snip=at(o=>plain((o.rain||[]).join(' ')));wet=snip!=null}
 if(snip!=null)hits.push({d,x,snip,wet})}));
 box.innerHTML=hits.length?hits.slice(0,20).map(h=>`<button data-go="${esc(h.x.id)}"${h.wet?' data-wet':''}>D${h.d.idx} · ${esc(h.x.ttl0)}${h.x.alt?BKL():h.wet?`<span class="tag wet">${UMB}${$t('雨天安排')}</span>`:''}<small>${esc(h.snip)}…</small></button>`).join(''):`<div class="empty">${$t('沒有符合的項目；可試「按摩」「雞翅」或店名。')}</div>`;box.classList.add('show')}
function closeSearch(){$$('.results').forEach(r=>r.classList.remove('show'));$('#q').value='';$('#mq').value='';S.search=false;$('#msearch').classList.remove('show');$('#msBtn').setAttribute('aria-expanded','false')}
$('#q').oninput=()=>doSearch($('#q'),$('#qr'));$('#mq').oninput=()=>doSearch($('#mq'),$('#mqr'));
$('#msBtn').onclick=()=>{S.search=!S.search;$('#msearch').classList.toggle('show',S.search);$('#msBtn').setAttribute('aria-expanded',S.search);if(S.search)$('#mq').focus();else closeSearch()};

/* ---------- 文字轉換：編輯框用 [文字](網址)，儲存為安全的 HTML ---------- */
function toEditText(html){const d=document.createElement('div');d.innerHTML=String(html??'');d.querySelectorAll('a').forEach(a=>{const t=a.textContent.trim(),u=a.getAttribute('href')||'';a.replaceWith(u?(t&&t!==u?`[${t}](${u})`:u):t)});return d.textContent.split('\n').map(l=>(HAS_LI(l)?' '.repeat(indW(l.match(LI_LEAD)[0])):'')+l.replace(/[ \t]+/g,' ').trim()).join('\n').trim()}
function fromEditText(text){const links=[];let s=String(text??'').trim().replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g,(_,t,u)=>{links.push([t,u]);return `\u0000${links.length-1}\u0000`});
 s=esc(s).replace(/https?:\/\/[^\s<>"'（）)]+/g,u=>{const raw=u.replace(/&amp;/g,'&');return `<a href="${esc(raw)}" target="_blank" rel="noopener noreferrer">${u}</a>`});
 return s.replace(/\u0000(\d+)\u0000/g,(_,i)=>{const[t,u]=links[+i];return `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>`})}
const linesOut=arr=>(arr||[]).map(toEditText).join('\n');
const linesIn=t=>String(t||'').split('\n').filter(s=>s.trim()).map(s=>(HAS_LI(s)?' '.repeat(indW(s.match(LI_LEAD)[0])):'')+fromEditText(s));
const plainIn=t=>esc(String(t||'').trim());

/* ---------- 解析座標 ---------- */
function parseLatLng(s){s=String(s||'').trim();if(!s)return null;
 const pats=[/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/,/[?&](?:q|query|ll|destination|daddr)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i,/@(-?\d+\.\d+),(-?\d+\.\d+)/,/^(-?\d{1,2}\.\d+)\s*[,，\s]\s*(-?\d{1,3}\.\d+)$/];
 for(const p of pats){const m=s.match(p);if(m){const a=+m[1],b=+m[2];if(Math.abs(a)<=90&&Math.abs(b)<=180)return[+a.toFixed(6),+b.toFixed(6)]}}return null}
// 從 Google 地圖連結取出名稱（/maps/place/名稱/ 或 ?q=名稱）
function nameFromLink(s){try{const u=new URL(s);const dec=x=>decodeURIComponent(x.replace(/\+/g,' ')).trim();const m=u.pathname.match(/\/maps\/place\/([^/@]+)/);if(m)return dec(m[1]).split(',')[0].trim();const q=u.searchParams.get('q')||u.searchParams.get('query');if(q&&!/^-?\d+\.\d+\s*,/.test(q))return q.split(',')[0].trim()}catch(e){}return''}
const isMapLink=s=>/^https?:\/\/(\S*\.)?(google\.[a-z.]+\/maps|maps\.google\.|maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)/i.test(s);
async function api(qs){try{const r=await fetch(API+'/api/resolve?'+qs);if(!r.ok)return null;return await r.json()}catch(e){return null}}
async function resolveMapLink(u){const ll=parseLatLng(u),name=nameFromLink(u);if(ll)return{latlng:ll,name};const j=await api('url='+encodeURIComponent(u));return j&&!j.error?j:null}

/* ---------- toast ---------- */
let toastT;
// 面板（modal dialog）開著時，提示要放進面板裡才看得到、按得到「復原」；面板重畫或關閉前後都要重新放好
const TOAST=$('#toast');
// 提示一律出現在最上面那一層的頂端：開著抽屜、面板或視窗時放在它的標題列（只蓋標題文字，讓開兩旁的按鈕）；
// 沒開的時候放在網站上方按鈕列旁邊的空位。內容、選單和按鈕都不會被蓋住
function placeToast(){const t=TOAST,to=['#pw','#ed','#lb','#ps'].map(s=>$(s)).find(d=>d&&d.open)||document.body;if(t.parentNode!==to)to.appendChild(t);if(t.hidden)return;
 const box=e=>e.getBoundingClientRect(),body=to===document.body,H=body?{left:0,top:0,right:innerWidth}:box(to),sat=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sat'))||0;
 let l=H.left+16,r=H.right-16,y=0,mid=true,start=false; // y：mid 時是中線，否則是上緣
 const between=(row,at)=>{const m=box(at),q=box(row);l=q.left;r=q.right;y=(q.top+q.bottom)/2;start=true;for(const b of row.querySelectorAll('button')){if(!b.offsetParent)continue;const c=box(b);if(c.left<m.left)l=Math.max(l,c.right+6);else r=Math.min(r,c.left-8)}};
 const head=!body&&to.querySelector('.pshr,.edh');
 if(head)between(head,head.querySelector('h2'));
 else if(to.id==='lb'){const n=box($('#lbN')),x=box($('#lbX'));l=n.right+12;r=x.left-12;y=(x.top+x.bottom)/2}
 else if(!body){l=16;r=innerWidth-16;y=sat+16;mid=false}
 else if(layout!=='desk'){const m=box($('.mtop'));y=m.bottom+12;mid=false}
 else if(S.day){const a=box($('#togglePanel')),b=box($('.ov-tr')),m=box($('.mapwrap'));if(b.left-a.right>=344){l=a.right+12;r=b.left-12;y=(a.top+a.bottom)/2}else{l=m.left+16;r=m.right-16;y=a.bottom+12;mid=false}}
 else{y=box($('.topbar')).bottom+16;mid=false}
 t.style.cssText=`position:${body||to.id==='pw'?'fixed':'absolute'};left:0;top:0;max-width:${Math.round(Math.min(440,r-l))}px`;
 const w=t.offsetWidth,h=t.offsetHeight,o=to.id==='pw'?{left:0,top:0}:H;t.style.left=Math.round((start?l:l+(r-l-w)/2)-o.left)+'px';t.style.top=Math.round(Math.max(mid?y-h/2:y,H.top+6)-o.top)+'px'}
document.addEventListener('close',()=>{if(!TOAST.hidden)placeToast()},true);
function toast(msg,undo){const t=TOAST;t.innerHTML=`<span>${esc($t(String(msg)))}</span>${undo?`<button type="button" id="toastUndo">${$t('復原')}</button>`:''}`;t.hidden=false;placeToast();clearTimeout(toastT);
 if(undo)$('#toastUndo').onclick=async()=>{t.hidden=true;try{await undo();toast($t('已復原'))}catch(e){toast($t('復原失敗：')+(e.message||e))}};
 toastT=setTimeout(()=>{t.hidden=true},undo?8000:3500)}

/* ---------- 寫入資料庫 ---------- */
function guard(){if(!sb){toast($t('沒有連到資料庫，無法編輯'));return false}if(!online){toast($t('目前離線，恢復網路後才能編輯'));return false}return true}
const strip=r=>{const o={...r};delete o.updated_at;return o};
function applyLocal(table,row,del){const list=raw[table]||(raw[table]=[]);const i=list.findIndex(r=>String(r.id)===String(row.id));if(del){if(i>=0)list.splice(i,1)}else if(i>=0)list[i]={...list[i],...row};else list.push(row);if(table==='days'&&del)raw.items=raw.items.filter(x=>x.day_id!==row.id);cacheRaw();rebuild()}
async function save(table,row){const res=await writeApi({action:'upsert',table,row:strip(row)});applyLocal(table,res);return res}
async function remove(table,id){await writeApi({action:'delete',table,id});applyLocal(table,{id},true)}
async function run(fn,ok){if(!guard())return;try{const r=await fn();if(ok)ok(r)}catch(e){if(e.cancel){toast($t('沒有儲存：修改需要密碼'));refresh(0);return}console.error(e);toast($t('儲存失敗：')+(e.message||e));refresh(0)}}
/* ---------- 網站密碼：修改要密碼；可以再打開「看網站也要密碼」，同一組密碼保護瀏覽與附件。每台裝置輸入一次就記住（存的是通行證，不是密碼） ---------- */
const ssGet=k=>{try{return sessionStorage.getItem(k)}catch(e){return null}};
const LK={locked:lsGet('trip-locked')==='1',vlocked:lsGet('trip-vlocked')==='1',ok:null,why:'',token:lsGet('trip-edit-token')||ssGet('trip-edit-token')||''};
// remember=false：只記到關掉瀏覽器為止
const setToken=(t,remember=true)=>{LK.token=t||'';try{if(remember&&LK.token){localStorage.setItem('trip-edit-token',LK.token);sessionStorage.removeItem('trip-edit-token')}else{sessionStorage.setItem('trip-edit-token',LK.token);localStorage.removeItem('trip-edit-token')}}catch(e){}};
const authH=()=>{const h={'Content-Type':'application/json','x-trip-actor':actorB64()};if(LK.token)h['x-edit-token']=LK.token;return h};
async function authStatus(){try{const r=await fetch(API+'/api/auth?op=status'+(LK.token?`&r=${lsGet('trip-edit-token')?1:0}`:''),{headers:authH(),cache:'no-store',credentials:'same-origin'});if(!r.ok)return null;const st=await r.json();LK.locked=!!st.locked;LK.vlocked=!!st.view_locked;LK.ok=!!st.can_edit;LK.why=st.ended||'';lsSet('trip-locked',LK.locked?'1':'0');lsSet('trip-vlocked',LK.vlocked?'1':'0');if(LK.locked&&!LK.ok&&LK.token)setToken('');if(LK.vlocked&&st.can_view===false){lockout();return st}renderLock();return st}catch(e){return null}}
// 要修改前呼叫：沒上鎖或已解鎖直接通過，否則跳出密碼框
async function unlock(){if(LK.ok)return true;const st=await authStatus();if(LK.ok)return true;if(!st){toast($t('連不上伺服器，請稍後再試'));return false}return pwDialog('unlock')}
// 之前連過、現在失效的裝置：說明為什麼要再輸入密碼
const whyText=()=>LK.why==='password'?$t('網站密碼已更改，請輸入新密碼。'):LK.why==='removed'?$t('這台裝置已被移除，請重新輸入網站密碼。'):LK.why==='expired'?$t('登入已過期，請重新輸入網站密碼。'):'';
async function writeApi(b,opt={}){const r=await fetch(API+'/api/auth?op=write',{method:'POST',headers:authH(),body:JSON.stringify(b),keepalive:!!opt.keepalive});
 if(r.status===401){LK.ok=false;LK.locked=true;lsSet('trip-locked','1');if(LK.token)setToken('');renderLock();if(!opt.quiet&&!opt.retry&&await pwDialog('unlock'))return writeApi(b,{retry:true});const e=new Error($t('需要網站密碼'));e.cancel=true;throw e}
 const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||('HTTP '+r.status));return j.row}
const REM=()=>`<label class="pwchk"><input type="checkbox" name="remember" checked><span>${$t('記住這台裝置')}<small>${$t('之後打開不用再輸入；共用的電腦請取消勾選')}</small></span></label>`;
const VLK=()=>`<label class="pwchk"><input type="checkbox" name="viewlock"><span>${$t('看網站也要密碼')}<small>${$t('行程、旅費和附件（例如落地簽、觀光稅）都要輸入密碼才看得到')}</small></span></label>`;
const PWM={unlock:{t:'輸入網站密碼',d:'這個網站的修改需要密碼。輸入一次，這台裝置就會記住。',go:'解鎖',f:[['pw','網站密碼','current-password']],x:REM},
 set:{t:'設定網站密碼',d:'設定後，在網站或用 AI 修改都要先輸入一次密碼（每台裝置、每個 AI 只要一次）。記得把密碼告訴一起編輯的旅伴。',go:'設定密碼',f:[['nw','新密碼（至少 4 個字）','new-password'],['cf','再輸入一次','new-password']],x:()=>VLK()+REM()},
 change:{t:'修改密碼',d:'要先輸入目前的密碼。改完後，其他裝置與 AI 下次要輸入新密碼；這台裝置維持解鎖。',go:'修改密碼',f:[['cu','目前的密碼','current-password'],['nw','新密碼（至少 4 個字）','new-password'],['cf','再輸入一次','new-password']],x:()=>''},
 view:{t:'輸入目前的密碼',d:'切換「看網站也要密碼」前，要先輸入目前的網站密碼。',go:'確認',f:[['cu','目前的網站密碼','current-password']],x:()=>''},
 conn:{t:'移除「{0}」？',d:'它會在幾秒內失去讀寫權限，要重新配對才能再連線。',go:'移除',f:[['cu','目前的網站密碼','current-password']],x:()=>''}};
let pwEnable=false;
let pwResolve=null;
function pwDialog(mode){const m=PWM[mode];let d=$('#pw');if(!d){d=document.createElement('dialog');d.id='pw';d.setAttribute('aria-labelledby','pwT');document.body.appendChild(d)}
 if(d.open&&pwResolve){pwResolve(false);pwResolve=null}
 d.dataset.mode=mode;
 d.innerHTML=`<form class="pwf" novalidate><img class="pwi" src="apple-touch-icon.png" alt=""><h2 id="pwT">${$t(m.t,mode==='conn'?esc(connName(CN.rm)):'')}</h2><p class="pwd">${mode==='unlock'&&whyText()||(mode==='conn'&&CN.rm.kind==='web'?$t('這台裝置會登出，要重新輸入網站密碼才能使用。'):$t(m.d))}</p><input class="pwu" type="text" name="username" autocomplete="username" value="${esc(location.host)}" tabindex="-1" aria-hidden="true">${m.f.map(([k,l,ac],i)=>`<label class="pwl" for="pw_${k}">${$t(l)}</label><div class="pwbox"><input id="pw_${k}" name="${k}" type="password" autocomplete="${ac}" enterkeyhint="${i===m.f.length-1?'go':'next'}" required${i===0?' autofocus':''}><button type="button" class="pwshow" data-pwshow="${k}" aria-label="${$t('顯示密碼')}">${$t('顯示')}</button></div>`).join('')}${m.x()}<p class="pwerr" role="alert"></p><div class="pwbtns"><button type="button" class="chip" data-pwx>${$t('取消')}</button><button type="submit" class="chip pri" id="pwGo">${$t(m.go)}</button></div>${mode==='change'?`<button type="button" class="pwoff" data-pwoff>${$t('取消網站密碼（任何人都能看、也能修改）')}</button>`:''}</form>`;
 const f=d.querySelector('form'),err=d.querySelector('.pwerr'),go=d.querySelector('#pwGo');
 const fail=(msg,k)=>{err.textContent=msg;f.classList.remove('bad');void f.offsetWidth;f.classList.add('bad');const i=k?f.querySelector('#pw_'+k):f.querySelector('.pwbox input');if(i){i.focus();i.select()}};
 const done=v=>{const r=pwResolve;pwResolve=null;if(d.open)d.close();if(r)r(v)};
 d.onclose=()=>{if(pwResolve){const r=pwResolve;pwResolve=null;r(false)}};
 d.onclick=e=>{if(e.target===d){done(false);return}const sh=e.target.closest('[data-pwshow]');if(sh){const i=f.querySelector('#pw_'+sh.dataset.pwshow),v=i.type==='password';i.type=v?'text':'password';sh.textContent=v?$t('隱藏'):$t('顯示');sh.setAttribute('aria-label',v?$t('隱藏密碼'):$t('顯示密碼'));i.focus();return}if(e.target.closest('[data-pwx]')){done(false);return}
  if(e.target.closest('[data-pwoff]')){const cu=f.elements.cu?f.elements.cu.value:'';if(!cu)return fail($t('請先輸入目前的密碼'),'cu');if(!confirm($t('取消網站密碼後，任何拿到網址的人都能看到行程和附件，也能修改。確定要取消嗎？')))return;fetch(API+'/api/auth?op=password',{method:'POST',headers:authH(),body:JSON.stringify({remove:true,current_password:cu})}).then(r=>r.json().then(j=>{if(r.status===401)throw new Error($t('目前的密碼不對'));if(!r.ok)throw new Error(j.error||$t('失敗'));LK.locked=false;LK.vlocked=false;LK.ok=true;lsSet('trip-locked','0');lsSet('trip-vlocked','0');setToken('');renderLock();done(true);toast($t('已取消網站密碼'))})).catch(e=>fail($t(e.message)))}};
 f.onsubmit=async e=>{e.preventDefault();err.textContent='';const v=k=>(f.elements[k]?f.elements[k].value:''),ck=k=>f.elements[k]?f.elements[k].checked:undefined;
  if(mode==='unlock'){if(!v('pw'))return fail($t('請輸入網站密碼'))}else if(mode!=='set'&&!v('cu')){return fail($t('請輸入目前的密碼'),'cu')}else if(mode!=='view'&&mode!=='conn'){if([...v('nw')].length<4)return fail($t('新密碼至少 4 個字'));if(v('nw')!==v('cf'))return fail($t('兩次輸入的密碼不一樣'),'cf')}
  go.disabled=true;const label=go.textContent;go.textContent=mode==='unlock'?$t('解鎖中…'):$t('儲存中…');
  const remember=ck('remember')!==false;
  try{const r=await fetch(API+'/api/auth?op='+(mode==='unlock'?'login':mode==='view'?'viewlock':mode==='conn'?'conn':'password'),{method:'POST',headers:authH(),credentials:'same-origin',body:JSON.stringify(mode==='unlock'?{password:v('pw'),remember}:mode==='conn'?{action:'remove',id:CN.rm.id,current_password:v('cu')}:mode==='view'?{enabled:pwEnable,current_password:v('cu'),remember}:{new_password:v('nw'),remember,...(mode==='set'?{view_lock:!!ck('viewlock')}:{current_password:v('cu')})})});const j=await r.json().catch(()=>({}));
   if(r.status===401)throw new Error(mode==='unlock'?$t('密碼不對，再試一次'):mode==='set'?$t('這台裝置的解鎖已失效，請重新輸入密碼'):$t('目前的密碼不對'));if(!r.ok)throw new Error(j.error||$t('失敗，請稍後再試'));
   if(mode==='conn'){done(true);return}
   if(mode==='view'){LK.vlocked=!!j.view_locked;lsSet('trip-vlocked',LK.vlocked?'1':'0');renderLock();done(true);toast(LK.vlocked?$t('已打開：看網站也要密碼'):$t('已關掉：瀏覽改回公開'));return}
   setToken(j.token||'',remember);LK.locked=j.locked!==false;if(j.view_locked!==undefined)LK.vlocked=!!j.view_locked;LK.ok=true;lsSet('trip-locked',LK.locked?'1':'0');lsSet('trip-vlocked',LK.vlocked?'1':'0');renderLock();done(true);
   toast(mode==='unlock'?(remember?$t('已解鎖，這台裝置會記住'):$t('已解鎖，關掉瀏覽器後要重新輸入')):mode==='set'?(LK.vlocked?$t('已設定網站密碼：看網站也要密碼'):$t('已設定網站密碼')):$t('已修改密碼'))}
  catch(e2){go.disabled=false;go.textContent=label;fail($t(e2.message))}};
 return new Promise(res=>{pwResolve=res;d.showModal();setTimeout(()=>{const i=f.querySelector('#pw_'+m.f[0][0]);if(i)i.focus()},50)})}
// 看網站也要密碼、這台裝置還沒輸入過：清掉留在這台裝置的行程與附件，整個畫面換成密碼頁
function lockout(repaint=false){
 try{localStorage.removeItem(CACHE_KEY)}catch(e){}
 if(window.caches)caches.delete('files-v1').catch(()=>{});
 const old=$('#gate');if(old&&!repaint)return;const typed=old?old.querySelector('#gate_pw').value:'';if(old)old.remove();
 document.documentElement.classList.remove('booting');const sp=$('#splash');if(sp)sp.remove();
 const g=document.createElement('div');g.id='gate';g.setAttribute('role','dialog');g.setAttribute('aria-modal','true');g.setAttribute('aria-labelledby','gateT');
 g.innerHTML=`<form class="pwf" method="post" action="#" novalidate><img class="pwi" src="apple-touch-icon.png" alt=""><h2 id="gateT">${$t('輸入網站密碼')}</h2><p class="pwd">${whyText()||$t('這個行程網站需要密碼才能看。輸入一次，這台裝置就會記住。')}</p><input class="pwu" type="text" name="username" autocomplete="username" value="${esc(location.host)}" tabindex="-1" aria-hidden="true"><label class="pwl" for="gate_pw">${$t('網站密碼')}</label><div class="pwbox"><input id="gate_pw" name="password" type="password" autocomplete="current-password" enterkeyhint="go" required autofocus><button type="button" class="pwshow" aria-label="${$t('顯示密碼')}">${$t('顯示')}</button></div>${REM()}<p class="pwerr" role="alert"></p><div class="pwbtns"><button type="submit" class="chip pri">${$t('打開網站')}</button></div><p class="pwd" style="margin:14px 0 0;font-size:13px">${$t('不知道密碼？請問網站主人。')}</p></form>${langFoot()}`;
 document.body.appendChild(g);paintLang();
 const f=g.querySelector('form'),i=f.querySelector('#gate_pw'),err=f.querySelector('.pwerr'),go=f.querySelector('[type=submit]');if(typed)i.value=typed;
 f.querySelector('.pwshow').onclick=e=>{const v=i.type==='password';i.type=v?'text':'password';e.target.textContent=v?$t('隱藏'):$t('顯示');e.target.setAttribute('aria-label',v?$t('隱藏密碼'):$t('顯示密碼'));i.focus()};
 const fail=msg=>{err.textContent=msg;f.classList.remove('bad');void f.offsetWidth;f.classList.add('bad');i.focus();i.select()};
 f.onsubmit=async e=>{e.preventDefault();if(!i.value)return fail($t('請輸入網站密碼'));go.disabled=true;go.textContent=$t('打開中…');const remember=f.elements.remember.checked;
  try{const r=await fetch(API+'/api/auth?op=login',{method:'POST',headers:authH(),credentials:'same-origin',body:JSON.stringify({password:i.value,remember})});const j=await r.json().catch(()=>({}));
   if(r.status===401)throw new Error($t('密碼不對，再試一次'));if(!r.ok)throw new Error(j.error||$t('連不上伺服器，請稍後再試'));
   setToken(j.token||'',remember);lsSet('trip-locked','1');lsSet('trip-vlocked','1');location.reload()}
  catch(e2){go.disabled=false;go.textContent=$t('打開網站');fail(navigator.onLine?$t(e2.message):$t('目前離線，連上網路後再輸入'))}};
 if(!repaint)setTimeout(()=>i.focus(),50)}
async function lockAction(a){if(!guard())return;
 if(a==='set'||a==='change'){await pwDialog(LK.locked?'change':'set');return}
 if(a==='unlock'){await unlock();return}
 if(a==='viewon'||a==='viewoff'){if(a==='viewoff'&&!confirm($t('關掉後，任何拿到網址的人都能看到行程、旅費和附件（修改還是要密碼）。確定要關掉嗎？')))return;pwEnable=a==='viewon';await pwDialog('view');return}
 if(a==='logout'){const h=authH();setToken('');if(window.caches)caches.delete('files-v1').catch(()=>{});fetch(API+'/api/auth?op=logout',{method:'POST',headers:h,credentials:'same-origin'}).catch(()=>{}).finally(()=>{if(LK.vlocked)lockout()});LK.ok=!LK.locked;if(S.edit){S.edit=false;lsSet('bali-edit','0');renderChrome();renderPanel();drawMap()}renderLock();toast(LK.vlocked?$t('這台裝置已登出，下次打開要再輸入密碼'):$t('這台裝置已鎖定，下次修改要再輸入密碼'))}}
const lockBox=()=>`<section class="aibox lockbox" id="lockBox"><h2>${$t('網站密碼')}</h2>${!LK.locked?`<p>${$t('還沒設定：任何拿到網址的人都能看、也能修改行程。設定後，在網站或用 AI 修改要先輸入一次密碼（每台裝置、每個 AI 只要一次）；也可以勾選「看網站也要密碼」，保護行程、旅費和附件。')}</p><div class="prow"><button type="button" class="chip pri" data-lock="set">${$t('設定網站密碼')}</button></div>`
 :LK.ok?`<p>${$t('已設定，這台裝置已解鎖。{0}',LK.vlocked?$t('看網站也要密碼：旅伴第一次打開網站或附件時輸入一次就會記住；AI 要在連接器設定按「連線」輸入一次。'):$t('目前瀏覽是公開的，只有修改要密碼。要放落地簽、觀光稅這類私人文件前，先打開「看網站也要密碼」。'))}</p><div class="prow">${LK.vlocked?`<button type="button" class="chip" data-lock="viewoff">${$t('瀏覽改回公開')}</button>`:`<button type="button" class="chip pri" data-lock="viewon">${$t('看網站也要密碼')}</button>`}<button type="button" class="chip" data-lock="change">${$t('修改密碼')}</button><button type="button" class="chip" data-lock="logout">${$t('這台裝置登出')}</button></div>`
 :`<p>${$t('已設定，這台裝置還沒解鎖。要修改時會請你輸入密碼，輸入一次就會記住。')}</p><div class="prow"><button type="button" class="chip pri" data-lock="unlock">${$t('輸入密碼解鎖')}</button></div>`}</section>`;
/* ---------- 已連線的 AI 與裝置：誰能讀寫、哪些已失效；可以取名稱、單獨移除。名單每次打開都向伺服器要，不存在這台裝置 ---------- */
const CN={rows:null,err:'',edit:null,rm:null};
const connName=r=>r.label||r.name||(r.kind==='web'?$t('未知裝置'):$t('未提供名稱的 AI'));
const connT=(s,day)=>{const d=new Date(s*1000),n=Date.now()/1000-s;if(!day&&n<900)return $t('剛剛');const y=d.getFullYear()===new Date().getFullYear()?'':d.getFullYear()+'/';return `${y}${d.getMonth()+1}/${d.getDate()}${day||y?'':` ${pad(d.getHours())}:${pad(d.getMinutes())}`}`};
const paintConn=()=>{const d=$('#ps');if(d&&d.open&&d.dataset.kind==='conn')syncSheet()};
async function connApi(op,b){const r=await fetch(API+'/api/auth?op='+op,{method:b?'POST':'GET',headers:authH(),cache:'no-store',credentials:'same-origin',...(b?{body:JSON.stringify(b)}:{})});const j=await r.json().catch(()=>({}));if(!r.ok){const e=new Error(j.error||'HTTP '+r.status);e.status=r.status;throw e}return j}
async function loadConns(){if(!navigator.onLine){CN.rows=null;CN.err='off';paintConn();return}
 try{CN.rows=(await connApi('conns')).rows;CN.err=''}catch(e){CN.rows=null;CN.err=e.status===401?'lock':'fail'}paintConn()}
function connRow(r){const on=r.state==='ok',nm=esc(connName(r)),via={oauth:$t('登入授權'),device:$t('代碼配對'),pw:$t('直接使用密碼')}[r.via]||'';
 const meta=[r.label&&r.name,r.who,via].filter(Boolean).map(esc).join(' · '),b=(a,t,c='')=>`<button type="button" class="cnb${c}" id="cn-${a}-${r.id}" data-conn="${a}" data-id="${r.id}" aria-label="${esc(t)}：${nm}">${t}</button>`;
 const time=on?(r.me?$t('使用中'):$t('最後使用：{0}',connT(r.used))):`${r.state==='password'?$t('網站密碼已更改'):$t('授權已過期')}${r.ended?` · ${$t('{0} 失效',connT(r.ended))}`:''}`;
 return `<li class="cnr${on?'':' off'}" id="cn-${r.id}">${CN.edit===r.id?`<form class="cne" data-connform="${r.id}"><label for="cnI">${$t('名稱')}</label><input id="cnI" name="label" type="text" maxlength="40" autocomplete="off" value="${esc(r.label)}" placeholder="${esc(r.name||'')}"><div class="cna"><button type="submit" class="cnb pri" id="cnS">${$t('儲存')}</button><button type="button" class="cnb" id="cnX" data-conn="cancel">${$t('取消')}</button></div></form>`
 :`<div class="cnh"><b>${nm}</b>${r.me?`<em>${$t('這台裝置')}</em>`:''}</div>${meta?`<p>${meta}</p>`:''}<p class="cnt">${time}${on?` · ${$t('連線日期：{0}',connT(r.since,true))}`:''}</p>${on?'':`<p>${$t('最後使用：{0}',connT(r.used))}</p>`}
 <div class="cna">${!on&&r.kind==='ai'?b('copy',$t('複製重連訊息'),' pri'):''}${b('label',$t('命名'))}${r.me?b('out',$t('登出')):on&&r.kind==='pw'?'':b('rm',$t('移除'))}</div>`}</li>`}
function connBox(){if(!CN.rows)return `<p class="simple">${CN.err==='off'?$t('目前離線，連上網路後才能看名單。'):CN.err==='lock'?$t('輸入網站密碼後才能看名單。'):CN.err?$t('讀取失敗，請稍後再試。'):$t('載入中…')}</p>${CN.err==='lock'?`<div class="prow"><button type="button" class="chip pri" data-conn="unlock">${$t('輸入密碼解鎖')}</button></div>`:CN.err?`<div class="prow"><button type="button" class="chip" data-conn="retry">${$t('再試一次')}</button></div>`:''}`;
 const on=CN.rows.filter(r=>r.state==='ok'),off=CN.rows.filter(r=>r.state!=='ok'),ai=on.filter(r=>r.kind!=='web'),web=on.filter(r=>r.kind==='web').sort((a,b)=>(b.me?1:0)-(a.me?1:0));
 const sec=(k,t,rows,note='')=>rows.length?`<section class="cns" id="cns-${k}"><h3>${t}<small>${rows.length}</small></h3>${note?`<p class="simple">${note}</p>`:''}<ul class="mcard">${rows.map(connRow).join('')}</ul></section>`:'';
 return `<div class="cnl"><p class="cnsum">${$t('{0} 個 AI、{1} 台裝置可以讀寫',ai.length,web.length)}${off.length?$t('，{0} 個已失效',off.length):''}</p>
 ${sec('off',$t('已失效'),off,$t('要再使用，請重新連線。AI 可以用「複製重連訊息」，裝置重新輸入網站密碼即可。'))}${sec('ai','AI',ai,ai.some(r=>r.kind==='pw')?$t('「直接使用密碼」的 AI 不能單獨移除，更改網站密碼才會停用。'):'')}${sec('web',$t('裝置'),web)}
 <ul class="cnn"><li>${$t('名稱由 AI 或裝置提供，無法確認使用者身分。')}</li><li>${$t('先前已連線的，下次使用後才會出現。')}</li><li>${$t('知道網站密碼的人可以再次連線。要全部停用，請更改網站密碼。')}</li></ul></div>`}
// 給 AI 的重連訊息：不含密碼或權杖
const connMsg=r=>$t('你和行程網站「{0}」的連線已失效，原因：{1}。',LABEL(),r.state==='password'?$t('網站密碼已更改'):$t('授權已過期'))+'\n'+$t('如果你是用連接器連線，請告訴我在哪裡重新登入。如果你有自己的雲端電腦，請閱讀 {0} 第 2 節 A，重新配對並執行 check。',ORIGIN+'/ai')+'\n'+$t('不要向我要網站密碼，我會在網站的頁面上自己輸入。');
async function connAct(a,id){if(a==='retry'){CN.err='';paintConn();return loadConns()}if(a==='unlock'){if(await unlock())loadConns();return}
 if(a==='cancel'){const k=CN.edit;CN.edit=null;paintConn();const b=document.getElementById('cn-label-'+k);if(b)b.focus();return}
 const r=(CN.rows||[]).find(x=>x.id===id);if(!r)return;
 if(a==='label'){CN.edit=id;paintConn();const i=$('#cnI');if(i){i.focus();i.select()}return}
 if(a==='copy'){copyText(connMsg(r),$t('已複製，貼給 AI 即可'));return}
 if(a==='out'){if(!confirm($t('登出這台裝置？之後要重新輸入網站密碼才能使用。')))return;await lockAction('logout');if($('#ps')&&$('#ps').open)closeSheet();return}
 if(a==='rm'){CN.rm=r;if(r.state==='ok'){if(!await pwDialog('conn'))return}else{if(!confirm($t('從名單移除「{0}」？',connName(r))))return;try{await connApi('conn',{action:'remove',id})}catch(e){if(e.status!==404){toast($t('失敗，請稍後再試'));return}}}
  CN.rows=CN.rows.filter(x=>x.id!==id);paintConn();toast($t('已移除「{0}」',esc(connName(r))));loadConns()}}
document.addEventListener('submit',async e=>{const f=e.target.closest('[data-connform]');if(!f)return;e.preventDefault();const id=f.dataset.connform,r=(CN.rows||[]).find(x=>x.id===id),t=f.elements.label.value.trim();
 try{await connApi('conn',{action:'label',id,label:t});if(r)r.label=t;CN.edit=null;paintConn();const b=document.getElementById('cn-label-'+id);if(b)b.focus();toast($t('已儲存'))}catch(e2){toast($t('失敗，請稍後再試'))}});
function renderLock(){document.querySelectorAll('#lockBox').forEach(b=>{b.outerHTML=lockBox()});repaintMore()}

function nextPos(list){return list.length?Math.max(...list.map(r=>r.position))+10:0}
async function moveItem(id,dir){const x=findItem(id);if(!x)return;const its=movable(x.day),i=its.indexOf(x),j=i+dir;if(i<0||j<0||j>=its.length)return;const y=its[j];
 run(async()=>{const a=x.row.position,b=y.row.position===a?a+dir:y.row.position;await save('items',{...x.row,position:b});await save('items',{...y.row,position:a})})}
function moveItemTo(x,ll){const before={...x.row};run(()=>save('items',{...x.row,lat:ll[0],lng:ll[1],map_url:x.row.map_url&&parseLatLng(x.row.map_url)?mapsQ(ll):x.row.map_url}),()=>toast(`${$t('已移動「{0}」的位置',x.ttl)}`,()=>save('items',before)))}
function delItem(id){const x=findItem(id);if(!x)return;if(!confirm(`${$t('刪除「{0}」？',x.ttl)}
${$t('刪除後可按「復原」，或到行前資料的修改紀錄還原。')}`))return;const before={...x.row};run(()=>remove('items',id),()=>toast(`${$t('已刪除「{0}」',x.ttl)}`,()=>save('items',before)))}
function delRow(table,id,label){const row=raw[table].find(r=>String(r.id)===String(id));if(!row)return;
 // 刪除有子待辦的大項：底下的子待辦一起刪，「復原」時一起放回
 const sub=table==='checks'?raw.checks.filter(r=>String(r.id).startsWith(String(id)+'~')).sort((a,b)=>String(b.id).length-String(a.id).length):[];
 if(!confirm(`${$t('刪除「{0}」？',label)}${sub.length?' '+$t('（連同 {0} 個子項目）',sub.length):''}
${$t('刪除後可按「復原」，或到修改紀錄還原。')}`))return;const before={...row},kids=sub.map(r=>({...r}));run(async()=>{for(const x of kids)await remove(table,x.id);await remove(table,id)},()=>toast(`${$t('已刪除「{0}」',label)}`,async()=>{await save(table,before);for(const x of [...kids].reverse())await save(table,x)}))}
async function delDay(d){if(!confirm(`${$t('刪除 DAY {0}「{1}」以及這天的 {2} 個項目？',pad(d.idx),d.title,d.all.length)}
${$t('可到行前資料的修改紀錄逐筆還原。')}`))return;const keepItems=d.all.map(x=>({...x.row})),before={...d.row};
 run(()=>remove('days',d.id),()=>{location.hash=d.idx>1?'#d'+(d.idx-1):'#prep';toast(`${$t('已刪除 DAY {0}',pad(d.idx))}`,async()=>{await save('days',before);for(const r of keepItems)await save('items',r)})})}

/* ---------- 編輯表單 ---------- */
let edState=null;
function field(f,v){const id='f_'+f.k,hint=f.hint?`<small class="fh">${$t(f.hint)}</small>`:'';
 if(f.type==='area')return `<label class="fl" for="${id}"><span>${$t(f.label)}</span>${hint}<textarea id="${id}" name="${f.k}" rows="${f.rows||3}" placeholder="${esc($t(f.ph||''))}">${esc(v)}</textarea></label>`;
 if(f.type==='select')return `<label class="fl" for="${id}"><span>${$t(f.label)}</span>${hint}<select id="${id}" name="${f.k}">${f.options.map(([val,t])=>`<option value="${esc(val)}" ${String(val)===String(v)?'selected':''}>${esc($t(t))}</option>`).join('')}</select></label>`;
 if(f.type==='loc')return `<div class="fl"><label for="${id}"><span>${$t(f.label)}</span></label>${hint}<div class="locrow"><input id="${id}" name="${f.k}" value="${esc(v)}" placeholder="${$t('例：-8.5069, 115.2625')}" inputmode="decimal" autocomplete="off"><button type="button" class="ebtn" data-pick-map>${$t('在地圖上點選')}</button><button type="button" class="ebtn ic" data-clear-loc aria-label="${$t('清除位置')}">✕</button></div><small class="fh" id="locMsg"></small></div>`;
 return `<label class="fl" for="${id}"><span>${$t(f.label)}</span>${hint}<input id="${id}" name="${f.k}" value="${esc(v)}" placeholder="${esc($t(f.ph||''))}" autocomplete="off" ${f.type==='url'?'inputmode="url"':f.type==='num'?'inputmode="decimal"':''} ${f.type==='date'?'type="date"':''}></label>`}
const dayOpts=()=>data.days.map(d=>[d.id,`DAY ${pad(d.idx)} · ${plain(d.date)} · ${plain(d.title)}`]);
const LINKHINT='每行一段。連結可寫成 [顯示文字](https://網址)，或直接貼網址。';
const FORMS={
 item:{title:r=>r.id?$t('編輯景點'):$t('新增景點'),fields:[
  {k:'day_id',label:'日期',type:'select',options:dayOpts},
  {k:'time',label:'時間',ph:'例：19:00 或 約 19:00–20:00'},
  {k:'title',label:'名稱',ph:'例：Indus Restaurant'},
  {k:'type',label:'類型',ph:'例：晚餐、行程、交通、按摩'},
  {k:'note',label:'簡短說明',type:'area',rows:2,hint:'顯示在標題下方的一句話'},
  {k:'loc',label:'地點（地圖標記）',type:'loc',hint:'貼 Google 地圖連結到下一欄會自動帶入；沒有座標的項目不會出現在地圖上'},
  {k:'map_url',label:'Google 地圖連結',type:'url',ph:'https://maps.app.goo.gl/…'},
  {k:'point_name',label:'地圖上的名稱',ph:'留空則用標題'},
  {k:'reserve',label:'預訂狀態',ph:'例：需訂位、建議提前、已訂'},
  {k:'book_url',label:'預訂連結',type:'url',ph:'https://…'},
  {k:'travel_mode',label:'怎麼到這裡（從前一站出發）',type:'select',options:[['car','開車（地圖沿道路畫線）'],['walk','步行（地圖沿走路的路線畫圓點）'],['boat','搭船（地圖畫虛線）'],['plane','搭飛機（地圖畫點線）']]},
  {k:'food',label:'吃什麼／必點',type:'area',hint:LINKHINT},
  {k:'booking',label:'預訂方式',type:'area',hint:LINKHINT},
  {k:'extra',label:'當天注意事項',type:'area',hint:LINKHINT},
  {k:'backup',label:'雨備',type:'select',hint:'雨備平常不顯示，打開雨天安排時才取代原本那一站，並自動加上「雨備」標籤。標題和時間不用再寫。'},
  {k:'rain',label:'雨天怎麼換',type:'area',hint:'打開雨天安排時才會顯示。不受天氣影響的地方留空就好；跟下雨無關的提醒寫在「當天注意事項」。'}],
  toForm:r=>({...r,backup:PLAN.isBackup(r)?r.backup_for||'auto':'',travel_mode:r.travel_mode||'car',time:PLAN.cleanTime(plain(r.time)),title:PLAN.cleanTitle(plain(r.title)),type:plain(r.type),note:toEditText(r.note),point_name:plain(r.point_name),reserve:plain(r.reserve),loc:r.lat!=null?`${r.lat}, ${r.lng}`:'',food:linesOut(r.food),booking:linesOut(r.booking),extra:linesOut(r.extra),rain:linesOut(r.rain)}),
  fromForm:(f,r)=>{const ll=parseLatLng(f.loc);return{...r,travel_mode:['car','walk','boat','plane'].includes(f.travel_mode)?f.travel_mode:'car',day_id:+f.day_id,time:plainIn(f.time),title:plainIn(f.title),type:plainIn(f.type),note:fromEditText(f.note),map_url:f.map_url.trim(),point_name:plainIn(f.point_name),reserve:plainIn(f.reserve),book_url:f.book_url.trim(),lat:ll?ll[0]:null,lng:ll?ll[1]:null,food:linesIn(f.food),booking:linesIn(f.booking),extra:linesIn(f.extra),rain:linesIn(f.rain)}},
  check:f=>f.title.trim()?'':$t('請填名稱，或先貼上 Google 地圖連結')},
 day:{title:r=>r.id?$t('編輯這天'):$t('新增一天'),fields:[
  {k:'date',label:'日期',ph:'例：12/26 六'},{k:'title',label:'標題',ph:'例：抵達 Payangan'},{k:'area',label:'區域',ph:'例：Payangan / Ubud'},
  {k:'note',label:'當天摘要',type:'area',rows:2},{k:'breakfast',label:'早餐',ph:'例：民宿加購'},{k:'map_note',label:'地圖備註',type:'area',rows:2}],
  toForm:r=>({...r}),fromForm:(f,r)=>({...r,date:f.date.trim(),title:f.title.trim(),area:f.area.trim(),note:f.note.trim(),breakfast:f.breakfast.trim(),map_note:f.map_note.trim()}),check:f=>f.title.trim()?'':$t('請填標題')},
 check:{title:r=>r._new?$t('新增子項目'):r.id?$t('編輯待辦'):$t('新增待辦'),fields:[{k:'title',label:'待辦事項',ph:'例：12/31 Bambu 晚餐'},{k:'detail',label:'說明',type:'area',rows:3,hint:'一行一項，開頭寫「- 」；前面多空兩格就是上一行的子項，網站會排成可收合的分組'}],
  toForm:r=>({...r}),fromForm:(f,r)=>{const{_new,...o}=r;return{...o,title:f.title.trim(),detail:f.detail.trim()}},check:f=>f.title.trim()?'':$t('請填待辦事項')},
 trip:{title:()=>$t('編輯封面'),fields:[
  {k:'title',label:'旅程標題',ph:'例：峇里島跨年'},{k:'subtitle',label:'副標',ph:'一句話介紹這趟旅程'},
  {k:'travelers',label:'同行的人',ph:'例：Ben & Irene'},{k:'destination',label:'目的地（封面小字，建議英文）',ph:'例：Bali, Indonesia'},
  {k:'start_date',label:'出發日期',type:'date',hint:'封面會顯示倒數天數；旅程期間打開網站會直接到當天'},{k:'end_date',label:'回程日期',type:'date'},
  {k:'intro',label:'介紹',type:'area',rows:3,hint:'封面下方的一段話'},
  {k:'cover_pick',label:'封面照片',type:'select',options:()=>coverOpts()},
  {k:'cover_url',label:'或貼上圖片網址',type:'url',ph:'https://…（留空則用上面選的照片）'},
  {k:'cover_caption',label:'照片說明'},
  {k:'cover_focus',label:'照片對齊（主體被裁到時調整）',type:'select',options:()=>focusOpts()},
  {k:'prep_title',label:'行前區塊標題'},{k:'prep_intro',label:'行前區塊說明',type:'area',rows:2}],
  toForm:r=>{const has=coverOpts().some(o=>o[0]===r.cover_image);return{...r,start_date:r.start_date||'',end_date:r.end_date||'',cover_pick:has?r.cover_image:'',cover_url:has?'':r.cover_image}},
  fromForm:(f,r)=>({...r,id:'main',title:f.title.trim(),subtitle:f.subtitle.trim(),travelers:f.travelers.trim(),destination:f.destination.trim(),start_date:f.start_date||null,end_date:f.end_date||null,intro:f.intro.trim(),cover_image:f.cover_url.trim()||f.cover_pick,cover_caption:f.cover_caption.trim(),cover_focus:f.cover_focus||'center',prep_title:f.prep_title.trim(),prep_intro:f.prep_intro.trim()}),
  check:f=>!f.title.trim()?$t('請填旅程標題'):f.start_date&&f.end_date&&f.end_date<f.start_date?$t('回程日期不能早於出發日期'):''},
 expense:{title:r=>r.id?$t('編輯費用'):$t('新增費用'),fields:[
  {k:'title',label:'名稱',ph:'例：Bambu 晚餐、來回機票'},
  {k:'amount',label:'金額（原幣）',type:'num',ph:'還沒有報價就留空',hint:'留空會標示「未報價」，不計入總額；不要填估不準的數字'},
  {k:'currency',label:'幣別',type:'select',options:()=>curOpts()},
  {k:'tax',label:'稅與服務費',type:'select',options:[['incl','稅服後（已含稅與服務費）'],['excl','稅服前（另加稅服，例如標 ++）'],['','未確認']]},
  {k:'status',label:'狀態',type:'select',options:[['estimate','預估'],['due','已確定，待付'],['paid','已付']]},
  {k:'category',label:'類別',type:'select',options:()=>catOpts()},
  {k:'paid_by',label:'誰付的',ph:'例：Ben'},
  {k:'note',label:'備註',type:'area',rows:2,hint:'報價來源與日期、訂單連結。連結可寫成 [顯示文字](https://網址)，或直接貼網址。'}],
  toForm:r=>({...r,amount:r.amount??'',currency:CUR(r.currency),paid_by:r.paid_by||'',note:r.note||''}),
  fromForm:(f,r)=>({...r,title:f.title.trim(),category:f.category||'其他',amount:f.amount.trim()===''?null:Number(f.amount.replace(/[,\s]/g,'')),currency:CUR(f.currency),tax:f.tax,status:f.status,paid_by:f.paid_by.trim(),note:f.note.trim()}),
  check:f=>!f.title.trim()?$t('請填名稱'):f.amount.trim()&&!(Number(f.amount.replace(/[,\s]/g,''))>=0)?$t('金額要是數字（還沒有報價就留空）'):''},
 budget:{title:()=>$t('匯率與人數'),fields:[
  {k:'rates',label:'匯率（1 單位外幣＝多少新台幣）',type:'area',rows:3,ph:'IDR=0.00196',hint:'每行一個幣別，例如 IDR=0.00196；請填實際查到的匯率'},
  {k:'rate_date',label:'匯率查詢日期',type:'date'},
  {k:'people',label:'分攤人數',type:'num',ph:'例：2',hint:'用來算每人金額'},
  {k:'surcharge',label:'稅服前金額加計 %',type:'num',ph:'留空則不加',hint:'標「稅服前」的費用會加上這個百分比再換算'}],
  toForm:r=>{const b=r.budget||{};return{people:b.people??'',rates:Object.entries(b.rates||{}).map(([k,v])=>k+'='+v).join('\n'),rate_date:b.rate_date||'',surcharge:b.surcharge??''}},
  fromForm:(f,r)=>{const rates={};f.rates.split('\n').forEach(l=>{const m=l.trim().match(RATE_RE);if(m&&CUR(m[1])!=='TWD')rates[CUR(m[1])]=Number(m[2].replace(/,/g,''))});return{...r,id:'main',budget:{...(r.budget||{}),rates,rate_date:f.rate_date||'',people:f.people.trim()?Math.max(1,Math.round(+f.people)):null,surcharge:f.surcharge.trim()?Number(f.surcharge):null}}},
  check:f=>{const bad=f.rates.split('\n').map(l=>l.trim()).filter(l=>l&&!(RATE_RE.test(l)&&Number(l.match(RATE_RE)[2].replace(/,/g,''))>0));return bad.length?$t('看不懂這行匯率：')+bad[0]+$t('（格式 IDR=0.00196）'):f.people.trim()&&!(+f.people>=1)?$t('人數要是 1 以上的數字'):f.surcharge.trim()&&!(Number(f.surcharge)>=0)?$t('加計 % 要是數字'):''}},
 note:{title:r=>r.id?$t('編輯說明區塊'):$t('新增說明區塊'),fields:[{k:'title',label:'標題'},{k:'paragraphs',label:'內容',type:'area',rows:10,hint:LINKHINT}],
  toForm:r=>({...r,paragraphs:linesOut(r.paragraphs)}),fromForm:(f,r)=>({...r,title:f.title.trim(),paragraphs:linesIn(f.paragraphs)}),check:f=>f.title.trim()?'':$t('請填標題')}};
const TBL={item:'items',day:'days',check:'checks',note:'notes',trip:'trip',expense:'expenses',budget:'trip'};
const RATE_RE=/^([A-Za-z]{3})\s*[=:＝：]\s*([\d.,]+)$/;
const catOpts=()=>{const c=[...ECATS];data.expenses.forEach(e=>{const k=(e._r||e).category;if(k&&!c.includes(k))c.push(k)});return c.map(x=>[x,catL(x)])};
const curOpts=()=>{const c=['TWD',...Object.keys(bset().rates||{}),'IDR','USD'];data.expenses.forEach(e=>c.push(CUR(e.currency)));return[...new Set(c)].map(x=>[x,CURN[x]?x+' '+$t(CURN[x]):x])};
function coverOpts(){const seen=new Set(),o=[['',$t('不使用照片（純色封面）')]];data.days.forEach(d=>d.all.forEach(x=>(x.photos||[]).forEach(p=>{if(p.image&&!seen.has(p.image)){seen.add(p.image);o.push([p.image,`D${d.idx} · ${plain(p.title||x.ttl)}`])}})));const cur=(data.trip||{}).cover_image;if(cur&&!seen.has(cur)&&!/^https?:/.test(cur))o.push([cur,$t('目前的封面照片')]);return o}
function focusOpts(){const o=[['center',$t('置中')],['center 30%',$t('偏上')],['center 70%',$t('偏下')],['center top',$t('最上方')],['center bottom',$t('最下方')],['30% center',$t('偏左')],['70% center',$t('偏右')]],cur=(data.trip||{}).cover_focus;if(cur&&!o.some(x=>x[0]===cur))o.unshift([cur,`${$t('目前：{0}',cur)}`]);return o}


/* 景點表單：先貼連結 → 自動帶入名稱與位置；其餘收在「更多細節」 */
const TYPES=['景點','餐廳','咖啡','行程','交通','住宿','按摩','購物'];
const MORE=['travel_mode','note','reserve','book_url','food','booking','extra','rain','point_name'];
function locHtml(loc,msg){const ll=parseLatLng(loc);return ll?`<span class="locok">${$t('📍 已設定位置')} <small>${ll[0].toFixed(4)}, ${ll[1].toFixed(4)}</small></span><span class="locact"><button type="button" class="linkbtn" data-pick-map>${$t('在地圖上調整')}</button><button type="button" class="linkbtn" data-clear-loc>${$t('清除')}</button></span>${msg?`<small class="fh">${esc(msg)}</small>`:''}`
 :`<span class="locno">${$t('還沒有位置，不會出現在地圖上')}</span><span class="locact"><button type="button" class="linkbtn" data-find-name>${$t('用名稱搜尋')}</button><button type="button" class="linkbtn" data-pick-map>${$t('在地圖上點選')}</button></span>${msg?`<small class="fh">${esc(msg)}</small>`:''}`}
const typeL=t=>{const x=allItems().find(x=>plain(x.row.type)===t);return x?plain(x.type):I18.pick(null,'h',t,LANG)};
// 雨備的選項：不是雨備、自動（同一時段的那一站）、或指定這天的某一站。資料庫還沒有 backup_for 欄位時（沒跑過 17_rain_backup.sql）只能用自動
const hasBk=()=>!raw.items.length||'backup_for' in raw.items[0];
function bkOpts(v){const d=data.days.find(d=>d.id===+v.day_id);return[['',$t('不是，平常就會去')],['auto',$t('是，取代同一時段的那一站')],...(hasBk()&&d?d.all.filter(x=>x.id!==v.id&&PLAN.replaceable(x.row)).map(x=>[x.id,$t('是，取代 {0}',[x.range,x.ttl0].filter(Boolean).join(' '))]):[])]}
// 表單選的雨備 → 要存的欄位；舊寫法（時間、標題裡的記號）順便拿掉
function applyBk(row,sel,old){Object.assign(row,PLAN.tidy(row,v=>I18.keyOf('h',v)));
 if(!hasBk()){if(sel)row.time=(row.time||'')+'（雨備）';return row}
 const d=data.days.find(d=>d.id===row.day_id),ok=d&&d.all.some(x=>x.id===sel&&x.id!==old.id&&PLAN.replaceable(x.row));
 row.backup_for=!sel?null:ok?sel:'auto';return row}
function itemFormHtml(v,isNew){const F=FORMS.item.fields,f=k=>F.find(x=>x.k===k);
 const types=[...TYPES];if(v.type&&!types.includes(v.type))types.unshift(v.type);
 const bk=field({...f('backup'),options:bkOpts(v)},v.backup||'');
 const filled=MORE.filter(k=>String(v[k]||'').trim()).length;
 return `<label class="fl linkfl" for="f_map_url"><span>${$t('Google 地圖連結')}</span><small class="fh">${$t('在 Google 地圖按「分享」→「複製連結」，貼上後名稱和位置會自動帶入')}</small><input id="f_map_url" name="map_url" value="${esc(v.map_url||'')}" placeholder="${$t('貼上 https://maps.app.goo.gl/…')}" inputmode="url" autocomplete="off"></label>
<div class="locbox" id="locBox">${locHtml(v.loc)}</div><input type="hidden" id="f_loc" name="loc" value="${esc(v.loc||'')}">
${field(f('title'),v.title||'')}
<label class="fl" for="f_time"><span>${$t('時間')}</span><input id="f_time" name="time" value="${esc(v.time||'')}" placeholder="${$t('例：19:00 或 約 19:00–20:00')}" autocomplete="off"></label>
<fieldset class="fl chipset"><legend>${$t('類型')}</legend><div class="chipsel">${types.map(t=>`<label class="tchip"><input type="radio" name="type" value="${esc(t)}" ${t===v.type?'checked':''}><span>${esc(typeL(t))}</span></label>`).join('')}</div></fieldset>
${v.backup?bk:''}<details class="more"><summary>${$t('更多細節{0}',filled?`${$t('（已填 {0} 項）',filled)}`:'')}<small>${$t('說明、預訂、餐點、雨備、日期')}</small></summary><div class="moreb">
${field({...f('day_id'),options:dayOpts()},v.day_id)}${MORE.map(k=>(k==='rain'&&!v.backup?bk:'')+field(f(k),v[k]??'')).join('')}</div></details>`}
// 用其他語言編輯：表單顯示譯文，存檔時改過的欄位寫進這個語言的翻譯，原文不動；沒有中文的欄位（店名、網址）直接改本文
const edForm=(kind,row)=>{const F=FORMS[kind],T=TBL[kind];if(isSrc()||!row.id||kind==='budget')return F.toForm(row);const o=I18.localize(T,row,LANG);if(kind==='item')o.type=row.type;if(kind==='expense')o.category=row.category;return F.toForm(o)};
function mergeLang(kind,out,row){if(isSrc()||kind==='budget')return out;if(!row.id){if(out.time)out.time=I18.toSource(out.time);if(kind==='day')out.date=I18.toSource(out.date);return out}const T=TBL[kind],F=FORMS[kind],was=F.fromForm(Object.fromEntries(Object.entries(edForm(kind,row)).map(([k,v])=>[k,String(v??'')])),row),J=JSON.stringify,tr={...((row.i18n||{})[LANG]||{})};let hit=false;
 for(const c of Object.keys(I18.FIELDS[T].cols)){if((kind==='item'&&c==='type')||(kind==='expense'&&c==='category')||out[c]===undefined)continue;const src=row[c],v=out[c];
  if(J(v)===J(was[c])){out[c]=src;continue}
  const dt=(kind==='item'&&c==='time')||(kind==='day'&&c==='date');if(dt&&!I18.hasCJK(src))out[c]=I18.toSource(v);
  if(!I18.hasCJK(src)||!v||!v.length)continue;
  const base=dt?I18.toSource(v):src;out[c]=base;
  if(row.i18n===undefined){if(!dt)out[c]=v;continue}
  if(I18.hasCJK(base)&&I18.auto(base,LANG)!==v){tr[I18.keyOf(I18.kindOf(T,c),base)]=v;hit=true}}
 if(hit)out.i18n={...(row.i18n||{}),[LANG]:tr};return out}
// 存檔後還沒有翻譯的語言（用來提醒）
const needTr=(T,row)=>LANGS_ON.filter(l=>l!==I18.SOURCE&&row&&row.i18n!==undefined&&I18.texts(T,row).some(t=>I18.find(row,t.kind,t.value,l)==null));
function openEditor(kind,row,keep){if(!guard())return;const F=FORMS[kind];edState={kind,row:{...row}};const v=keep||edForm(kind,row);
 $('#edT').textContent=F.title(row);
 $('#edF').innerHTML=kind==='item'?itemFormHtml(v,!row.id):F.fields.map(f=>field(f.type==='select'?{...f,options:typeof f.options==='function'?f.options():f.options}:f,v[f.k]??'')).join('');
 $('#edErr').textContent='';$('#edDel').hidden=!row.id||kind!=='day';$('#edDel').textContent=$t('刪除這天');
 const dlg=$('#ed');if(!dlg.open)dlg.showModal();
 if(!keep){const first=kind==='item'?(row.id?$('#f_title'):$('#f_map_url')):$('#edF input,#edF textarea');if(first)first.focus()}}
function formVals(){const o={};new FormData($('#ed form')).forEach((v,k)=>o[k]=String(v));return o}
function setLoc(ll,msg){const i=$('#f_loc');if(!i)return;i.value=ll?`${ll[0]}, ${ll[1]}`:'';$('#locBox').innerHTML=locHtml(i.value,msg)}
let linkSeq=0;
async function onMapLink(u){const seq=++linkSeq,t=$('#f_title');u=u.trim();if(!u)return;
 if(!isMapLink(u)){$('#locBox').innerHTML=locHtml($('#f_loc').value,$t('這不像 Google 地圖連結，也可以直接填名稱再「用名稱搜尋」'));return}
 $('#locBox').innerHTML=`<span class="locno">${$t('讀取連結中…')}</span>`;
 const j=await resolveMapLink(u);if(seq!==linkSeq)return;
 if(j&&j.name&&t&&(!t.value.trim()||t.dataset.auto==='1')){t.value=j.name;t.dataset.auto='1'}
 if(j&&j.latlng)setLoc(j.latlng,j.approx?$t('位置是依名稱搜尋的結果，請在地圖上確認'):(j.name?`${$t('已帶入「{0}」的位置',j.name)}`:$t('已帶入位置')));
 else setLoc(parseLatLng($('#f_loc').value),$t('這個連結讀不到位置，可以「用名稱搜尋」或「在地圖上點選」'))}
let linkT;
$('#edF').addEventListener('input',e=>{if(e.target.id==='f_title')e.target.dataset.auto='';if(e.target.name!=='map_url')return;clearTimeout(linkT);const u=e.target.value;linkT=setTimeout(()=>onMapLink(u),e.inputType==='insertFromPaste'?0:500)});
$('#edF').addEventListener('click',async e=>{
 if(e.target.closest('[data-clear-loc]'))setLoc(null,$t('已清除位置'));
 if(e.target.closest('[data-find-name]')){const q=($('#f_title').value||'').trim();if(!q){$('#locBox').innerHTML=locHtml('',$t('請先填名稱'));$('#f_title').focus();return}
  $('#locBox').innerHTML=`<span class="locno">${$t('搜尋中…')}</span>`;const j=await api('q='+encodeURIComponent(q));
  if(j&&j.latlng)setLoc(j.latlng,`${$t('找到：{0}{1}，可在地圖上調整',j.label||q,j.nearby===false?$t('（離行程其他地點很遠，請確認）'):'')}`);else setLoc(null,`${$t('找不到「{0}」，請改貼 Google 地圖連結或在地圖上點選',q)}`)}
 if(e.target.closest('[data-pick-map]')){const keep=formVals(),st=edState,open=$('#edF details.more')?.open;$('#ed').close();startPick(ll=>{edState=st;keep.loc=`${ll[0]}, ${ll[1]}`;openEditor(st.kind,st.row,keep);if(open)$('#edF details.more').open=true;setLoc(ll,$t('已選好位置'))},()=>{edState=st;openEditor(st.kind,st.row,keep)})}});
// 依時間決定新項目的位置
const minutes=s=>{const m=plain(s).match(/(\d{1,2}):(\d{2})/);return m?+m[1]*60+ +m[2]:null};
function posForTime(dayId,time,selfId){const d=data.days.find(d=>d.id===dayId);const its=d?d.all.filter(x=>x.id!==selfId):[];const rows=its.map(x=>x.row);const tv=minutes(time);
 if(tv==null||!its.length)return nextPos(rows);const i=its.findIndex(x=>{const v=minutes(x.time);return v!=null&&v>tv});if(i<0)return nextPos(rows);
 const after=its[i].row.position,before=i>0?its[i-1].row.position:after-20;return(before+after)/2}
$('#edSave').onclick=async e=>{e.preventDefault();if(!edState)return;const F=FORMS[edState.kind],f=formVals(),err=F.check(f);if(err){$('#edErr').textContent=err;return}
 const row=mergeLang(edState.kind,F.fromForm(f,edState.row),edState.row),kind=edState.kind,isNew=!row.id;if(isNew){delete row.id}
 if(kind==='item'){const o=edState.row;delete row.backup;applyBk(row,f.backup||'',o);if(isNew||o.day_id!==row.day_id||minutes(o.time)!==minutes(row.time))row.position=posForTime(row.day_id,row.time,o.id);if(!row.map_url&&row.lat!=null)row.map_url=''}
 $('#edSave').disabled=true;
 try{if(!guard())return;const res=await save(TBL[kind],row);$('#ed').close();edState=null;
  if(kind==='item'){const it=findItem(res.id);if(it){if(showItem(it)&&it.day.idx===S.day){renderPanel();drawMap()}if(it.day.idx!==S.day)location.hash='d'+it.day.idx;setTimeout(()=>select(res.id,{open:true,scroll:true,pan:true}),80)}}
  if(kind==='day'&&isNew){const d=data.days.find(d=>d.id===res.id);if(d)location.hash='d'+d.idx}
  const nt=kind==='budget'?[]:needTr(TBL[kind],res);toast((isNew?$t('已新增'):$t('已儲存'))+(nt.length?`${$t('。{0} 還沒翻譯，請 AI「補齊翻譯」就會一起更新',nt.map(l=>I18.LANGS[l].label).join($t('、')))}`:''))}
 catch(err){$('#edErr').textContent=$t('儲存失敗：')+(err.message||err)}finally{$('#edSave').disabled=false}};
$('#edCancel').onclick=e=>{e.preventDefault();$('#ed').close();edState=null};
$('#edDel').onclick=e=>{e.preventDefault();if(!edState||edState.kind!=='day')return;const d=data.days.find(d=>d.id===edState.row.id);$('#ed').close();edState=null;if(d)delDay(d)};

/* ---------- 在地圖上選位置 ---------- */
function startPick(cb,cancel){S.picking=cb;S.pickCancel=cancel;$('#pickbar').hidden=false;document.documentElement.classList.add('picking');if(layout!=='desk')goSnap('peek');else if(!S.panel){}}
function endPick(){S.picking=null;S.pickCancel=null;$('#pickbar').hidden=true;document.documentElement.classList.remove('picking')}
$('#pickX').onclick=()=>{const c=S.pickCancel;endPick();if(c)c()};

/* ---------- 修改紀錄 ---------- */
const OPN={INSERT:'新增',UPDATE:'修改',DELETE:'刪除'},TBN={days:'日程',items:'項目',checks:'待辦',notes:'說明',trip:'封面與主題',expenses:'旅費'};
let histRows=[];
// 誰改的：Ben 用 Claude、Irene（網站）、網站（iPhone）
const actorLabel=a=>!a?'':a.via==='web'?(a.who?`${$t('{0}（網站）',a.who)}`:`${$t('網站{0}',a.device?`${$t('（{0}）',$t(a.device))}`:'')}`):a.who&&a.ai?`${$t('{0} 用 {1}',a.who,a.ai)}`:(a.who||a.ai||(a.via==='api'?'API':'AI'));
async function loadHistory(){const box=$('#histList');if(!box)return;
 let rows=null;try{const r=await fetch(API+'/api/auth?op=history&limit=60',{headers:authH(),cache:'no-store',credentials:'same-origin'});if(r.status===401){lockout();return}if(r.ok)rows=await r.json()}catch(e){}
 if(!Array.isArray(rows)){box.innerHTML=`<p class="simple">${$t('讀取失敗，請稍後再試。')}</p>`;return}histRows=rows;
 box.innerHTML=rows.length?`<ul class="hist">${rows.map((h,i)=>{const r=h.new||h.old||{};const cu=(raw[h.tbl]||[]).find(x=>String(x.id)===String(r.id)),src={i18n:{[LANG]:{...((cu&&cu.i18n||{})[LANG]||{}),...((r.i18n||{})[LANG]||{})}}};const name=plain(r.title?I18.pick(src,h.tbl==='items'?'h':'p',r.title,LANG):r.id);return `<li><span class="hm"><b>${$t(OPN[h.op]||h.op)}${isSrc()?'':' '}${$t(TBN[h.tbl]||h.tbl)}</b>${esc(name)}<small>${h.actor?`<span class="hby">${esc(actorLabel(h.actor))}</span> · `:''}${fmtTime(h.at)}${h.op==='UPDATE'?' · '+esc(diffText(h)):''}</small></span><button type="button" class="ebtn" data-restore="${i}">${h.op==='INSERT'?$t('撤銷新增'):$t('還原')}</button></li>`}).join('')}</ul>`:`<p class="simple">${$t('還沒有任何修改。')}</p>`}
const FN={time:'時間',title:'標題',type:'類型',note:'說明',reserve:'預訂狀態',book_url:'預訂連結',map_url:'地圖連結',food:'餐點',booking:'預訂方式',extra:'注意事項',rain:'雨天安排',backup_for:'雨備',lat:'位置',lng:'位置',position:'順序',day_id:'日期',done:'勾選',detail:'說明',paragraphs:'內容',date:'日期',area:'區域',breakfast:'早餐',map_note:'地圖備註',point_name:'地圖名稱',photos:'照片',subtitle:'副標',travelers:'同行',destination:'目的地',start_date:'出發日',end_date:'回程日',intro:'介紹',cover_image:'封面照片',cover_caption:'照片說明',cover_focus:'照片對齊',prep_title:'行前標題',prep_intro:'行前說明',amount:'金額',currency:'幣別',category:'類別',status:'狀態',tax:'稅服',paid_by:'付款人',budget:'匯率與人數',theme:'主題',travel_mode:'交通方式',i18n:'翻譯',languages:'語言',files:'附件'};
function diffText(h){const o=h.old||{},n=h.new||{};const ks=[...new Set(Object.keys(n).filter(k=>k!=='updated_at'&&JSON.stringify(o[k])!==JSON.stringify(n[k])).map(k=>$t(FN[k]||k)))];return ks.join($t('、'))||'—'}
async function restore(h){await writeApi({action:'undo',history_id:h.id});raw=await fetchRemote();cacheRaw();rebuild()}

/* ---------- events ---------- */
document.addEventListener('click',e=>{
 const lb=e.target.closest('[data-lang]');if(lb){setLang(lb.dataset.lang);return}
 const t=e.target.closest('[data-pick],[data-step],[data-photo],[data-showmap],[data-rain],[data-all],[data-go],[data-edit],[data-move],[data-del],[data-add],[data-editday],[data-editcheck],[data-delcheck],[data-addcheck],[data-editnote],[data-delnote],[data-addnote],[data-addexp],[data-bcat],[data-psheet],[data-pgjump],[data-push],[data-lock],[data-conn],[data-off],[data-psclose],[data-psedit],[data-editexp],[data-delexp],[data-editbudget],[data-addday],[data-restore],[data-copyai],[data-share],[data-copylink],[data-more],[data-psback],[data-copy],[data-aitab],[data-ptab],[data-edittrip],[data-scrollto]');
 if(!e.target.closest('.search,.msearch,#msBtn'))$$('.results').forEach(r=>r.classList.remove('show'));
 if(!e.target.closest('.dpick'))setDayMenu(false);else if(e.target.closest('#dmenu a'))setDayMenu(false);
 if(!t)return;const ds=t.dataset;
 if(ds.copyai!==undefined){copyAI();return}
 if(ds.share!==undefined){shareSite();return}
 if(ds.copylink!==undefined){copyLink();return}
 if(ds.more!==undefined){setDayMenu(false);S.sheet='more';openSheet();return}
 if(ds.psback!==undefined){backToMore();return}
 if(ds.copy){copyText(ds.copy,ds.copymsg||$t('已複製網址'));return}
 if(ds.aitab){S.aiTab=ds.aitab;renderPanel();return}
 if(ds.pgjump!==undefined){pgJump(ds.pgjump);return}
 if(ds.push){if(!PUSH.busy)(ds.push==='on'?pushOn:pushOff)();return}
 if(ds.lock){lockAction(ds.lock);return}
 if(ds.conn){connAct(ds.conn,ds.id);return}
 if(ds.off){({sw:offToggle,del:offRemove})[ds.off]();return}
 if(ds.psheet){intoTool(ds.psheet);if(['prep','notes','budget'].includes(ds.psheet)){S.ptab=ds.psheet;lsSet('bali-ptab',ds.psheet)}openSheet();return}
 if(ds.psclose!==undefined){closeSheet();return}
 if(ds.psedit!==undefined){sheetEdit();return}
 if(ds.bcat!==undefined){S.bcat=ds.bcat&&S.bcat!==ds.bcat?ds.bcat:null;renderPanel();const b=[...$$('.blegend [data-bcat]')].find(x=>x.dataset.bcat===(S.bcat||ds.bcat));if(b)b.focus({preventScroll:true});return}
 if(ds.scrollto==='prepList'){S.ptab=S.sheet='prep';openSheet();return}
 if(ds.scrollto){scrollInList(document.getElementById(ds.scrollto),'start');return}
 if(ds.edittrip!==undefined){openEditor('trip',{...DEFAULT_TRIP,...((raw.trip&&raw.trip[0])||{})});return}
 if(ds.pick)select(ds.pick,{toggle:true,pan:true});
 else if(ds.step)step(+ds.step);
 else if(ds.photo){const[id,i]=ds.photo.split('|');lightbox(id,+i)}
 else if(ds.showmap){select(ds.showmap,{pan:false});goSnap('peek');setTimeout(()=>focusMap(true),280)}
 else if(ds.rain!==undefined)rain();
 else if(ds.all!==undefined){S.all=!S.all;S.open=new Set();renderPanel()}
 else if(ds.go){const x=findItem(ds.go);closeSearch();if(!x)return;if(ds.wet!==undefined&&!x.day.rain){setRain(x.day,true);if(x.day.idx===S.day)drawMap()}if(x.day.idx===S.day){if(showItem(x))drawMap();select(ds.go,{open:true,scroll:true});if(layout!=='desk'&&S.snap==='peek')goSnap('half')}else location.hash=ds.go}
 else if(ds.edit){const x=findItem(ds.edit);if(x)openEditor('item',x.row)}
 else if(ds.move){const[id,k]=ds.move.split('|');moveItem(id,+k)}
 else if(ds.del)delItem(ds.del);
 else if(ds.add){const d=data.days.find(d=>String(d.id)===ds.add);if(d)openEditor('item',{day_id:d.id,position:nextPos(d.all.map(x=>x.row)),time:'',title:'',type:'',note:'',reserve:'',book_url:'',map_url:'',food:[],booking:[],extra:[],rain:[],photos:[],lat:null,lng:null,point_name:'',coord_key:''})}
 else if(ds.editday){const d=data.days.find(d=>String(d.id)===ds.editday);if(d){openEditor('day',d.row);$('#edDel').hidden=false}}
 else if(ds.addday!==undefined)openEditor('day',{position:nextPos(raw.days),date:'',title:'',area:'',note:'',breakfast:'',map_note:''});
 else if(ds.editcheck){const r=raw.checks.find(r=>r.id===ds.editcheck);if(r)openEditor('check',r)}
 else if(ds.delcheck){const r=raw.checks.find(r=>r.id===ds.delcheck);if(r)delRow('checks',r.id,I18.pick(r,'p',r.title,LANG))}
 else if(ds.addcheck!==undefined)openEditor('check',{position:nextPos(raw.checks),title:ds.addcheck?ds.addcheck+' ':'',detail:'',done:false});
 else if(ds.editnote){const r=raw.notes.find(r=>r.id===ds.editnote);if(r)openEditor('note',r)}
 else if(ds.delnote){const r=raw.notes.find(r=>r.id===ds.delnote);if(r)delRow('notes',r.id,I18.pick(r,'p',r.title,LANG))}
 else if(ds.addnote!==undefined)openEditor('note',{position:nextPos(raw.notes),title:'',paragraphs:[]});
 else if(ds.editexp){const r=(raw.expenses||[]).find(r=>r.id===ds.editexp);if(r)openEditor('expense',r)}
 else if(ds.delexp){const r=(raw.expenses||[]).find(r=>r.id===ds.delexp);if(r)delRow('expenses',r.id,I18.pick(r,'p',r.title,LANG))}
 else if(ds.addexp!==undefined){const rk=Object.keys(bset().rates||{});openEditor('expense',{position:nextPos(raw.expenses||[]),title:'',category:'其他',amount:null,currency:rk[0]||'TWD',tax:'',status:'estimate',paid_by:'',note:''})}
 else if(ds.editbudget!==undefined)openEditor('budget',(raw.trip&&raw.trip[0])||DEFAULT_TRIP);
 else if(ds.restore){const h=histRows[+ds.restore];if(h&&guard()){t.disabled=true;unlock().then(ok=>{if(!ok){t.disabled=false;return}return restore(h).then(()=>{toast($t('已還原'));loadHistory()})}).catch(err=>{t.disabled=false;toast(err.cancel?$t('沒有還原：修改需要密碼'):$t('還原失敗：')+(err.message||err))})}}});
document.addEventListener('change',e=>{const c=e.target.closest('[data-check]');if(!c)return;const r=raw.checks.find(r=>r.id===c.dataset.check);if(!r)return;if(!guard()){c.checked=!c.checked;return}const want=c.checked,id=String(r.id);if(LK.ok||LK.token||!LK.locked){ckTick(id,want);return}unlock().then(ok=>{if(!ok){c.checked=!want;return}ckTick(id,want)})});
document.addEventListener('keydown',e=>{
 const menu=$('#dmenu'),open=menu&&!menu.hidden;
 if(e.key==='Escape'&&S.picking){$('#pickX').click();return}
 if(e.key==='Escape'&&!$('#lb').open&&!$('#ed').open&&!$('#ps').open){const sOpen=S.search||document.querySelector('.results.show')!==null||!!$('#q').value||!!$('#mq').value;closeSearch();if(open){setDayMenu(false);$('#mlabel').focus()}else if(!sOpen&&!e.target.closest('input,textarea,select'))deselect()}
 if(e.key!=='ArrowDown'&&e.key!=='ArrowUp'&&e.key!=='Home'&&e.key!=='End')return;
 if(!open){if((e.key==='ArrowDown'||e.key==='ArrowUp')&&document.activeElement===$('#mlabel')){e.preventDefault();setDayMenu(true);const cur=$('#dmenu a[aria-current=page]')||$('#dmenu a');if(cur)cur.focus()}return}
 const items=[...menu.querySelectorAll('a')];if(!items.length)return;e.preventDefault();
 let i=items.indexOf(document.activeElement);
 if(e.key==='Home')i=0;else if(e.key==='End')i=items.length-1;else if(i<0)i=Math.max(0,items.findIndex(a=>a.getAttribute('aria-current')==='page'));else if(e.key==='ArrowDown')i=(i+1)%items.length;else i=i===0?items.length-1:i-1;
 items[i].focus()});
$('#fit').onclick=()=>S.day?fitDay():fitAll();
$('#zin').onclick=()=>map&&map.zoomIn();$('#zout').onclick=()=>map&&map.zoomOut();
$('#togglePanel').onclick=()=>{S.panel=!S.panel;renderChrome();if(map)setTimeout(()=>{map.invalidateSize();fitDay()},30)};
$('#mlabel').onclick=()=>setDayMenu($('#dmenu').hidden);
$('#mprev').onclick=()=>{setDayMenu(false);if(S.day===0)return;location.hash=S.day===1?'prep':'d'+(S.day-1)};$('#mnext').onclick=()=>{setDayMenu(false);if(S.day===N())return;location.hash='d'+(S.day+1)};
$('#mapbtn').onclick=()=>goSnap('peek');
async function toggleEdit(){if(!S.edit){if(!guard())return;if(!(await unlock()))return}S.edit=!S.edit;lsSet('bali-edit',S.edit?'1':'0');data.days.forEach(planDay);renderChrome();renderPanel();drawMap();const d=$('#ps');if(!d||!d.open)toast(S.edit?$t('編輯模式：每個項目下方可編輯、排序、刪除；地圖標記可拖動'):$t('已離開編輯模式'))}
$('#editT').onclick=toggleEdit;$('#editM').onclick=toggleEdit;
/* 照片和附件（PDF、截圖）共用同一個檢視器，操作完全一樣：
   內容用滿整個畫面，頁數、說明和按鈕是浮在上面的半透明小框。點一下收起或叫回小框，點兩下或兩指縮放，左右滑換下一個，返回鍵關閉 */
// 相簿：當天所有照片，從點的那張開始；手機左右滑、電腦方向鍵或箭頭切換
const LB={list:[],i:0};
function lightbox(id,i){const x=findItem(id);if(!x)return;const list=x.day.items.flatMap(it=>(it.photos||[]).map((p,k)=>({p,it,k,photo:true,kind:'img',z:1,pages:[]})));if(!list.length)return;
 LB.list=list;LB.i=Math.max(0,list.findIndex(o=>o.it.id===id&&o.k===i));lbMode('photo');
 $('#lbStage').innerHTML=list.map((o,j)=>`<div class="lbslide lbfile" role="group" aria-label="${j+1} / ${list.length}"><div class="lbdoc"><div class="lbpgs raw"><img src="${esc(o.p.image)}" alt="${esc(o.p.title||o.it.ttl)}" ${Math.abs(j-LB.i)>1?'loading="lazy"':''} decoding="async" draggable="false"></div></div></div>`).join('');
 list.forEach((o,j)=>{o.box=$('#lbStage').children[j].firstChild;fileGestures(o);o.ro=new ResizeObserver(()=>requestAnimationFrame(()=>fileFit(o)));o.ro.observe(o.box);photoReady(o)});
 const dlg=$('#lb');if(!dlg.open)dlg.showModal();history.pushState({...(history.state||{}),lb:1},'');const st=$('#lbStage');st.scrollLeft=LB.i*st.clientWidth;lbCap();st.focus({preventScroll:true})}
// 知道照片大小之後才能放大；讀不到時跟附件一樣說明原因，可以再試
function photoReady(o){const im=o.box.querySelector('img'),ready=()=>{if(!im.naturalWidth)return bad();o.w=im.naturalWidth;o.h=im.naturalHeight;o.pgs=im.parentNode;o.pgs.classList.remove('raw');fileFit(o)},
 bad=()=>fileMsg(o,$t('這張照片打不開，可能是網路不穩。'),()=>{o.box.innerHTML='<div class="lbpgs raw"></div>';const n=im.cloneNode();n.loading='eager';o.box.firstChild.append(n);n.src=o.p.image;photoReady(o)});
 if(im.complete&&im.naturalWidth)ready();else{im.onload=ready;im.onerror=bad}}
const lbBare=on=>{const d=$('#lb'),a=document.activeElement;if(on&&a&&a!==d&&d.contains(a)&&a.closest('button,a'))$('#lbStage').focus({preventScroll:true});d.classList.toggle('bare',on)}; // 收起浮動小框：縮放時收起，放大期間不會自己跑出來；點一下叫出或收起，回到原本大小就自動出現
function lbCap(){lbText();$('#lb').style.setProperty('--lbi',$('#lb .lbf').offsetHeight+'px')} // 說明框多高，長文件的最後就多留多少
function lbText(){const o=LB.list[LB.i];if(!o)return;if(LB.mode==='file'){fileCap(o);return}const p=o.p,t=p.title||o.it.ttl;$('#lbN').textContent=`${LB.i+1} / ${LB.list.length}`;$('#lbI').textContent=t===o.it.ttl?`DAY ${pad(o.it.day.idx)}`:`DAY ${pad(o.it.day.idx)} · ${o.it.ttl}`;$('#lbT').textContent=t;$('#lbC').textContent=(p.caption||'')+(p.credit?(p.caption?'\n':'')+p.credit:'');$('#lbS').hidden=!p.source;$('#lbS').href=p.source||'#';$('#lb').classList.toggle('zoomed',o.z>1);$('#lbPrev').disabled=LB.i===0;$('#lbNext').disabled=LB.i===LB.list.length-1}
function lbGo(k){const st=$('#lbStage'),j=Math.max(0,Math.min(LB.list.length-1,LB.i+k));if(j===LB.i)return;st.scrollTo({left:j*st.clientWidth,behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'})}
$('#lbStage').addEventListener('scroll',()=>{const st=$('#lbStage'),j=Math.round(st.scrollLeft/Math.max(1,st.clientWidth));if(j!==LB.i&&LB.list[j]){const old=LB.list[LB.i];LB.i=j;if(old){if(old.z>1)lbBare(false);fileZoom(old,1)}lbCap();if(LB.mode==='file')fileLoad(LB.list[j])}},{passive:true});
$('#lbPrev').onclick=()=>lbGo(-1);$('#lbNext').onclick=()=>lbGo(1);
$('#lb').addEventListener('keydown',e=>{if(e.key==='Tab')lbBare(false);if(fileKey(e))return;if(e.key==='ArrowLeft'){e.preventDefault();lbGo(-1)}else if(e.key==='ArrowRight'){e.preventDefault();lbGo(1)}else if(e.key==='Home'){e.preventDefault();lbGo(-LB.i)}else if(e.key==='End'){e.preventDefault();lbGo(LB.list.length)}});
addEventListener('resize',()=>{if($('#lb').open){const st=$('#lbStage');st.scrollLeft=LB.i*st.clientWidth}});
$('#lbX').onclick=()=>$('#lb').close();
/* ---------- 文件檢視：PDF 與截圖用同一個相簿視窗打開（照片的縮放也在這裡） ----------
   從主畫面打開的網站沒有瀏覽器按鍵，直接連到 PDF 會整頁空白又回不來，所以一律在網站裡看。
   檔案照舊向 /file/ 拿（伺服器會先檢查密碼）；PDF 由 pdf.js 一頁一頁畫，iPhone 上也看得到每一頁。 */
const PDFLIB='vendor/pdfjs/';let pdfLib=null;
const pdfOpt=base=>({cMapUrl:base+'cmaps/',cMapPacked:true,standardFontDataUrl:base+'fonts/',isEvalSupported:false,useWorkerFetch:false}); // 字型對照表由網頁自己拿，離線時 service worker 才接得住
const loadPdf=()=>pdfLib||(pdfLib=import('./'+PDFLIB+'pdf.min.mjs').then(m=>{m.GlobalWorkerOptions.workerSrc=new URL(PDFLIB+'pdf.worker.min.mjs',document.baseURI).href;return m}).catch(e=>{pdfLib=null;throw e}));
const FZ_MAX=5,FZ_TAP=2.5;
function lbMode(m){const f=m==='file';LB.mode=m;const d=$('#lb');d.classList.remove('zoomed','bare');d.setAttribute('aria-label',f?$t('檔案'):$t('照片'));d.setAttribute('aria-roledescription',f?$t('附件'):$t('相簿'));
 $('#lbX').setAttribute('aria-label',f?$t('關閉'):$t('關閉照片'));$('#lbPrev').setAttribute('aria-label',f?$t('上一個檔案'):$t('上一張'));$('#lbNext').setAttribute('aria-label',f?$t('下一個檔案'):$t('下一張'));$('#lbS').textContent=f?$t('開啟原檔 ↗'):$t('照片來源 ↗');$('#lbD').textContent=$t('分享或存檔');$('#lbD').hidden=true}
// 說明小字：行程的附件顯示哪一天哪一站，其他顯示所在的區塊
function fileCtx(a,path){const day=x=>`DAY ${pad(x.day.idx)} · ${x.ttl}`,r=a.closest('.row[id^="r-"]'),x=r&&findItem(r.id.slice(2));if(x)return day(x);
 const s=a.closest('details.det'),h=s&&s.querySelector('summary');if(h)return h.textContent.trim();
 const c=a.closest('.check'),t=c&&c.querySelector('strong');if(t)return t.textContent.trim();
 const y=allItems().find(x=>(x.files||[]).some(f=>fileHref(f.url).endsWith(path)));return y?day(y):''}
function openFile(a,path){const root=a.closest('.files')||a.closest('details.det')||a.closest('.check,.expw,.info')||a.parentNode,seen=new Set(),list=[];
 for(const l of root.querySelectorAll('a[href]')){const p=filePath(l);if(!p||seen.has(p))continue;seen.add(p);const n=l.querySelector('span:not([aria-hidden])'),t=l.classList.contains('fchip')&&n?n.textContent:l.textContent.replace(/↗\s*$/,'');list.push({path:p,far:l.origin===location.origin?'':l.href,title:t.trim()||$t('檔案'),note:l.classList.contains('fchip')&&l.title!==t?l.title:'',ctx:fileCtx(l,p),kind:/\.pdf$/i.test(p)?'pdf':'img',z:1,pages:[]})}
 if(!list.length)return;LB.list=list;LB.i=Math.max(0,list.findIndex(o=>o.path===path));lbMode('file');
 const st=$('#lbStage');st.innerHTML=list.map((o,j)=>`<div class="lbslide lbfile" role="group" aria-label="${j+1} / ${list.length}"><div class="lbdoc"></div></div>`).join('');
 list.forEach((o,j)=>{o.box=st.children[j].firstChild;fileGestures(o);o.ro=new ResizeObserver(()=>requestAnimationFrame(()=>fileFit(o)));o.ro.observe(o.box);o.box.addEventListener('scroll',()=>{if(o===LB.list[LB.i]&&o.pages.length>1)fileCap(o)},{passive:true})});
 const d=$('#lb');if(!d.open)d.showModal();history.pushState({...(history.state||{}),lb:1},'');
 st.scrollLeft=LB.i*st.clientWidth;lbCap();st.focus({preventScroll:true});fileLoad(list[LB.i])}
function filePage(o){const m=o.box.getBoundingClientRect(),y=m.top+m.height/2;let k=0;o.pages.forEach((p,i)=>{if(p.el.getBoundingClientRect().top<=y)k=i});return k+1}
function fileCap(o){$('#lbN').textContent=`${LB.i+1} / ${LB.list.length}`;$('#lbI').textContent=o.ctx;$('#lbT').textContent=o.title;
 $('#lbC').textContent=[o.note,o.kind==='pdf'?'PDF':o.kind==='img'?$t('圖片'):'',o.pages.length>1?$t('第 {0}／{1} 頁',filePage(o),o.pages.length):''].filter(Boolean).join(' · ');
 // 手機用系統分享（存到檔案、列印）；電腦另開新分頁。主畫面打開時不給原檔連結，免得又整頁空白
 const f=layout!=='desk'&&navigator.canShare&&o.file&&navigator.canShare({files:[o.file]});$('#lbD').hidden=!f;const far=o.st==='err'&&o.far;$('#lbS').hidden=!!f||(layout!=='desk'&&!far&&(standalone()||!o.st||o.st==='load'));$('#lbS').href=far||o.path;
 $('#lbPrev').disabled=LB.i===0;$('#lbNext').disabled=LB.i===LB.list.length-1;$('#lb').classList.toggle('zoomed',o.z>1)}
$('#lbD').onclick=()=>{const o=LB.list[LB.i];if(o&&o.file)navigator.share({files:[o.file]}).catch(()=>{})};
const fileMsg=(o,t,retry)=>{o.box.innerHTML=`<div class="lbst" role="status">${retry===null?'<i aria-hidden="true"></i>':''}<span>${t}</span>${retry?`<button type="button" class="chip">${$t('再試一次')}</button>`:''}</div>`;if(retry)o.box.querySelector('button').onclick=typeof retry==='function'?retry:()=>{o.st='';fileLoad(o)}};
async function fileLoad(o){if(o.st)return;o.st='load';const live=()=>LB.list.includes(o)&&$('#lb').open;fileMsg(o,$t('載入中…'),null);
 try{const r=await fetch(API+o.path,{credentials:'same-origin'});if(!live())return;
  if(r.status===401){$('#lb').close();lockout();return}
  if(!r.ok)throw new Error('HTTP '+r.status);
  const b=await r.blob(),head=new TextDecoder('latin1').decode(await b.slice(0,1024).arrayBuffer()),pdf=head.includes('%PDF-'),type=pdf?'application/pdf':b.type;if(!live())return;
  const ext=(o.path.match(/\.[a-z0-9]+$/i)||[''])[0];o.file=new File([b],(o.title.replace(/[\\/:*?"<>|\n]+/g,'-').slice(0,80)||'file')+ext,{type});
  if(pdf)await filePdf(o,b,live);else if(/^image\/(jpeg|png|webp|gif|avif)/.test(type))await fileImg(o,b,live);else throw Object.assign(new Error('type'),{no:true});
  if(!live())return;o.st='ok'}
 catch(e){if(!live())return;o.st='err';o.kind='';o.pages=[];o.pgs=null;const no=e.no||/^(PasswordException|InvalidPDFException)$/.test(e.name);if(no)o.st='no';fileMsg(o,no?$t('這個檔案沒辦法在這裡預覽。'):$t('這個檔案打不開，可能是網路不穩。'),!no)}
 if(o===LB.list[LB.i]){fileCap(o);[LB.list[LB.i+1],LB.list[LB.i-1]].forEach(n=>n&&fileLoad(n))}} // 目前這份好了再先讀左右兩份
async function fileImg(o,b,live){const im=new Image();o.url=URL.createObjectURL(b);im.src=o.url;im.alt=o.title;im.draggable=false;await im.decode();if(!live()){URL.revokeObjectURL(o.url);return}
 o.kind='img';o.w=im.naturalWidth;o.h=im.naturalHeight;o.pgs=document.createElement('div');o.pgs.className='lbpgs';o.pgs.append(im);o.box.replaceChildren(o.pgs);fileFit(o)}
async function filePdf(o,b,live){const L=await loadPdf(),base=new URL(PDFLIB,document.baseURI).href;
 const task=L.getDocument({data:await b.arrayBuffer(),...pdfOpt(base)});if(!live()){task.destroy();return}o.task=task;
 const doc=await task.promise,ps=[];for(let n=1;n<=doc.numPages;n++){const p=await doc.getPage(n);if(!live())return;const v=p.getViewport({scale:1});ps.push({p,w:v.width,h:v.height})}
 o.kind='pdf';o.w=Math.max(...ps.map(p=>p.w));o.h=ps[0].h*o.w/ps[0].w;o.pgs=document.createElement('div');o.pgs.className='lbpgs';
 ps.forEach((p,i)=>{p.el=document.createElement('div');p.el.className='lbpg';p.el.style.cssText=`width:${p.w/o.w*100}%;aspect-ratio:${p.w}/${p.h}`;p.el.setAttribute('role','img');p.el.setAttribute('aria-label',ps.length>1?`${o.title} · ${$t('第 {0} 頁',i+1)}`:o.title);o.pgs.append(p.el)});
 o.pages=ps;o.box.replaceChildren(o.pgs);fileFit(o);
 // 只畫看得到的附近幾頁，離開就放掉，頁數多也不會把手機記憶體用完
 o.io=new IntersectionObserver(es=>es.forEach(e=>{const p=ps.find(p=>p.el===e.target);p.on=e.isIntersecting;if(p.on)pageDraw(o,p);else pageDrop(p)}),{root:o.box,rootMargin:'60% 0px'});ps.forEach(p=>o.io.observe(p.el))}
function pageDrop(p){if(p.job){p.job.cancel();p.job=null}const c=p.el.firstChild;if(c){c.width=c.height=0;c.remove()}p.s=0}
async function pageDraw(o,p){const want=o.base*o.z*p.w/o.w*Math.min(3,devicePixelRatio||1)/p.w,s=Math.min(want,Math.sqrt(12e6/(p.w*p.h)));if(p.s&&Math.abs(p.s-s)<s*.02)return;if(p.job)p.job.cancel();
 const v=p.p.getViewport({scale:s}),c=document.createElement('canvas');c.width=Math.round(v.width);c.height=Math.round(v.height);
 const job=p.job=p.p.render({canvasContext:c.getContext('2d'),viewport:v});p.s=s;
 try{await job.promise;if(p.job!==job)return;p.job=null;const old=p.el.firstChild;p.el.replaceChildren(c);if(old)old.width=old.height=0}catch(e){if(p.job===job){p.job=null;p.s=0}}}
// 1 倍：單頁整張放進畫面，照片和文件都一樣；多頁或特別長的配合寬度往下捲（long：頭尾多留一段，捲到底時不會被浮動小框壓住）
function fileFit(o){if(!o||!o.pgs)return;const b=o.box,cs=getComputedStyle(b),w=b.clientWidth,h=b.clientHeight-parseFloat(cs.paddingTop)-parseFloat(cs.paddingBottom),r=o.w/o.h,one=o.pages.length<2&&(o.photo||r>=.45);b.classList.toggle('long',!one);
 o.base=one?Math.min(w,h*r):Math.min(w,900);if(o.kind==='img')o.base=Math.min(o.base,o.w*1.6);o.base=Math.floor(o.base);o.pgs.style.width=o.base*o.z+'px';fileSharp(o)}
function fileSharp(o){clearTimeout(o.rt);o.rt=setTimeout(()=>o.pages.forEach(p=>{if(p.on)pageDraw(o,p)}),160)}
// 以手指或游標的位置為中心縮放；at 是那個位置在內容裡的比例，觸控板連續縮放時整段沿用同一點，才不會越縮越偏
const fileAt=(o,x,y)=>{const a=o.pgs.getBoundingClientRect();return[(x-a.left)/a.width,(y-a.top)/a.height]};
function fileZoom(o,z,x,y,at){if(!o||!o.pgs)return;z=Math.max(1,Math.min(FZ_MAX,z));if(z<1.02)z=1;if(z===o.z&&!at)return;const b=o.box.getBoundingClientRect();if(x==null){x=b.left+b.width/2;y=b.top+b.height/2}
 const[fx,fy]=at||fileAt(o,x,y);if(z!==o.z){if(o===LB.list[LB.i])lbBare(z>1);o.z=z;o.pgs.style.width=o.base*z+'px';fileSharp(o)}
 const n=o.pgs.getBoundingClientRect();o.box.scrollLeft+=n.left+fx*n.width-x;o.box.scrollTop+=n.top+fy*n.height-y;$('#lb').classList.toggle('zoomed',z>1)}
const TAP={last:null,one:0,touch:-1e9,pinch:-1e9}; // 手指點一下：等一下看有沒有第二下。開始兩指縮放就不算
function fileGestures(o){const b=o.box;let drag=null,by='';
 // 滑鼠放大後可以拖著看
 b.addEventListener('pointerdown',e=>{by=e.pointerType;if(by==='mouse'){if(e.button===0&&o.pgs&&o.pgs.contains(e.target))drag={x:e.clientX,y:e.clientY,l:b.scrollLeft,t:b.scrollTop,m:false}}});
 b.addEventListener('pointermove',e=>{if(!drag||!(e.buttons&1))return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.hypot(dx,dy)>5)drag.m=true;if(drag.m&&o.z>1){b.scrollLeft=drag.l-dx;b.scrollTop=drag.t-dy}});
 // 點一下只收起或叫回小框，倍率不動；點兩下才放大或還原。手指、滑鼠、觸控板都一樣
 b.addEventListener('click',e=>{if(e.target.closest('button,a'))return;const m=drag&&drag.m,n=performance.now();drag=null;if(m||n-TAP.pinch<250)return;const on=!!o.pgs&&o.pgs.contains(e.target),off=$('#lb').classList.contains('bare');
  if(by==='mouse'&&n-TAP.touch>1000&&!on&&o.z===1&&!off){$('#lb').close();return} // 滑鼠點內容旁邊的空白：關閉（手指點的有時也會被報成滑鼠，所以看剛剛有沒有手指碰過）
  // 等一下看有沒有第二下，沒有才動小框，點兩下時小框就不會閃
  const p=TAP.last,two=p&&n-p.t<350&&Math.hypot(e.clientX-p.x,e.clientY-p.y)<40;clearTimeout(TAP.one);
  if(two){TAP.last=null;if(on)fileZoom(o,o.z>1?1:FZ_TAP,e.clientX,e.clientY)}else{TAP.last={t:n,x:e.clientX,y:e.clientY};TAP.one=setTimeout(()=>{TAP.last=null;lbBare(!$('#lb').classList.contains('bare'))},300)}})}
/* 兩指縮放：手機、平板的手指，和筆電的觸控板，照片和檔案都一樣。
   全部掛在檢視器最外層：手指或游標落在浮動小框上、或內容還在載入時，也不會變成放大整個網頁 */
(()=>{const d=$('#lb');let g=null,idle=0,ges=null,pin=null,fingers=0;
 // 每一段手勢記住兩指中間對到內容的哪一點，整段都讓那一點跟著手指走；z 是還沒取整的倍率，慢慢捏也累積得起來
 const start=(x,y)=>{const o=LB.list[LB.i];return o&&o.pgs?{o,z:o.z,x,y,at:fileAt(o,x,y)}:null},ok=g=>g&&g.o===LB.list[LB.i]&&g.o.pgs;
 const to=(g,z,x=g.x,y=g.y)=>{z=Math.max(1,Math.min(FZ_MAX,z));fileZoom(g.o,z,x,y,g.at);return z};
 // 放手時只差一點點就回到 1 倍，才不會看起來沒放大卻滑不到下一張
 const end=g=>{if(ok(g)&&g.o.z>1&&g.o.z<1.08)fileZoom(g.o,1)};
 // 手指：兩指一放上去就停掉原生捲動（第一指可能已經在滑了），全部離開才放回來；中途剩一指就改成拖著看
 const mid=t=>t.length>1?{d:Math.max(1,Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY)),x:(t[0].clientX+t[1].clientX)/2,y:(t[0].clientY+t[1].clientY)/2}:{d:0,x:t[0].clientX,y:t[0].clientY};
 const grab=t=>{const m=mid(t),s=start(m.x,m.y);pin={d:m.d,g:s}};
 const touch=e=>{const t=e.touches;fingers=t.length;TAP.touch=performance.now();if(pin&&!fingers)TAP.pinch=TAP.touch;if(!t.length||(e.type==='touchstart'&&t.length===1)){if(pin)end(pin.g);pin=null;d.classList.remove('pinch');return}
  if(e.type==='touchstart'&&t.length>1){if(e.cancelable)e.preventDefault();TAP.last=null;clearTimeout(TAP.one);if(!pin){d.classList.add('pinch');const st=$('#lbStage');st.scrollLeft=LB.i*st.clientWidth}}
  if(pin||t.length>1)grab(t)};
 ['touchstart','touchend','touchcancel'].forEach(t=>d.addEventListener(t,touch,{passive:false}));
 d.addEventListener('touchmove',e=>{if(!pin)return;if(e.cancelable)e.preventDefault();if(!ok(pin.g))return;const m=mid(e.touches);to(pin.g,pin.d&&m.d?pin.g.z*m.d/pin.d:pin.g.z,m.x,m.y)},{passive:false});
 // 觸控板（和 Ctrl＋滾輪）：Chrome、Edge、Firefox 送來的是帶 ctrlKey 的 wheel。滑鼠滾輪一格很大，換成固定的一小步
 d.addEventListener('wheel',e=>{if(!e.ctrlKey)return;e.preventDefault();if(ges)return;clearTimeout(idle);idle=setTimeout(()=>{end(g);g=null},250);
  if(!ok(g)||Math.hypot(e.clientX-g.x,e.clientY-g.y)>8)g=start(e.clientX,e.clientY);if(!g)return;
  const y=e.deltaMode||Math.abs(e.deltaY)>=80?Math.sign(e.deltaY)*22:e.deltaY;g.z=to(g,g.z*Math.exp(-y/100))},{passive:false});
 // Safari 的觸控板（Mac，和接觸控板的 iPad）是 gesture 事件。手指縮放時也會送，那邊上面已經處理，這裡只管沒有手指在螢幕上的時候
 d.addEventListener('gesturestart',e=>{e.preventDefault();ges=fingers?null:start(e.clientX,e.clientY)},{passive:false});
 d.addEventListener('gesturechange',e=>{e.preventDefault();if(!fingers&&ok(ges))to(ges,ges.z*e.scale)},{passive:false});
 d.addEventListener('gestureend',e=>{e.preventDefault();end(ges);ges=null},{passive:false});
 d.addEventListener('close',()=>{clearTimeout(idle);clearTimeout(TAP.one);TAP.last=null;g=ges=pin=null;fingers=0;d.classList.remove('pinch')})})();
// 鍵盤：上下捲動、＋－縮放；放大時左右鍵改成移動畫面
function fileKey(e){const o=LB.list[LB.i],b=o&&o.box;if(!b||e.metaKey||e.ctrlKey||e.altKey||(e.target.closest&&e.target.closest('button,a')&&(e.key===' '||e.key==='Enter')))return false;const h=b.clientHeight*.85;
 const mv={ArrowUp:[0,-80],ArrowDown:[0,80],PageUp:[0,-h],PageDown:[0,h],' ':[0,e.shiftKey?-h:h],...(o.z>1?{ArrowLeft:[-80,0],ArrowRight:[80,0]}:{})}[e.key];
 if(mv)b.scrollBy(mv[0],mv[1]);else if(e.key==='+'||e.key==='=')fileZoom(o,o.z*1.5);else if(e.key==='-')fileZoom(o,o.z/1.5);else if(e.key==='0')fileZoom(o,1);else return false;e.preventDefault();return true}
$('#lb').addEventListener('close',()=>{for(const o of LB.list){clearTimeout(o.rt);if(o.io)o.io.disconnect();o.ro.disconnect();o.pages.forEach(pageDrop);if(o.task)o.task.destroy();if(o.url)URL.revokeObjectURL(o.url)}
 LB.list=[];$('#lbStage').innerHTML='';$('#lb').classList.remove('zoomed','bare');if(history.state&&history.state.lb){psSkip=true;history.back()}});
document.addEventListener('click',e=>{if(e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;const a=e.target.closest&&e.target.closest('a[href]');if(!a||a.closest('#lb'))return;const p=filePath(a);if(!p)return;e.preventDefault();openFile(a,p)});
// iOS PWA（透明狀態列）回報的視窗高度會少一個狀態列高，底部因此空出一塊；改用實際螢幕高度
function fitApp(){const r=document.documentElement;if(!(navigator.standalone||matchMedia('(display-mode: standalone)').matches)){r.style.removeProperty('--apph');return}const el=document.getElementById('sat')||document.body.appendChild(Object.assign(document.createElement('div'),{id:'sat'}));el.style.cssText='position:fixed;visibility:hidden;pointer-events:none;padding-top:var(--sat)';const top=parseFloat(getComputedStyle(el).paddingTop)||0,ih=innerHeight,sh=innerWidth>ih?Math.min(screen.width,screen.height):Math.max(screen.width,screen.height);if(sh>ih&&sh-ih<=top+4)r.style.setProperty('--apph',sh+'px');else r.style.removeProperty('--apph')}
function relayout(){fitApp();const nl=L_(),changed=nl!==layout;layout=nl;document.documentElement.classList.toggle('touch',layout!=='desk');document.documentElement.classList.toggle('tab',layout==='tab');document.documentElement.classList.toggle('phone',layout==='phone');if(changed&&S._init){S.snap=defSnap();renderChrome();renderPanel()}applySnap(false);if(map){const before=map.getSize();map.invalidateSize(false);const after=map.getSize();if(changed||before.x!==after.x||before.y!==after.y)S.day?fitDay():fitAll()}placeToast()}
let rt;const onResize=()=>{clearTimeout(rt);rt=setTimeout(relayout,120)};addEventListener('resize',onResize);if(window.visualViewport)visualViewport.addEventListener('resize',onResize);
addEventListener('hashchange',()=>{closeSheet(true,true);route()});
addEventListener('popstate',()=>{if(psSkip){psSkip=false;return}if($('#lb').open&&!(history.state&&history.state.lb)){$('#lb').close();return}const d=$('#ps');if(d&&d.open&&!(history.state&&history.state.ps)){if(S.sheetBack&&!d.classList.contains('closing')){backToMore();history.pushState({...(history.state||{}),ps:1},'');return}closeSheet(true)}});
(()=>{const d=$('#ps');if(!d)return;
 d.addEventListener('cancel',e=>{e.preventDefault();if(S.sheetBack&&!d.classList.contains('closing'))backToMore();else closeSheet()}); // Esc：先回選單，再關閉
 d.addEventListener('click',e=>{if(e.target!==d)return;const b=d.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)closeSheet()});
 // 往下拖關閉：標題列隨時可拖；內容捲到最上面時往下拉也可以
 let y0=0,t0=0,dy=0,on=false,moved=false;
 const start=y=>{if(layout!=='phone')return;y0=y;t0=performance.now();dy=0;on=true;moved=false;d.style.transition='none'};
 const move=y=>{if(!on)return false;dy=Math.max(0,y-y0);if(dy>6)moved=true;d.style.transform=dy?`translateY(${dy}px)`:'';return dy>0};
 const stop=()=>{if(!on)return;on=false;const v=dy/Math.max(1,performance.now()-t0);if(dy>120||(dy>40&&v>.6)){closeSheet()}else{d.style.transition='transform .22s cubic-bezier(.2,.8,.2,1)';d.style.transform=''}};
 d.addEventListener('pointerdown',e=>{if(!e.target.closest('.psh')||e.target.closest('button'))return;if(layout!=='phone')return;start(e.clientY);d.setPointerCapture(e.pointerId)});
 d.addEventListener('pointermove',e=>{if(on&&e.target.closest&&d.hasPointerCapture(e.pointerId))move(e.clientY)});
 d.addEventListener('pointerup',stop);d.addEventListener('pointercancel',stop);
 d.addEventListener('click',e=>{if(moved){e.stopPropagation();e.preventDefault();moved=false}},true);
 // 內容區：已在頂端時往下拉
 d.addEventListener('touchstart',e=>{const pp=e.target.closest('#pp');if(pp&&pp.scrollTop<=0)start(e.touches[0].clientY)},{passive:true});
 d.addEventListener('touchmove',e=>{if(!on||!e.target.closest('#pp'))return;const pp=$('#pp');if(pp.scrollTop>0){on=false;d.style.transform='';return}if(move(e.touches[0].clientY))e.preventDefault()},{passive:false});
 d.addEventListener('touchend',e=>{if(e.target.closest('#pp'))stop()});
})();
addEventListener('online',()=>{online=true;VM.dead=0;refresh(0);if(VM.on)vmCheck();else if(map&&map._loaded)mapLayers.forEach(l=>l.redraw())}); // 恢復連線：離線時用上一層放大補的圖磚換成清楚的
addEventListener('offline',()=>{online=false;vmCheck();if(S.edit){S.edit=false;data.days.forEach(planDay);renderChrome();renderPanel();drawMap()}updateStatus()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&navigator.onLine)refresh(0)});

/* ---------- 離線瀏覽 / PWA ----------
   「⋯」選單裡的開關。打開時把沒有網路時會用到的東西都存進這台裝置：行程內容（本機快取）、文件、照片、峇里島地圖、檔案檢視器與字體。
   文件跟平常一樣向 /file/ 拿（伺服器先檢查密碼），只存在已經解鎖的裝置；登出、密碼改了就跟行程一起清掉。
   地圖用自己做的 offline/bali-map.bin（OpenStreetMap／Overture 開放資料）：線上圖磚的供應商不允許整批下載。 */
const OFFC='offline-v1',OFF_META='bali-offline',OFF_MAP='offline/bali-map.bin',OFF_VER='2026-12-16.1',OFF_BOX=[114.43,-8.93,115.74,-8.04];
const OFF={busy:false,stop:false,pct:0,scan:null,auto:0,wait:60000,fail:false};
// 這台裝置的離線紀錄：on 開關、at 上次全部存好的時間、bytes 大小、gone 伺服器上已經沒有的檔案（不再提醒）。舊版的紀錄沒有 on，存過就算打開
const offMeta=()=>{try{return JSON.parse(lsGet(OFF_META)||'null')}catch(e){return null}};
const offSet=p=>lsSet(OFF_META,JSON.stringify({...(offMeta()||{}),...p}));
const offOn=()=>{const m=offMeta();return !!m&&m.on!==false},offHas=()=>{const m=offMeta();return !!(m&&m.at)};
const offOK=()=>/^https?:$/.test(location.protocol)&&'serviceWorker' in navigator&&!!window.caches;
const inOffBox=ll=>ll[0]>=OFF_BOX[1]&&ll[0]<=OFF_BOX[3]&&ll[1]>=OFF_BOX[0]&&ll[1]<=OFF_BOX[2];
const offPins=()=>data.days.flatMap(d=>d.all.filter(x=>x.pt));
const mapKey=()=>new URL(OFF_MAP,document.baseURI).href+'?v='+OFF_VER;
// 要存的東西：從整份行程資料（含所有語言、須知、待辦）找出附件與照片
function offPlan(){const files=new Set(),pics=new Set();
 const txt=JSON.stringify(raw||{});
 for(const m of txt.matchAll(/(?:\/storage\/v1\/object\/public\/files|\/file)\/(\d{6}\/[0-9a-f]{24}\/[^\s"'<>\\)\]|]+)/g))files.add(new URL('/file/'+m[1],location.href).pathname);
 for(const m of txt.matchAll(/https?:\/\/[^\s"'<>\\)\]|]+\/storage\/v1\/object\/public\/(?!files\/)[^\s"'<>\\)\]|]+/g))pics.add(m[0]);
 const add=u=>{if(u&&typeof u==='string')try{pics.add(new URL(u,document.baseURI).href)}catch(e){}};
 add(coverOf(raw));((raw||{}).items||[]).forEach(x=>(x.photos||[]).forEach(p=>add(p&&p.image)));
 const jobs=[{k:'app',id:'app'},{k:'data',id:'data'}];if(offPins().some(x=>inOffBox(x.pt.latlng)))jobs.push({k:'map',id:'map'});
 files.forEach(p=>jobs.push({k:'file',id:p,name:decodeURIComponent(p.split('/').pop())}));pics.forEach(u=>jobs.push({k:'pic',id:u}));
 return jobs}
const offHit=async j=>{
 if(j.k==='app')return !!(await caches.match(new URL('index.html',document.baseURI).href,{ignoreSearch:true})&&await caches.match(new URL('app.js',document.baseURI).href,{ignoreSearch:true})&&await caches.match(new URL('offline-map.mjs',document.baseURI).href));
 if(j.k==='data')return cacheOK&&!!lsGet(CACHE_KEY);
 if(j.k==='map')return !!await(await caches.open(OFFC)).match(mapKey());
 if(j.k==='file')return !!await(await caches.open('files-v1')).match(j.id);
 return !!await caches.match(j.id,{ignoreVary:true})};
// 現在到底存了哪些：每次都看快取裡真的有沒有，不只看上次的紀錄（iPhone 空間不夠時系統可能會清掉）
async function offScan(){if(!offOK()||!raw)return null;const jobs=offPlan(),gone=new Set((offMeta()||{}).gone||[]);await Promise.all(jobs.map(async j=>{j.ok=await offHit(j).catch(()=>false);if(!j.ok&&gone.has(j.id))j.gone=true}));OFF.scan=jobs;offPaint();return jobs}
const offMiss=()=>(OFF.scan||[]).filter(j=>!j.ok&&!j.gone);
// none 關著、沒存過｜kept 關著、之前存的還在｜busy 下載中｜scan 還在檢查｜ready 都存好了｜part 打開著但有缺（行程加了新檔案、上次沒存完，或被系統清掉）
const offState=()=>OFF.busy&&!OFF.stop?'busy':!offOn()?offHas()?'kept':'none':!OFF.scan?'scan':offMiss().length?'part':'ready';
const offWho=k=>(OFF.scan||[]).filter(j=>j.k===k);
const mb=n=>n>=1e6?(n/1e6).toFixed(1)+' MB':Math.max(1,Math.round(n/1e3))+' KB';
// 還沒下載的有哪些，例如「2 份文件、1 張照片」
const offWhat=()=>{const m=offMiss(),n=k=>m.filter(j=>j.k===k).length,f=n('file'),p=n('pic');return[n('data')||n('app')?$t('行程與網站'):'',f?$t('{0} 份文件',f):'',p?$t('{0} 張照片',p):'',n('map')?$t('地圖'):''].filter(Boolean).join($t('、'))};
const offSub=()=>{const s=offState(),m=offMeta(),net=navigator.onLine;
 return s==='busy'?$t('下載中 {0}%，完成前先不要關掉網站',OFF.pct):s==='scan'?$t('檢查中…')
  :s==='part'?(net?$t('有內容還沒下載：{0}。請關掉再打開，重新下載一次。',offWhat()):$t('有內容還沒下載：{0}。連上網路後，關掉再打開就會重新下載。',offWhat()))
  :s==='ready'?(net?$t('已下載，{0}',fmtTime(m.at)):$t('現在沒有網路，看的是存好的內容'))
  :s==='kept'?$t('已關閉。{0} 存的還留著，打開會重新下載。',fmtTime(m.at)):$t('打開後，沒有網路也看得到行程、文件、照片和地圖。建議連 Wi-Fi。')};
function offRow(){const s=offState();return mRow('mOff','off',$t('離線瀏覽'),'data-off="sw"',{sw:s==='busy'||offOn(),sub:offSub(),warn:s==='part',bar:s==='busy'?OFF.pct:null})}
// 有東西沒下載時，「⋯」按鈕上也亮一個小點，不用打開選單才知道
function offPaint(){const p=offState()==='part';document.querySelectorAll('[data-more]').forEach(b=>{b.classList.toggle('offdue',p);b.setAttribute('aria-label',p?$t('更多，有內容還沒下載'):$t('更多'))});
 const d=$('#ps');if(d&&d.open&&(d.dataset.kind==='off'||d.dataset.kind==='more'))syncSheet()}
const getBlob=async(u,o={},ms=45000)=>{const c=new AbortController(),t=setTimeout(()=>c.abort(),ms);try{const r=await fetch(u,{...o,signal:c.signal});if(r.type==='opaque')return{r,b:null};if(!r.ok){const e=new Error('HTTP '+r.status);e.status=r.status;throw e}return{r,b:await r.blob()}}finally{clearTimeout(t)}};
const clean=(b,ct)=>new Response(b,{headers:{'Content-Type':ct||b.type||'application/octet-stream'}}); // 不帶 Vary 等標頭，離線時才一定對得上
// 等 service worker 接手這一頁：離線時由它從快取拿網站本身
async function offWorker(){const sw=navigator.serviceWorker,reg=await Promise.race([sw.ready,wait(20000).then(()=>{throw new Error('service worker')})]);
 // 網站剛更新過：等新版裝好再繼續，不然存進舊版快取的東西會跟著舊版一起被清掉
 await Promise.race([reg.update().catch(()=>{}),wait(5000)]);const nw=reg.installing||reg.waiting;if(nw&&nw.state!=='activated')await Promise.race([new Promise(r=>nw.addEventListener('statechange',()=>{if(nw.state==='activated'||nw.state==='redundant')r()})),wait(60000)]);
 if(!sw.controller)await Promise.race([new Promise(r=>sw.addEventListener('controllerchange',r,{once:true})),wait(6000)])}
const offJob={
 app:async()=>{await offWorker();for(let i=0;i<20&&!await offHit({k:'app'});i++)await wait(500);if(!await offHit({k:'app'}))throw new Error('shell');await loadPdf();await offFonts().catch(()=>{});return 0},
 data:async()=>{cacheRaw();if(!cacheOK){const e=new Error('storage');e.name='QuotaExceededError';throw e}return 0},
 map:async()=>{const{b}=await getBlob(mapKey()+'&fresh=1',{cache:'no-cache'},180000);if(b.size<1e5)throw new Error('map');const c=await caches.open(OFFC);for(const k of await c.keys())if(k.url!==mapKey())await c.delete(k);await c.put(mapKey(),clean(b));VM.D=null;return b.size},
 file:async j=>{const{r,b}=await getBlob(API+j.id+'?fresh=1',{credentials:'same-origin',cache:'no-store'});const ct=r.headers.get('Content-Type')||b.type;await(await caches.open('files-v1')).put(j.id,new Response(b,{headers:{'Content-Type':ct||'application/octet-stream','Cache-Control':'private, no-store'}}));if(/\.pdf$/i.test(j.id)||/pdf/.test(ct))await Promise.race([offPdf(b),wait(15000)]).catch(()=>{});return b.size},
 pic:async j=>{let g;try{g=await getBlob(j.id,{mode:'cors',credentials:'omit'})}catch(e){if(e.status)throw e;g=await getBlob(j.id,{mode:'no-cors'})}await(await caches.open('photos-v1')).put(j.id,g.b?clean(g.b,g.r.headers.get('Content-Type')):g.r);return g.b?g.b.size:0}};
// PDF 存好後先在背景讀過一遍：需要的中文字型對照表會跟著存下來，離線打開才不會缺字
async function offPdf(b){const L=await loadPdf(),base=new URL(PDFLIB,document.baseURI).href,task=L.getDocument({data:await b.arrayBuffer(),...pdfOpt(base)});try{const d=await task.promise;for(let i=1;i<=d.numPages;i++)await(await d.getPage(i)).getOperatorList()}finally{task.destroy()}}
// 標題字體：只存標題用得到的那幾塊。沒存到就用手機內建字體，不影響閱讀
async function offFonts(){const ln=$('#themeFonts');if(!ln)return;const{b}=await getBlob(ln.href),css=await b.text(),c=await caches.open('fonts-v1');await c.put(ln.href,clean(b,'text/css; charset=utf-8'));
 const ch=new Set([...JSON.stringify(['trip','days','items','checks','notes'].map(t=>(raw[t]||[]).map(x=>[x.title,x.subtitle,x.prep_title,x.notes_title,x.travelers,x.destination,x.translations]))),...'0123456789 ：・／'].map(x=>x.codePointAt(0))),us=new Set();
 for(const m of css.matchAll(/@font-face\s*\{([^}]*)\}/g)){const u=(m[1].match(/url\(([^)]+)\)/)||[])[1],rg=(m[1].match(/unicode-range:\s*([^;]+)/)||[])[1];if(!u)continue;
  if(!rg||rg.split(',').some(p=>{const[a,z]=p.trim().slice(2).split('-').map(h=>parseInt(h.replace(/\?/g,'0'),16)),e=z||parseInt(p.trim().slice(2).split('-')[0].replace(/\?/g,'F'),16);for(const x of ch)if(x>=a&&x<=e)return true;return false}))us.add(u.replace(/["']/g,''))}
 const q=[...us];await Promise.all(Array.from({length:6},async()=>{while(q.length){const u=q.pop();if(await c.match(u))continue;const g=await getBlob(u,{mode:'cors',credentials:'omit'},20000).catch(()=>null);if(g&&g.b)await c.put(u,clean(g.b,'font/woff2'))}}))}
/* force：全部重新下載（照片的網址換了才會是新照片，已經有的不重抓）；auto：背景補存行程新增的檔案，不跳提示。
   每一個都是抓到新的才蓋掉舊的，所以下載到一半斷線或關掉，之前存好的都還在 */
async function offSave({force=false,auto=false}={}){if(OFF.busy)return;if(!offOK()){toast($t('這個瀏覽器不支援離線瀏覽，請改用 Safari 或 Chrome'));return}
 if(!navigator.onLine){toast($t('目前離線，連上網路後再下載'));return}
 OFF.busy=true;OFF.stop=false;OFF.fail=false;OFF.pct=0;offPaint();const W={app:4,data:1,map:8,file:2,pic:1},had=offHas();let locked=false,full=false,bad=0;
 try{
  if(!auto){if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{});
   try{const nr=await fetchRemote();if(JSON.stringify(nr)!==JSON.stringify(raw)){raw=nr;synced=new Date();cacheRaw();rebuild()}else synced=new Date();updateStatus()}catch(e){if(e.locked){locked=true;return}if(sb)throw e}}
  const jobs=offPlan();await Promise.all(jobs.map(async j=>{j.ok=!(force&&j.k!=='pic')&&await offHit(j).catch(()=>false)}));OFF.scan=jobs;
  const todo=jobs.filter(j=>!j.ok),tot=todo.reduce((a,j)=>a+W[j.k],0)||1;let done=0,i=0;todo.sort((a,b)=>(b.k==='app')-(a.k==='app'));
  const tick=()=>{OFF.pct=Math.min(99,Math.round(done/tot*100));offPaint()};tick();
  const work=async one=>{while(i<todo.length&&!locked&&!OFF.stop){const j=todo[i++];
   for(let n=0;n<3;n++){try{await offJob[j.k](j);j.ok=true;break}catch(e){if(e.status===401){locked=true;break}if(e.name==='QuotaExceededError'){full=true;break}if(e.status===404||e.status===410){j.gone=true;break}if(n<2)await wait(600*(n+1));else console.warn('offline',j.id,e)}}
   done+=W[j.k];tick();if(one)return}};
  if(todo.length&&todo[0].k==='app')await work(true); // 先把網站本身存好，後面的才存得穩
  do await Promise.all(Array.from({length:4},()=>work()));while(i<todo.length&&!locked&&!OFF.stop);
  if(locked||OFF.stop)return;
  // 離線地圖改用自己的檔案後，舊版整批下載的圖磚用不到了
  if(jobs.some(j=>j.k==='map'&&j.ok))caches.delete('tiles-v1').catch(()=>{});
  bad=todo.filter(j=>!j.ok&&!j.gone).length;
  offSet({bytes:await offBytes(jobs),gone:jobs.filter(j=>j.gone).map(j=>j.id),...(bad&&had?{}:{at:Date.now()})})}
 catch(e){console.error(e);if(!auto)toast(had?$t('沒下載完，之前存的還在。確認網路後，關掉再打開'):$t('沒有下載完。確認網路後，關掉再打開'));OFF.fail=true}
 finally{const stop=OFF.stop;OFF.busy=OFF.stop=false;if(stop)OFF.fail=true;if(locked){lockout();return}if($('#gate')){caches.delete('files-v1').catch(()=>{});return}await offScan()}
 const miss=offMiss().length;if(miss)OFF.wait=Math.min(OFF.wait*3,36e5);else OFF.wait=60000;
 if(auto){if(miss)offTick()}else if(!OFF.fail)toast(full&&miss?$t('這台裝置空間不夠，有 {0} 個沒存到',miss):miss?$t('有 {0} 個沒存到，關掉再打開會再試一次',miss):bad?$t('網路不穩，有 {0} 個沒有重新下載，之前存好的還在',bad):$t('存好了，沒有網路也看得到'))}
async function offBytes(jobs){let n=0;for(const j of jobs)if(j.ok&&j.k!=='app'&&j.k!=='data'){const r=j.k==='map'?await(await caches.open(OFFC)).match(mapKey()):j.k==='file'?await(await caches.open('files-v1')).match(j.id):await caches.match(j.id,{ignoreVary:true});if(r&&r.type!=='opaque')n+=(await r.blob()).size}return n}
async function offRemove(){if(OFF.busy||!confirm($t('刪除這台裝置上存好的地圖、文件和照片？網站上的內容不受影響。')))return;
 try{localStorage.removeItem(OFF_META)}catch(e){}await Promise.all([OFFC,'files-v1','photos-v1','tiles-v1'].map(k=>caches.delete(k).catch(()=>{})));VM.D=null;vmCheck();await offScan();toast($t('已刪除這台裝置上的離線資料'))}
/* 開關。關掉只是停止更新，存好的先留著（飛機上誤按也不會變成什麼都沒有）；再打開就全部重新下載。要清空間在「離線內容」裡刪除 */
function offToggle(){if(OFF.busy&&!OFF.stop){OFF.stop=true;offSet({on:false});offPaint();return}
 if(offOn()){offSet({on:false});offPaint();return}
 if(!offOK()){toast($t('這個瀏覽器不支援離線瀏覽，請改用 Safari 或 Chrome'));return}
 if(!navigator.onLine){if(!offHas()){toast($t('目前離線，連上網路後再打開'));return}offSet({on:true});offScan();toast($t('目前離線，先用之前存好的內容'));return}
 offSet({on:true});if(OFF.busy){OFF.stop=false;offPaint();return}offSave({force:true})}
// 存過的裝置：行程後來加了檔案或照片，連上網時在背景補存
let offT=null;function offTick(ms=2500){if(!offOK())return;clearTimeout(offT);offT=setTimeout(async()=>{if(OFF.busy||$('#gate'))return;await offScan();if(offState()!=='part'||!navigator.onLine)return;const left=OFF.wait-(Date.now()-OFF.auto);if(left>0){offTick(left+500);return}OFF.auto=Date.now();offSave({auto:true})},ms)}
// 「離線內容」：這台裝置存了什麼、什麼時候存的
function offSheet(){const s=offState(),n=k=>offWho(k).length,ok=k=>offWho(k).filter(j=>j.ok).length,far=[...new Map(offPins().filter(x=>!inOffBox(x.pt.latlng)).map(x=>[x.pt.latlng.join(),x])).values()];
 const st=k=>{const a=ok(k),b=n(k);return !b?'':s==='none'&&a<b?'':a===b?'ok':s==='busy'?'go':a?'part':'no'};
 const li=(state,t,sub,val='')=>`<li data-s="${state}"><i aria-hidden="true">${state==='ok'?'✓':state==='go'?'…':state==='part'||state==='no'?'!':'·'}</i><span><b>${t}</b><small>${sub}</small></span><em>${val}</em></li>`;
 const cnt=k=>n(k)?`${ok(k)} / ${n(k)}`:'—',sy=+lsGet('bali-synced')||0,D=data.days.length;
 const names=s==='part'?offMiss().filter(j=>j.k==='file').map(j=>j.name):[];
 return{kind:'off',title:$t('離線內容'),body:sheetBody('off',`<section class="aibox offbox">${mCard(offRow())}
 <ul class="offl">${li(st('data'),$t('行程、待辦、須知與旅費'),sy?$t('內容更新到 {0}',fmtTime(sy)):$t('包含地址、電話與兩種語言'),$t('{0} 天',D))}${li(st('file'),$t('文件與憑證'),$t('簽證、票券、付款證明等附件'),cnt('file'))}${li(n('map')?st('map'):'',$t('峇里島地圖'),n('map')?$t('全島與佩尼達島的道路、診所、藥局、超商、提款機'):$t('這個目的地還沒有離線地圖'),'')}${li(st('pic'),$t('照片'),$t('每一站的照片'),cnt('pic'))}${li(st('app'),$t('網站與檔案檢視器'),$t('沒有網路也能直接打開'),'')}</ul>
 ${names.length?`<p class="offbad">${$t('還沒存到：')}${esc(names.join($t('、')))}</p>`:''}
 ${offHas()&&s!=='busy'?`<div class="prow"><button type="button" class="chip" data-off="del">${$t('刪除離線資料')}</button></div>`:''}
 <h3>${$t('離線時')}</h3><ul class="offn"><li>${$t('只能查看，不能修改或勾選，所以不會有改了卻沒存到的情況。')}</li><li>${$t('導航還是要靠 Google 地圖：先在 Google 地圖 App 下載峇里島的離線地圖。')}</li>${far.length&&n('map')?`<li>${$t('不在離線地圖裡的地點：{0}',esc(far.map(x=>x.pt.name).join($t('、'))))}</li>`:''}${isIOS()&&!standalone()?`<li>${$t('這裡存的只有這個瀏覽器能用。如果平常從主畫面圖示打開，請在那邊也打開一次。')}</li>`:''}<li>${$t('登出，或密碼改了之後連上網，存好的行程和文件會從這台裝置清掉。')}</li></ul></section>`)}}
function initOffline(){
 if(!/^https?:$/.test(location.protocol))return;
 if('serviceWorker' in navigator){navigator.serviceWorker.register('sw.js').then(()=>pushSync()).catch(()=>{});navigator.serviceWorker.addEventListener('message',e=>{if(e.data&&e.data.type==='trip-updated')refresh(0,true)})}
 vmCheck();offScan().catch(()=>{});offTick()}
addEventListener('online',()=>{offPaint();offTick()});addEventListener('offline',offPaint);

/* ---------- 禁用頁面縮放（iOS Safari 會忽略 viewport 設定，需攔截手勢；地圖用 touch 事件，不受影響） ---------- */
['gesturestart','gesturechange','gestureend'].forEach(t=>document.addEventListener(t,e=>e.preventDefault(),{passive:false}));

/* ---------- 啟動 ---------- */
// 即時同步：資料庫只廣播「有東西改了」（不含內容），收到後向伺服器重新讀；另外回到網頁時與每分鐘也檢查一次
let rtOn=false;
function startRealtime(){if(rtOn)return;rtOn=true;
 if(sb){try{const ch=sb.channel('trip-changes');ch.on('broadcast',{event:'change'},()=>refresh(300,true));TABLES.forEach(t=>ch.on('postgres_changes',{event:'*',schema:'public',table:t},()=>refresh(300,true)));ch.subscribe()}catch(e){}}
 const poll=()=>{if(document.visibilityState==='visible'&&navigator.onLine&&raw&&!$('#gate'))refresh(0,true)};
 document.addEventListener('visibilitychange',poll);addEventListener('online',poll);setInterval(poll,60000)}
function migrateLocalChecks(){const old=lsGet('bali-prep-v1');if(!old||lsGet('bali-prep-migrated'))return;let saved={};try{saved=JSON.parse(old)}catch(e){}
 const todo=raw.checks.filter(c=>saved[c.id]&&!c.done);lsSet('bali-prep-migrated','1');if(todo.length&&sb)Promise.all(todo.map(c=>writeApi({action:'update',table:'checks',id:c.id,patch:{done:true}},{quiet:true}))).then(()=>refresh(0)).catch(()=>{})}
// 第一次打開（或快取被系統清掉）又連不上：留在開啟畫面，自動重試，也可以自己按
let retryOn=false;
function bootRetry(){const sp=$('#splash');if(!sp||retryOn)return;retryOn=true;
 const box=document.createElement('div');box.className='spmsg';box.setAttribute('role','status');box.innerHTML=`<p>${$t('連不上行程資料，正在重試…')}</p><button type="button" class="pill">${$t('再試一次')}</button>`;sp.append(box);
 let busy=false;const go=async()=>{if(busy)return;busy=true;try{const nr=await Promise.race([fetchRemote(),wait(12000).then(()=>{throw new Error('timeout')})]);clearInterval(iv);removeEventListener('online',go);raw=nr;cacheRaw();box.remove();retryOn=false;await boot()}catch(e){if(e.locked){clearInterval(iv);removeEventListener('online',go);lockout()}}finally{busy=false}};
 const iv=setInterval(go,5000);addEventListener('online',go);box.querySelector('button').onclick=go}
async function boot(){
 clearTimeout(window._bt);paintStatic();
 try{const c=lsGet(CACHE_KEY);if(c)raw=JSON.parse(c)}catch(e){}
 // 沒有快取（第一次打開）時先等正式資料，不要先畫範本 seed.json 的舊封面再跳成真的；讀不到才用範本
 let fresh=false,late=null;const cached=!!raw;
 if(!raw&&navigator.onLine){try{raw=await Promise.race([fetchRemote(),new Promise((_,no)=>setTimeout(()=>no(new Error('timeout')),6000))]);cacheRaw();synced=new Date();online=true;fresh=true}catch(e){raw=null;if(e.locked){lockout();return}}}
 // 有快取：開啟畫面還在時先等一下最新資料，等得到就直接畫新的，不會先閃出上次的封面；網路慢才先畫快取
 else if(raw&&navigator.onLine){late=fetchRemote();late.catch(()=>{});try{const nr=await Promise.race([late,wait(1500).then(()=>null)]);if(nr){raw=nr;cacheRaw();synced=new Date();online=true;fresh=true}}catch(e){if(e.locked){lockout();return}}}
 // 這個網站需要密碼、這台裝置又沒有資料：不顯示範本，直接請輸入密碼
 if(!raw&&LK.vlocked){lockout();return}
 // 有資料庫的網站連不上時請使用者重試，不要拿範本（舊封面、舊行程）充數
 if(!raw&&CFG.url){bootRetry();return}
 if(!raw){try{raw=await (await fetch('seed.json')).json()}catch(e){raw={days:[],items:[],checks:[],notes:[]}}}
 raw.trip=raw.trip||[];if(!/^#d\d/.test(location.hash))await preCover(coverOf(raw),1200);
 build(raw);relayout();initMap();route();if(navigator.onLine)authStatus();document.documentElement.classList.remove('booting');setTimeout(()=>{const sp=$('#splash');if(sp)sp.remove()},400);initOffline();
 if(fresh){reroute();migrateLocalChecks();startRealtime();updateStatus();needRoutes()}
 else if(navigator.onLine){try{const nr=await(late||fetchRemote()),same=cached&&JSON.stringify(nr)===JSON.stringify(raw);if(!S.day&&coverOf(nr)!==coverOf(raw))await preCover(coverOf(nr),3000);raw=nr;synced=new Date();online=true;if(same){updateStatus();needRoutes()}else{cacheRaw();rebuild();reroute()}migrateLocalChecks()}catch(e){if(e.locked){lockout();return}online=false;updateStatus()}startRealtime()}
 else{online=false;if(S.edit){S.edit=false;data.days.forEach(planDay);renderChrome();renderPanel();drawMap()}updateStatus()}}
boot().catch(e=>{document.documentElement.classList.remove('booting');console.error(e)});

/* ---------- WebMCP：瀏覽器內的 AI 助理可直接呼叫（實驗性標準，不支援時略過） ---------- */
(async()=>{const mc=document.modelContext||navigator.modelContext;if(!mc||!mc.registerTool)return;
 try{const rpc=async(method,params)=>(await (await fetch(API+'/api/mcp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})).json()).result;
  const{tools}=await rpc('tools/list');
  tools.forEach(t=>{try{mc.registerTool({name:t.name,description:t.description,inputSchema:t.inputSchema,annotations:t.annotations,execute:async args=>{const r=await rpc('tools/call',{name:t.name,arguments:args||{}});refresh(0);return r}})}catch(e){}})}catch(e){}})();
(function(){const n=$('#days');if(!n)return;
 n.addEventListener('scroll',()=>dayOverflow(false),{passive:true});
 n.addEventListener('wheel',e=>{if(Math.abs(e.deltaY)>Math.abs(e.deltaX)){e.preventDefault();n.scrollBy({left:e.deltaY,behavior:'auto'})}},{passive:false});
 $('#dscrL').onclick=()=>n.scrollBy({left:-n.clientWidth*.7,behavior:'smooth'});
 $('#dscrR').onclick=()=>n.scrollBy({left:n.clientWidth*.7,behavior:'smooth'});
 addEventListener('resize',()=>dayOverflow(true));
 if(window.ResizeObserver)new ResizeObserver(()=>dayOverflow(false)).observe(n)})();
