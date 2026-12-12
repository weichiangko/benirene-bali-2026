// 網站圖示：依主題自動產生，或用使用者上傳的圖片（裁成正方形）。SVG 直接回傳，PNG 用 resvg 轉。
// scale 是圖案在圖示裡的大小：1＝原本大小，大於 1 放大，小於 1 縮小（0.5～2）。
const THEMES = require('../../dist/themes.js');

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hex = c => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : null);
const SCALE_MIN = 0.5, SCALE_MAX = 2;
const clampScale = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(SCALE_MAX, Math.max(SCALE_MIN, n)) : 1; };
// 以圖示中心 (256,256) 縮放
const around = s => (s === 1 ? '' : ` transform="translate(256 256) scale(${+s.toFixed(3)}) translate(-256 -256)"`);

// 自動圖示：主色滿版底（maskable，主體在中間 60% 內）＋地圖標記＋強調色路線。不用文字，避免字型問題。
function autoSvg(theme, scale = 1) {
  const s = clampScale(scale);
  const c = THEMES.resolve(theme || {}).colors || {};
  const bg = hex(c.primary) || '#2c6353', fg = hex(c.surface) || '#fffdf8', ac = hex(c.accent) || '#c47a45';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
<rect width="512" height="512" fill="${bg}"/>
<g${around(s)}>
<path d="M138 402c30 4 56-2 78-10s30-14 40-14" fill="none" stroke="${ac}" stroke-width="14" stroke-linecap="round" stroke-dasharray="2 24"/>
<path d="M256 136c-50 0-90 39-90 88 0 64 90 154 90 154s90-90 90-154c0-49-40-88-90-88z" fill="${fg}"/>
<circle cx="256" cy="224" r="34" fill="${ac}"/>
</g>
</svg>`;
}

// 圖片四個角落的平均顏色，縮小圖案時用來補滿外圈
function edgeColor(href) {
  try {
    const { Resvg } = require('@resvg/resvg-js');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><rect width="512" height="512" fill="#fff"/><image width="512" height="512" preserveAspectRatio="xMidYMid slice" href="${href}"/></svg>`;
    const N = 64, img = new Resvg(svg, { fitTo: { mode: 'width', value: N } }).render();
    const px = img.pixels, rgb = [0, 0, 0];
    for (const [x, y] of [[1, 1], [N - 2, 1], [1, N - 2], [N - 2, N - 2]]) for (let k = 0; k < 3; k++) rgb[k] += px[(y * N + x) * 4 + k] / 4;
    return '#' + rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
  } catch { return '#ffffff'; }
}

// 上傳的圖片：嵌進 SVG，置中裁成正方形；scale 大於 1 時再往內裁，小於 1 時外圈用角落顏色補
async function imageSvg(url, scale = 1) {
  const s = clampScale(scale);
  const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`讀不到圖示圖片 ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  const type = r.headers.get('content-type') || 'image/png';
  const href = `data:${esc(type)};base64,${buf.toString('base64')}`;
  const bg = s < 1 ? edgeColor(href) : '#fff';
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 512 512" width="512" height="512">
<rect width="512" height="512" fill="${bg}"/>
<image width="512" height="512" preserveAspectRatio="xMidYMid slice"${around(s)} href="${href}"/>
</svg>`;
}

async function iconSvg(trip) {
  if (trip && trip.icon_image) {
    try { return await imageSvg(trip.icon_image, trip.icon_scale); } catch (e) { /* 圖片壞掉時退回自動圖示 */ }
  }
  return autoSvg(trip && trip.theme, trip && trip.icon_scale);
}

function toPng(svg, size) {
  const { Resvg } = require('@resvg/resvg-js');
  return new Resvg(svg, { fitTo: { mode: 'width', value: size }, font: { loadSystemFonts: false } }).render().asPng();
}

module.exports = { iconSvg, autoSvg, toPng, clampScale, SCALE_MIN, SCALE_MAX };
