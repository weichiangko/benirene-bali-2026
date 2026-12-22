// 更新通知（Web Push）：有人修改行程時，通知所有開啟通知的裝置（改的人那台不通知）。
// 連續的修改會等一下再合併成一則（例如 AI 一次改 10 項只發一則）。
// VAPID 金鑰第一次用到時自動產生，存在資料庫的 app_secrets（不需要另外設定環境變數）。
const webpush = require('web-push');
const { waitUntil } = require('@vercel/functions');
const { SITE, SB_URL, SB_SERVICE } = require('./env');
const A = require('./actor');

const WAIT = 20000;        // 第一筆修改後等多久再發（把同一批修改合併）
const STALE = 120000;      // 整理中的批次超過這麼久視為中斷，可以重新接手

async function svc(path, { method = 'GET', body, prefer } = {}) {
  if (!SB_SERVICE) throw new Error('沒有設定 SUPABASE_SERVICE_ROLE_KEY，無法使用更新通知');
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method,
    headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`資料庫錯誤 ${r.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

let keys = null;
async function vapid() {
  if (keys) return keys;
  let row = (await svc('app_secrets?k=eq.vapid&select=v'))[0];
  if (!row) {
    await svc('app_secrets', { method: 'POST', body: { k: 'vapid', v: webpush.generateVAPIDKeys() }, prefer: 'resolution=ignore-duplicates' });
    row = (await svc('app_secrets?k=eq.vapid&select=v'))[0];
  }
  keys = row.v;
  return keys;
}
const publicKey = async () => (await vapid()).publicKey;

const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
async function subscribe({ sub, who, dev, device }) {
  if (!sub || !/^https:\/\//.test(String(sub.endpoint || '')) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) throw new Error('訂閱資料不完整');
  await svc('push_subs', { method: 'POST', prefer: 'resolution=merge-duplicates',
    body: { endpoint: sub.endpoint, sub: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }, who: clean(who, 30), dev: clean(dev, 40), device: clean(device, 30) } });
  return { ok: true };
}
async function unsubscribe({ endpoint }) {
  if (endpoint) await svc(`push_subs?endpoint=eq.${encodeURIComponent(endpoint)}`, { method: 'DELETE' });
  return { ok: true };
}

/* ---------- 把一批修改寫成一則通知 ---------- */
const CK = require('../../dist/i18n.js');
const TBN = { days: '日程', items: '行程', checks: '待辦', notes: '說明', trip: '封面', expenses: '旅費' };
const strip = s => String(s || '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
function describe(h) {
  const r = h.new || h.old || {}, t = strip(r.title).slice(0, 24), name = t ? `「${t}」` : '';
  if (h.tbl === 'checks' && h.op === 'UPDATE' && h.old && h.new && h.old.done !== h.new.done) return `${h.new.done ? '完成' : '取消完成'}待辦${name}`;
  if (h.tbl === 'checks' && h.op === 'UPDATE' && h.old && h.new && h.old.title === h.new.title && h.old.detail !== h.new.detail && CK.ckBare(h.old.detail) === CK.ckBare(h.new.detail)) { const c = CK.ckTree(h.new.detail, h.new.done); return `勾選待辦${name}的子項${c ? `（${c.on}/${c.n}）` : ''}`; }
  if (h.tbl === 'trip') return '修改封面與設定';
  return `${{ INSERT: '新增', UPDATE: '修改', DELETE: '刪除' }[h.op] || '修改'}${TBN[h.tbl] || ''}${name}`;
}
function compose(rows, title) {
  const who = [...new Set(rows.map(h => A.label(h.actor)).filter(Boolean))];
  const seen = new Set(), items = [];
  for (const h of rows.slice().reverse()) { const d = describe(h); if (!seen.has(d)) { seen.add(d); items.push(d); } }
  const by = who.length ? (who.length > 1 ? `${who[0]} 等 ${who.length} 人` : who[0]) : '有人';
  const n = rows.length;
  const list = items.slice(0, 3).join('、') + (items.length > 3 ? ` 等 ${n} 項` : '');
  return { title: `${title || '行程'} 有更新`, body: `${by}${n > 1 ? `改了 ${n} 項` : ''}：${list}`.slice(0, 180) };
}

async function sendAll(msg, skipDevs) {
  const k = await vapid();
  webpush.setVapidDetails(SITE.startsWith('https://') ? SITE : 'mailto:trip@example.com', k.publicKey, k.privateKey);
  const subs = await svc('push_subs?select=endpoint,sub,dev');
  let sent = 0;
  await Promise.all(subs.filter(s => !(s.dev && skipDevs.has(s.dev))).map(async s => {
    try {
      await webpush.sendNotification(s.sub, JSON.stringify({ ...msg, url: `${SITE}/`, tag: 'trip-update' }), { TTL: 43200, urgency: 'normal' });
      sent++;
      await svc(`push_subs?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: 'PATCH', body: { last_ok: new Date().toISOString() } }).catch(() => {});
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) await svc(`push_subs?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: 'DELETE' }).catch(() => {});
    }
  }));
  return sent;
}

// 接手發送：同一時間只有一個請求在整理通知，其他請求直接返回（修改會被那一批一起帶到）
async function flush({ wait = WAIT } = {}) {
  let total = 0;
  for (let round = 0; round < 3; round++) {
    const now = new Date(), old = new Date(now - STALE).toISOString();
    const got = await svc(`push_state?id=eq.main&or=(claimed_at.is.null,claimed_at.lt.${old})`, { method: 'PATCH', body: { claimed_at: now.toISOString() }, prefer: 'return=representation' });
    if (!got || !got.length) return { sent: total, busy: true };
    const last = +got[0].last_history || 0;
    let max = last;
    try {
      if (wait) await new Promise(r => setTimeout(r, wait));
      const rows = await svc(`history?id=gt.${last}&select=id,tbl,op,old,new,actor&order=id.asc&limit=300`);
      if (rows.length) {
        max = rows[rows.length - 1].id;
        let title = '';
        try { const t = (await svc('trip?id=eq.main&select=title'))[0]; title = t && t.title; } catch (e) { /* 沒有標題時用「行程」 */ }
        const devs = rows.map(h => (h.actor && h.actor.dev) || '');
        const skip = new Set(devs.every(d => d && d === devs[0]) ? [devs[0]] : []); // 全部是同一台裝置改的，就不通知那一台
        total += await sendAll(compose(rows, title), skip);
      }
    } finally {
      await svc('push_state?id=eq.main', { method: 'PATCH', body: { last_history: max, claimed_at: null } });
    }
    // 整理期間又有新的修改：再發一批
    const more = await svc(`history?id=gt.${max}&select=id&limit=1`);
    if (!more.length) break;
  }
  return { sent: total };
}

// 修改後呼叫：回應先送出，發通知在背景完成（Vercel 的 waitUntil）
function notifySoon() {
  if (!SB_SERVICE) return;
  const p = flush().catch(e => console.error('[push]', e.message || e));
  try { waitUntil(p); } catch (e) { /* 本機沒有 waitUntil 時照常在背景執行 */ }
}

module.exports = { publicKey, subscribe, unsubscribe, flush, notifySoon, compose };
