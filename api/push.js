// 更新通知：GET 取得公開金鑰；POST {action:'subscribe'|'unsubscribe'|'notify'}
// notify 由網站在修改後呼叫，立刻回應，通知在背景合併後發送。
const P = require('./_lib/push');
const AUTH = require('./_lib/auth');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') return res.status(200).json({ publicKey: await P.publicKey() });
    if (req.method !== 'POST') return res.status(405).end();
    let b = req.body;
    if (typeof b === 'string') { try { b = JSON.parse(b || '{}'); } catch { b = {}; } }
    b = b || {};
    // 通知內容有行程標題：網站需要密碼瀏覽時，只有輸入過密碼的裝置能訂閱
    if (b.action === 'subscribe' && !(await AUTH.canView(req))) return res.status(401).json({ error: '需要網站密碼' });
    if (b.action === 'subscribe') return res.status(200).json(await P.subscribe(b));
    if (b.action === 'unsubscribe') return res.status(200).json(await P.unsubscribe(b));
    if (b.action === 'notify') { P.notifySoon(); return res.status(202).json({ queued: true }); }
    return res.status(400).json({ error: 'action 必須是 subscribe、unsubscribe 或 notify' });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e) });
  }
};
