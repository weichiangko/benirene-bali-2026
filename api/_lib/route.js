// 依當天地點順序計算開車與步行路線（OSRM），存進 days.route_geometry。
// route_sig 記錄計算時的地點組合；網頁比對不符時才會改畫虛線。
const { SB_URL: URL_, SB_WRITE: KEY, UA } = require('./env');
const OSRM = 'https://router.project-osrm.org/route/v1/driving/';
// 步行：上面那台只有開車資料（網址寫 foot 也回開車路線），步行改用 FOSSGIS 的步行伺服器。
// 使用規定：每秒最多一次、要有可辨識的 User-Agent、地圖上標示 OpenStreetMap 與「修正地圖」連結（app.js 的 walkAttr）。
const FOOT = 'https://routing.openstreetmap.de/routed-foot/route/v1/driving/';
const FOOT_GAP = 1100, RETRY_MS = 10 * 60 * 1000;

async function rest(path, opt = {}) {
  const r = await fetch(`${URL_}/rest/v1/${path}`, {
    method: opt.method || 'GET',
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: opt.body ? JSON.stringify(opt.body) : undefined,
  });
  if (!r.ok) throw new Error(`資料庫錯誤 ${r.status}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

// 必須與網頁 app.js 的 sigOf 一致；開車不加標記，舊的簽章因此仍然有效
const sigOf = pts => pts.map(p => (+p[0]).toFixed(5) + ',' + (+p[1]).toFixed(5) + (p[2] && p[2] !== 'car' ? '@' + p[2] : '')).join(';');

// 回傳每一段（站與站之間）各自的座標，網頁點選某站時才能只亮它到下一站那段
async function osrm(pts) {
  try {
    const r = await fetch(`${OSRM}${pts.map(p => `${p[1]},${p[0]}`).join(';')}?overview=false&steps=true&geometries=geojson`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return null;
    const j = await r.json();
    if (j.code !== 'Ok' || !j.routes || !j.routes[0] || j.routes[0].legs.length !== pts.length - 1) return null;
    return legLines(j.routes[0]);
  } catch { return null; }
}
function legLines(route) {
  return route.legs.map(leg => {
    const out = [];
    for (const st of leg.steps) for (const c of st.geometry.coordinates) {
      const last = out[out.length - 1];
      if (!last || last[0] !== c[0] || last[1] !== c[1]) out.push(c);
    }
    return out.length > 1 ? out : null;
  });
}
// 步行路線：{ legs } 有路線、{ none } 走不到、{ busy } 伺服器暫時沒回應（之後再試）
let footAt = 0;
async function foot(pts) {
  const at = Math.max(Date.now(), footAt + FOOT_GAP); footAt = at;
  if (at > Date.now()) await new Promise(r => setTimeout(r, at - Date.now()));
  try {
    const r = await fetch(`${FOOT}${pts.map(p => `${p[1]},${p[0]}`).join(';')}?overview=false&steps=true&geometries=geojson`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) });
    if (r.status === 429 || r.status >= 500) return { busy: true };
    const j = await r.json();
    if (/^No(Route|Segment)$/.test(j.code)) return { none: true };
    if (j.code !== 'Ok' || !j.routes || !j.routes[0] || j.routes[0].legs.length !== pts.length - 1) return { busy: true };
    return { legs: legLines(j.routes[0]) };
  } catch { return { busy: true }; }
}
// 一段步行存成的 feature。拿不到真正的步行路線時標成 straight（網頁畫短虛線），不把直線當成步行路線；
// 只是伺服器暫時沒回應的，多記一個 retry（什麼時候可以再試）。
function footFeature(r, k, a, b, leg) {
  if (r.legs) return feature('walk', r.legs[k] || line(a, b), leg);
  const f = feature('straight', line(a, b), leg);
  if (r.busy) f.properties.retry = Date.now() + RETRY_MS;
  return f;
}
async function footLegs(chain, first) {
  const all = await foot(chain), out = [];
  for (let k = 0; k < chain.length - 1; k++) {
    // 其中一段走不到時整串都沒有路線：改成一段一段問，走得到的照樣畫
    const one = all.none && chain.length > 2 ? await foot([chain[k], chain[k + 1]]) : null;
    out.push(footFeature(one || all, one ? 0 : k, chain[k], chain[k + 1], first + k));
  }
  return out;
}
const needRetry = g => !!g && g.type === 'FeatureCollection' && g.features.some(f => f.properties && f.properties.retry && f.properties.retry <= Date.now());
// 只補之前沒拿到的步行路段，其他段保留原樣
async function retryFoot(g, pts) {
  const features = [];
  for (const f of g.features) {
    const { retry, leg } = f.properties;
    features.push(retry && retry <= Date.now() && pts[leg + 1] ? footFeature(await foot([pts[leg], pts[leg + 1]]), 0, pts[leg], pts[leg + 1], leg) : f);
  }
  return { ...g, features };
}
const line = (a, b) => [[a[1], a[0]], [b[1], b[0]]];
// leg：第幾段（0 = 第 1 站到第 2 站）
const feature = (mode, coordinates, leg) => ({ type: 'Feature', properties: { mode, leg }, geometry: { type: 'LineString', coordinates } });

// 每一段的交通方式 = 抵達那一站的 travel_mode。
// 連續的開車（或步行）路段一起丟給 OSRM；搭船／飛機畫直線；算不出來的那段標成 straight（網頁畫虛線）。每一段各存一個 feature。
async function routeFor(pts) {
  const feats = [];
  let i = 0;
  while (i < pts.length - 1) {
    const mode = pts[i + 1][2] || 'car';
    if (mode === 'walk') {
      let j = i + 1;
      while (j < pts.length - 1 && pts[j + 1][2] === 'walk') j++;
      feats.push(...await footLegs(pts.slice(i, j + 1), i));
      i = j; continue;
    }
    if (mode !== 'car') { feats.push(feature(mode, line(pts[i], pts[i + 1]), i)); i++; continue; }
    let j = i + 1;
    while (j < pts.length - 1 && (pts[j + 1][2] || 'car') === 'car') j++;
    const chain = pts.slice(i, j + 1);
    const legs = await osrm(chain);
    for (let k = 0; k < chain.length - 1; k++) {
      let c = legs && legs[k];
      if (!c && !legs) { const seg = await osrm([chain[k], chain[k + 1]]); c = seg && seg[0]; }
      // 同一地點連續兩站（距離 0）也留一小段直線，讓每一段都有對應的 feature
      feats.push(c ? feature('car', c, i + k) : feature(legs ? 'car' : 'straight', line(chain[k], chain[k + 1]), i + k));
    }
    i = j;
  }
  return { type: 'FeatureCollection', features: feats };
}

// 重算所有地點組合已改變的天；回傳更新了哪些天
async function syncRoutes() {
  const [days, items] = await Promise.all([
    rest('days?select=id,position,route_sig,route_geometry&order=position,id'),
    rest('items?select=day_id,position,id,lat,lng,travel_mode&lat=not.is.null&order=position,id'),
  ]);
  const done = [];
  for (const d of days) {
    const pts = items.filter(x => x.day_id === d.id && x.lng != null).map(x => [x.lat, x.lng, x.travel_mode || 'car']);
    const sig = sigOf(pts);
    // 舊格式（連續開車路段合成一條、沒有 leg 編號）也要重算，網頁才能只亮選到的那一段
    const g = d.route_geometry, perLeg = !g || (g.type === 'FeatureCollection' && g.features.length > 0 && g.features.every(f => f.properties && Number.isInteger(f.properties.leg)));
    const same = sig === (d.route_sig || '') && perLeg;
    if (same && !needRetry(g)) continue;
    const geometry = pts.length < 2 ? null : same ? await retryFoot(g, pts) : await routeFor(pts);
    await rest(`days?id=eq.${d.id}`, { method: 'PATCH', body: { route_geometry: geometry, route_sig: sig } });
    done.push({ day_id: d.id, points: pts.length, segments: geometry ? geometry.features.map(f => f.properties.mode) : [] });
  }
  return done;
}

module.exports = { syncRoutes, sigOf, routeFor };
