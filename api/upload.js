// 上傳本機圖片或 PDF：curl -s --data-binary @photo.jpg https://<網站>/api/upload
// 網站有修改密碼時加 ?key=<修改密碼>（或 Authorization: Bearer <修改密碼>）
// 圖片回傳 {"url": "..."}，再用 MCP 的 add_photo 加到項目上；
// PDF（或加 ?kind=file 的截圖）存成憑證檔案，再用 attach_file 附上。Vercel 單次請求上限約 4.5MB。
// AI 連線不用密碼：先用 MCP 的 create_upload_url 拿一次性網址（?ticket=…），再 POST 到那個網址。
const { storeImage, readBody } = require('./_lib/photos');
const F = require('./_lib/files');
const AUTH = require('./_lib/auth');
module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-edit-token');
  res.setHeader('Access-Control-Allow-Methods', 'POST, PUT, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST' && req.method !== 'PUT') return res.status(405).json({ error: '用 POST 傳送圖片或 PDF 的二進位內容，例如 curl --data-binary @photo.jpg 或 @ticket.pdf' });
  // ?ticket=… 是 AI 連線用 create_upload_url 拿到的一次性網址；否則要修改密碼
  let ticket = null;
  if (req.query.ticket) {
    try { ticket = await AUTH.useUpload(String(req.query.ticket)); } catch (e) { return res.status(500).json({ error: String(e.message || e) }); }
    if (!ticket) return res.status(401).json({ error: '上傳網址無效、已經用過或過期（15 分鐘），請再用 create_upload_url 拿一個新的' });
  } else if (!(await AUTH.canEdit(req))) return res.status(401).json({ error: '這個網站設定了修改密碼：加上 ?key=修改密碼，或 Authorization: Bearer <修改密碼>；AI 連線可以用 create_upload_url 拿一次性的上傳網址' });
  try {
    const buf = Buffer.isBuffer(req.body) ? req.body : await readBody(req, F.MAX);
    const pdf = buf.slice(0, 5).toString() === '%PDF-';
    if (pdf || req.query.kind === 'file' || (ticket && ticket.kind === 'file')) { const up = await F.storeFile(buf, req.query.name); return res.status(200).json({ ...up, url: F.viewUrl(up.url), next: '用 MCP 的 attach_file 把這個 url 附到行程項目、待辦或旅費上' }); }
    res.status(200).json(await storeImage(buf));
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
};
module.exports.config = { api: { bodyParser: false } };
