// 離線地圖：讀 offline/bali-map.bin（scripts/offline-map/build.py 做的，資料來自 OpenStreetMap／Overture Maps）
// 直接在畫布上畫道路、水域、地名與店家。沒有網路時代替線上圖磚；顏色用淺色底，深色與主題色調由地圖那層的 CSS 濾鏡處理。
const BITS = 26, CB = 12, CS = 2 ** (BITS - CB); // 座標：全世界 2^26 格；索引格＝z12 圖磚
const FONT = "-apple-system,system-ui,'Helvetica Neue',Arial,'PingFang TC','Noto Sans TC',sans-serif";
const SEA = '#b9d6e6', LAND = '#f3f0e6';
const FILL = { 0: LAND, 5: '#ebe5d9', 3: '#e6ecd2', 2: '#cfe0b8', 4: '#d6e8c0', 6: '#cfe3d4', 1: '#f8ecc4', 7: SEA };
const ORDER = [0, 5, 3, 2, 4, 6, 1, 7];
// 道路：[開始出現的級別, 外框色, 路面色, 各級寬度的基準（z14 的 px）]
const ROAD = { 16: [15, null, '#b9a98c', .9], 15: [14, '#c4bba8', '#ffffff', 1.5], 14: [13, '#bdb39f', '#ffffff', 2.2], 13: [10, '#a99c80', '#fffdf2', 3.6], 12: [9, '#a08a55', '#ffeeb0', 4.4], 11: [8, '#9a7c38', '#ffe08a', 5], 10: [8, '#94702a', '#ffd166', 5.6] };
const POI = { 7: ['#c62828', '+'], 8: ['#2e7d32', '+'], 9: ['#1a3f8b', '★\uFE0E'], 10: ['#1565a8', '$'], 11: ['#8a4b08', ''], 12: ['#444444', ''], 13: ['#5b3f8c', ''], 14: ['#a8481a', ''], 15: ['#8a3f6b', ''], 16: ['#555', ''] };

export function decode(buf) {
  const dv = new DataView(buf), hl = dv.getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))), b = new Uint8Array(buf, 4 + hl);
  let p = 0, P = new Int32Array(3e6), q = 0; // 所有座標放在同一個陣列，每條線只記起點與終點（省記憶體）
  const vi = () => { let r = 0, m = 1, c; do { c = b[p++]; r += (c & 127) * m; m *= 128; } while (c > 127); return r; };
  const zz = () => { const v = vi(); return v % 2 ? -(v + 1) / 2 : v / 2; };
  const group = () => {
    const out = {}; let n = vi();
    while (n--) {
      const k = vi(), cnt = vi(), feats = new Array(cnt); let x = 0, y = 0;
      for (let i = 0; i < cnt; i++) {
        const rn = vi(), rings = new Array(rn * 2); let x0 = 1 / 0, y0 = 1 / 0, x1 = -1 / 0, y1 = -1 / 0;
        for (let r = 0; r < rn; r++) { const m = vi(), s = q; if (q + m * 2 > P.length) { const g = new Int32Array(P.length * 1.5 | 0); g.set(P); P = g; } for (let j = 0; j < m; j++) { x += zz(); y += zz(); P[q++] = x; P[q++] = y; if (!r) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } } rings[2 * r] = s; rings[2 * r + 1] = q; }
        feats[i] = { r: rings, x0, y0, x1, y1 };
      }
      const cells = new Map();
      feats.forEach(f => { for (let cx = Math.floor(f.x0 / CS); cx <= Math.floor(f.x1 / CS); cx++) for (let cy = Math.floor(f.y0 / CS); cy <= Math.floor(f.y1 / CS); cy++) { const c = cx * 65536 + cy; let l = cells.get(c); if (!l) cells.set(c, l = []); l.push(f); } });
      out[k] = { feats, cells };
    }
    return out;
  };
  const far = group(), lo = group(), hi = group(), labels = []; let n = vi(), x = 0, y = 0;
  while (n--) { const nm = head.names[vi()], k = vi(), z = vi(); x += zz(); y += zz(); labels.push({ nm, k, z, x, y, a: k === 5 || k === 6 ? zz() * Math.PI / 180 : 0 }); }
  const lc = new Map(); labels.forEach(l => { const c = Math.floor(l.x / CS) * 65536 + Math.floor(l.y / CS); let a = lc.get(c); if (!a) lc.set(c, a = []); a.push(l); });
  const [W, S, E, N] = head.bounds, px = l => (l + 180) / 360 * 2 ** BITS, py = l => { const s = Math.sin(l * Math.PI / 180); return (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** BITS; };
  return { bounds: head.bounds, box: [px(W), py(N), px(E), py(S)], P: P.slice(0, q), far, lo, hi, lc };
}

function pick(layer, x0, y0, x1, y1) {
  if (!layer) return [];
  const a = Math.floor(x0 / CS), b = Math.floor(x1 / CS), c = Math.floor(y0 / CS), d = Math.floor(y1 / CS), hit = f => f.x0 <= x1 && f.x1 >= x0 && f.y0 <= y1 && f.y1 >= y0;
  if ((b - a + 1) * (d - c + 1) > 64) return layer.feats.filter(hit);
  const s = new Set(); for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) for (const f of layer.cells.get(i * 65536 + j) || []) if (hit(f)) s.add(f);
  return s;
}

// 畫一張圖磚。ctx 的畫布邊長是 size*ratio
export function drawTile(D, ctx, z, tx, ty, size = 256, ratio = 1) {
  const u = 2 ** (BITS - 8 - z) * 256 / size, X = tx * size * u, Y = ty * size * u, X1 = X + size * u, Y1 = Y + size * u;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.fillStyle = SEA; ctx.fillRect(0, 0, size, size);
  const step = u * .6, A = D.P, path = (b, n, close) => { // 縮小時略過擠在同一點的座標
    let lx = A[b], ly = A[b + 1]; ctx.moveTo((lx - X) / u, (ly - Y) / u);
    for (let i = b + 2; i < n; i += 2) { const x = A[i], y = A[i + 1]; if (i < n - 2 && Math.abs(x - lx) < step && Math.abs(y - ly) < step) continue; lx = x; ly = y; ctx.lineTo((x - X) / u, (y - Y) / u); }
    if (close) ctx.closePath();
  };
  const fill = (layer, color) => { const fs = pick(layer, X, Y, X1, Y1); ctx.fillStyle = color; for (const f of fs) { ctx.beginPath(); for (let i = 0; i < f.r.length; i += 2) path(f.r[i], f.r[i + 1], true); ctx.fill('evenodd'); } }; // 一塊一塊填：切開的面邊緣有重疊，一起填會互相挖洞
  const inBox = X < D.box[2] && X1 > D.box[0] && Y < D.box[3] && Y1 > D.box[1];
  const lite = z <= 11; // 縮小時主要道路只畫一條細線，顏色淡一點
  // 遠處的陸地；峇里島範圍內改用細的海岸線
  ctx.save();
  if (inBox) { const [a, b, c, d] = D.box.map((v, i) => (v - (i % 2 ? Y : X)) / u); ctx.beginPath(); ctx.rect(-1, -1, size + 2, size + 2); ctx.rect(a, b, c - a, d - b); ctx.clip('evenodd'); }
  fill(D.far[0], LAND); ctx.restore();
  if (!inBox) return;
  const L = z <= 11 ? D.lo : D.hi;
  for (const k of ORDER) { if (k === 5 && z < 12) continue; if (k === 3 && z < 11) continue; fill(L[k], FILL[k]); }
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const stroke = (k, color, w) => { let any = 0; ctx.beginPath(); const m = w * u; for (const f of pick(L[k], X - m, Y - m, X1 + m, Y1 + m)) { any = 1; path(f.r[0], f.r[1]); } if (any) { ctx.strokeStyle = color; ctx.lineWidth = w; ctx.stroke(); } };
  if (z >= 13) stroke(9, '#9cc4da', z >= 16 ? 1.8 : .9);
  if (z >= 10) stroke(8, '#9cc4da', z >= 15 ? 3 : z >= 12 ? 1.6 : .8);
  const g = Math.max(.32, 1.42 ** (Math.min(z, 18) - 14)), ks = [16, 15, 14, 13, 12, 11, 10].filter(k => z >= ROAD[k][0]);
  const wid = k => Math.max(k >= 14 ? .7 : 1.1, ROAD[k][3] * g);
  for (const k of ks) if (ROAD[k][1]) { const w = wid(k); stroke(k, lite ? { 13: '#cfc5ae', 12: '#c4ab6a', 11: '#c99a3a', 10: '#c98f22' }[k] : ROAD[k][1], w > 2 ? w + 1.4 : w); }
  for (const k of ks) { const w = wid(k); if (!ROAD[k][1]) { ctx.setLineDash([3, 2.5]); stroke(k, ROAD[k][2], Math.min(2, w)); ctx.setLineDash([]); } else if (w > 2) stroke(k, ROAD[k][2], w); }
  // 標籤：每個都記了「從哪一級開始出現」，不會互相疊到，跨圖磚也接得起來
  const m = 170 * u, a = Math.floor((X - m) / CS), b = Math.floor((X1 + m) / CS), c = Math.floor((Y - m) / CS), d = Math.floor((Y1 + m) / CS);
  const show = []; for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) for (const l of D.lc.get(i * 65536 + j) || []) if (l.z <= z) { const x = (l.x - X) / u, y = (l.y - Y) / u; if (x > -170 && x < size + 170 && y > -90 && y < size + 90) show.push([l, x, y]); }
  ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  const text = (s, x, y, color, halo = 3) => { ctx.strokeStyle = 'rgba(255,255,255,.92)'; ctx.lineWidth = halo; ctx.strokeText(s, x, y); ctx.fillStyle = color; ctx.fillText(s, x, y); };
  show.sort((p, q) => (q[0].k >= 5) - (p[0].k >= 5));
  for (const [l, x, y] of show) {
    const k = l.k;
    if (k === 5 || k === 6) { ctx.save(); ctx.translate(x, y); ctx.rotate(l.a); ctx.textAlign = 'center'; ctx.font = (k === 6 ? 'italic ' : '') + '10.5px ' + FONT; text(l.nm, 0, .5, k === 6 ? '#3f7391' : '#5a5346', 2.6); ctx.restore(); }
    else if (k <= 4) { ctx.textAlign = 'center'; ctx.font = k === 4 ? 'italic 11px ' + FONT : `${k < 2 ? 700 : 600} ${[14, 13, 12, 11][k]}px ${FONT}`; text(l.nm, x, y, k === 4 ? '#3f7391' : k === 3 ? '#6b6250' : '#3d382d', 3.4); }
    else { const [col, ch] = POI[k] || POI[16], r = ch ? 5.5 : 3.2; ctx.beginPath(); ctx.arc(x, y, r + 1.2, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = col; ctx.fill(); if (ch) { ctx.textAlign = 'center'; ctx.font = '700 9.5px ' + FONT; ctx.fillStyle = '#fff'; ctx.fillText(ch, x, y + .5); } ctx.textAlign = 'left'; ctx.font = '500 11px ' + FONT; text(l.nm, x + 8, y + .5, col); }
  }
}
