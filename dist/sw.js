/*DEMO: 測試用。/__off 斷網；/__block 擋下含這段文字的網址；/__old 這幾個檔案改給舊版；/__data 換掉行程資料；/__slow 每個請求慢幾毫秒 */
const _f=self.fetch.bind(self),_t=async k=>{const r=await (await caches.open('__test')).match('/__'+k);return r?r.text():''};
self.fetch=async(...a)=>{const url=new URL(typeof a[0]==='string'?a[0]:a[0].url,location.href);if(await _t('off'))throw new TypeError('offline (test)');
 const b=await _t('block');if(b&&url.href.includes(b))throw new TypeError('blocked (test)');const s=await _t('slow');if(s&&/file|offline\//.test(url.pathname))await new Promise(r=>setTimeout(r,+s));
 const c=await caches.open('__log');await c.put('/__n/'+Date.now()+Math.random()+'?'+url.pathname,new Response(''));
 const o=await _t('old');if(o&&url.origin===location.origin){const p=url.pathname==='/'?'/index.html':url.pathname;if(o.split(',').includes(p))return _f('/old'+p+'_')}
 return _f(...a)};
self.addEventListener('fetch',e=>{const u=new URL(e.request.url),img=e.request.destination==='image';
 if(u.origin===location.origin&&u.pathname==='/api/auth'){e.stopImmediatePropagation();e.respondWith((async()=>{if(await _t('off'))return Response.error();const op=u.searchParams.get('op');
  if(op==='status'&&!(await _t('why')))return Response.json({locked:true,view_locked:true,can_edit:true,can_view:true});
  const J=(o,s=200)=>Response.json(o,{status:s}),why=await _t('why');
  if(op==='status'&&why)return J({locked:true,view_locked:true,can_edit:false,can_view:false,ended:why});if(op==='data'&&why)return J({error:'x',locked:true,ended:why},401);
  if(op==='conns'){const v=await _t('conns');return v?J({locked:true,rows:JSON.parse(v)}):J({error:'x'},+(await _t('connerr'))||500)}
  if(op==='conn'){const b=await e.request.json(),v=JSON.parse(await _t('conns')),r=v.find(x=>x.id===b.id),c=await caches.open('__test'),put=x=>c.put('/__conns',new Response(JSON.stringify(x)));if(!r)return J({error:'x'},404);if(b.action==='label'){r.label=b.label;await put(v);return J({ok:true})}if(r.state==='ok'&&b.current_password!=='test')return J({error:'x'},401);await put(v.filter(x=>x!==r));return J({ok:true})}
  if(op==='logout')return J({ok:true});
  if(op==='history')return Response.json([]);
  if(op==='data'){const d=await _t('data');if(d)return new Response(d,{headers:{'Content-Type':'application/json'}})}return _f(e.request)})());return}
 if(u.origin===location.origin&&u.searchParams.has('fresh')){e.stopImmediatePropagation();e.respondWith(self.fetch(e.request));return}
 if(e.request.method!=='GET'||(u.origin===location.origin&&/^\/(api\/|mcp$|ai$)/.test(u.pathname))||(u.origin!==location.origin&&!img&&!/arcgisonline|fonts\.g|\/storage\/v1/.test(u.href))){e.stopImmediatePropagation();e.respondWith(_t('off').then(o=>o?Response.error():_f(e.request)))}});
const VERSION = 'v102';
const SHELL = `shell-${VERSION}`;
const TILES = 'tiles-v1'; // 圖磚快取跨版本保留
const PHOTOS = 'photos-v1';
const FILES = 'files-v1'; // 附件（落地簽、票券等）：看過一次之後離線也打得開；登出或密碼改了會清掉
const FONTS = 'fonts-v1'; // 主題的 Google Fonts，離線也能顯示
const VENDOR = 'vendor-v1'; // PDF 的中文字型對照表：用到才存，跨版本保留
// offline-v1：離線瀏覽存的地圖，由網頁自己讀寫，這裡不碰
const TILE_HOST = 'server.arcgisonline.com';
const CORE = ['./', './index.html', './app.js', './i18n.js', './i18n-ui.js', './config.js', './themes.js', './offline-map.mjs', './vendor/supabase.js', './vendor/pdfjs/pdf.min.mjs', './vendor/pdfjs/pdf.worker.min.mjs', './seed.json', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png', './img/0412e7fc22f86ffd.webp', './img/0885af984e126684.webp', './img/1efa56162060cad3.webp', './img/393f869237631466.webp', './img/44d2650b82a60bbe.webp', './img/4bb12cb1589e17e4.webp', './img/5f84d6ba4e9f6605.webp', './img/686f2aa5355b04be.webp', './img/6ef9eade48d4f874.webp', './img/7f7bc1fb38c871d6.webp', './img/87c7e2e1df829e99.webp', './img/8df82cfc2f871ac7.webp', './img/931ee2b3bbff4c81.webp', './img/94366815ae137b6f.webp', './img/a543c7c30989ae21.webp', './img/af3bf6480178fd4c.webp', './img/b63b6db99a7578bd.webp', './img/b8a34eb832d5f4db.webp', './img/bbeea4839c9b4453.webp', './img/c9a5fa1b70c15209.webp', './img/d4c63de28272f001.webp', './img/ff9e41302199bdcb.webp'];
const BLANK = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith('shell-') && k !== SHELL).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// 網路優先；訊號差時逾時改用快取
async function networkFirst(req, ms, key) {
  const cache = await caches.open(SHELL);
  try {
    const res = await Promise.race([fetch(req), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
    if (res.ok) { cache.put(key || req, res.clone()); return res; }
    // 伺服器回錯誤（404／5xx）時，有快取就用快取，避免整個 App 變成錯誤頁
    const hit = await cache.match(key || req, { ignoreSearch: true });
    return hit || res;
  } catch (err) {
    const hit = await cache.match(key || req, { ignoreSearch: true });
    if (hit) return hit;
    throw err;
  }
}
// 快取優先（圖磚、照片）
async function cacheFirst(req, name, blankOnFail) {
  const cache = await caches.open(name);
  const hit = await cache.match(req, { ignoreVary: true });
  // 舊版存的圖磚是 opaque，網頁用 CORS 讀會失敗：有網路就換成可讀的版本，沒網路就讓網頁改用一般圖片載入
  const stale = hit && hit.type === 'opaque' && req.mode === 'cors';
  if (hit && !stale) return hit;
  try {
    const res = await fetch(req);
    if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
    return res;
  } catch (err) {
    if (stale) throw err;
    if (blankOnFail) return new Response(BLANK, { headers: { 'Content-Type': 'image/png' } });
    throw err;
  }
}

// 附件：/file/<路徑> 由伺服器確認看得到網站後，轉到幾分鐘內有效的下載網址。
// 拿到內容後用原本的 /file/ 網址存起來（不存會過期的下載網址），離線時用存下來的。
async function privateFile(req) {
  const cache = await caches.open(FILES);
  const key = new URL(req.url).pathname;
  const saved = await cache.match(key);
  try {
    // 訊號很差時不要一直等：存過的檔案最多等 4 秒就先給存好的那份
    const net = fetch(req.url, { credentials: 'same-origin', cache: 'no-store' });
    const res = await (saved ? Promise.race([net, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000))]) : net);
    if (res.ok) {
      const body = await res.blob();
      const out = new Response(body, { headers: { 'Content-Type': res.headers.get('Content-Type') || body.type || 'application/octet-stream', 'Cache-Control': 'private, no-store' } });
      cache.put(key, out.clone());
      return out;
    }
    if (res.status === 401 || res.status === 404) { await cache.delete(key); return res; } // 沒有權限或檔案刪了：不再給舊的
    return (await cache.match(key)) || res;
  } catch (err) {
    if (saved) return saved;
    return fetch(req); // 讀不到內容（例如跨網域限制）：照一般連結打開
  }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // 離線瀏覽重新下載（?fresh=1）：一定要拿到伺服器上的，不要拿存好的那份充數
  if (url.origin === location.origin && url.searchParams.has('fresh')) return;
  if (url.hostname === TILE_HOST) return e.respondWith(cacheFirst(req, TILES, true));
  if (url.pathname.includes('/storage/v1/object/public/')) return e.respondWith(cacheFirst(req, PHOTOS, false));
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') return e.respondWith(cacheFirst(req, FONTS, false));
  if (url.origin === location.origin && url.pathname.startsWith('/file/')) return e.respondWith(privateFile(req));
  // 其他網站的照片：平常照舊向網路拿，離線時用「離線瀏覽」存的那份
  if (url.origin !== location.origin && req.destination === 'image') return e.respondWith(fetch(req).catch(() => caches.match(req.url, { ignoreVary: true }).then(h => h || Response.error())));
  if (url.origin === location.origin && /\/vendor\/pdfjs\/(cmaps|fonts)\//.test(url.pathname)) return e.respondWith(cacheFirst(req, VENDOR, false));
  if (url.origin !== location.origin || /^\/(api\/|mcp$|ai$|llms\.txt$)/.test(url.pathname)) return;
  if (req.mode === 'navigate' && (url.pathname === '/' || url.pathname === '/index.html')) return e.respondWith(networkFirst(req, 2500, './index.html'));
  if (url.pathname.startsWith('/img/')) return e.respondWith(caches.match(req).then(h => h || fetch(req)));
  e.respondWith(networkFirst(req, 2500));
});

// 更新通知：伺服器推來「行程有更新」，點了打開（或切回）網站
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data && e.data.text() }; }
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || '行程有更新', {
      body: d.body || '有人修改了行程', tag: d.tag || 'trip-update', renotify: true,
      icon: './icon-192.png', badge: './icon-192.png', data: { url: d.url || './' },
    }),
    self.clients.matchAll({ type: 'window' }).then(cs => cs.forEach(c => c.postMessage({ type: 'trip-updated' }))),
  ]));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const c = cs.find(c => new URL(c.url).origin === self.location.origin);
    if (c) return c.focus();
    return self.clients.openWindow(url);
  }));
});
// 訂閱過期或被瀏覽器換掉時，自動重新訂閱
self.addEventListener('pushsubscriptionchange', e => {
  e.waitUntil((async () => {
    const { publicKey } = await (await fetch('/api/push')).json();
    const raw = atob((publicKey + '='.repeat((4 - publicKey.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
    const sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, c => c.charCodeAt(0)) });
    await fetch('/api/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'subscribe', sub: sub.toJSON() }) });
  })());
});
