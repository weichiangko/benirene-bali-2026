// 憑證與文件（PDF，也接受截圖）：上傳到 Supabase Storage 的 files bucket，附加在行程項目、待辦或旅費上。
// files bucket 是私人的：網站用 /file/<路徑>（/api/auth?op=file）打開，先確認看得到網站，再轉到幾分鐘內有效的下載網址。
// 網站打開「看網站也要密碼」時，只有輸入過密碼的人打得開附件。
const crypto = require('crypto');
const { SB_URL: URL_, SB_SERVICE: SERVICE, UA, SITE } = require('./env');
const { decodeBase64 } = require('./photos');

const BUCKET = 'files';
const MAX = 20 * 1024 * 1024;
const TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

function sniff(buf) {
  if (buf.length < 12) return null;
  if (buf.slice(0, 5).toString() === '%PDF-') return ['application/pdf', 'pdf'];
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return ['image/jpeg', 'jpg'];
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return ['image/png', 'png'];
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return ['image/webp', 'webp'];
  return null;
}

// 第一次用到時建立 bucket（複製出去的網站不需要另外設定）
let ready = false;
async function ensureBucket() {
  if (ready) return;
  const h = { Authorization: `Bearer ${SERVICE}`, apikey: SERVICE, 'Content-Type': 'application/json' };
  const r = await fetch(`${URL_}/storage/v1/bucket/${BUCKET}`, { headers: h });
  if (!r.ok) {
    const c = await fetch(`${URL_}/storage/v1/bucket`, { method: 'POST', headers: h, body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false, file_size_limit: MAX, allowed_mime_types: TYPES }) });
    if (!c.ok && !/already exists/i.test(await c.text())) throw new Error('無法建立檔案空間（files bucket）');
  }
  ready = true;
}

// Storage 的路徑只能用英數字：檔名只留英數字（中文名稱放在 title 顯示）；路徑用隨機資料夾，避免被猜到
const safeName = (name, ext) => {
  const base = String(name || '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'voucher';
  return `${base}.${ext}`;
};
async function storeFile(buf, name) {
  if (!SERVICE) throw new Error('伺服器未設定儲存金鑰');
  if (!buf || !buf.length) throw new Error('沒有收到檔案內容');
  if (buf.length > MAX) throw new Error(`檔案太大（${(buf.length / 1048576).toFixed(1)}MB），上限 20MB`);
  const t = sniff(buf);
  if (!t) throw new Error('只接受 PDF，或 JPEG、PNG、WebP 截圖');
  await ensureBucket();
  const d = new Date();
  const path = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}/${crypto.randomBytes(12).toString('hex')}/${safeName(name, t[1])}`;
  const r = await fetch(`${URL_}/storage/v1/object/${BUCKET}/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${SERVICE}`, apikey: SERVICE, 'Content-Type': t[0], 'Cache-Control': 'public, max-age=31536000, immutable' },
    body: buf,
  });
  if (!r.ok) throw new Error(`上傳失敗 ${r.status}: ${(await r.text()).slice(0, 200)}`);
  // 資料庫記的網址格式不變（舊資料也是這個格式）；網站與 AI 讀到時改成經過密碼檢查的 /file/ 網址
  return { url: `${URL_}/storage/v1/object/public/${BUCKET}/${path}`, type: t[0], bytes: buf.length };
}

const PRIVATE = /^(localhost|.*\.local|.*\.internal|0\.0\.0\.0|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[?::1\]?|\[?f[cd][0-9a-f]{2}:)/i;
async function fetchFile(raw) {
  let u;
  try { u = new URL(String(raw).trim()); } catch { throw new Error('file_url 不是有效網址'); }
  if (!/^https?:$/.test(u.protocol) || PRIVATE.test(u.hostname)) throw new Error('file_url 必須是公開的 http(s) 網址');
  const r = await fetch(u, { redirect: 'follow', headers: { 'User-Agent': UA, Accept: 'application/pdf,image/*;q=0.8,*/*;q=0.5' } });
  if (!r.ok) throw new Error(`下載檔案失敗 ${r.status}（需要登入才看得到的檔案，請改用 file_base64 或 /api/upload）`);
  if (+r.headers.get('content-length') > MAX) throw new Error('檔案太大，上限 20MB');
  const chunks = []; let n = 0;
  for await (const c of r.body) { n += c.length; if (n > MAX) throw new Error('檔案太大，上限 20MB'); chunks.push(Buffer.from(c)); }
  const name = decodeURIComponent((u.pathname.split('/').pop() || '').replace(/\+/g, ' '));
  return { buf: Buffer.concat(chunks), name };
}

const STORED = `${URL_}/storage/v1/object/public/${BUCKET}/`;
const isStored = url => String(url || '').startsWith(STORED) || /^(https?:\/\/[^/]+)?\/file\//.test(String(url || ''));
// 存起來的網址 → 網站上經過密碼檢查的網址
const viewUrl = (url, site = SITE) => (String(url || '').startsWith(STORED) ? `${site}/file/${String(url).slice(STORED.length)}` : url);
// 文字裡（備註、說明區塊）寫死的舊附件網址，也一併換成網站的 /file/ 網址
const viewText = (text, site = SITE) => String(text ?? '').split(STORED).join(`${site}/file/`);
const storedUrl = url => { const m = String(url || '').match(/^(?:https?:\/\/[^/]+)?\/file\/(.+)$/); return m ? STORED + m[1] : String(url || ''); };
const kind = type => (type === 'application/pdf' ? 'PDF' : '圖片');

// 由工具參數取得檔案：已上傳的網址直接用；其他網址下載後轉存；或 base64
async function fromArgs(args) {
  if (args.file_base64) {
    const buf = decodeBase64(args.file_base64);
    return storeFile(buf, args.filename || args.title);
  }
  if (args.file_url) {
    if (isStored(args.file_url)) return { url: storedUrl(args.file_url), type: /\.pdf$/i.test(args.file_url) ? 'application/pdf' : 'image/*', bytes: null };
    const { buf, name } = await fetchFile(args.file_url);
    return storeFile(buf, args.filename || name || args.title);
  }
  throw new Error('請提供 file_url（網路上的 PDF，或先用 /api/upload 上傳本機檔案取得的網址）或 file_base64');
}

module.exports = { storeFile, fetchFile, fromArgs, sniff, kind, MAX, BUCKET, isStored, viewUrl, viewText, storedUrl };
