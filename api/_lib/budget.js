// 旅費：每筆費用存原幣金額，依 trip.budget 的匯率換算成新台幣（換算邏輯與 dist/app.js 的 twdOf 一致）
const T = require('./trip');
const { SITE } = require('./env');

const CATS = ['住宿', '交通', '餐飲', '活動', '按摩', '購物', '其他'];
const STATUS = { paid: '已付', due: '待付', estimate: '預估' };
const TAX = { incl: '稅服後', excl: '稅服前', '': '未確認' };
const enc = encodeURIComponent;
const one = r => (Array.isArray(r) ? r[0] : r);
const round = n => Math.round(n);

const cur = c => String(c || 'TWD').trim().toUpperCase();
function twdOf(e, b) {
  if (e.amount == null) return null;
  const c = cur(e.currency), rate = c === 'TWD' ? 1 : Number((b.rates || {})[c]);
  if (!rate) return null;
  let v = Number(e.amount) * rate;
  if (e.tax === 'excl' && Number(b.surcharge) > 0) v *= 1 + Number(b.surcharge) / 100;
  return v;
}

async function load() {
  const [expenses, days, trip] = await Promise.all([
    T.rest('expenses?select=*&order=position,id'),
    T.rest('days?select=id,position,date,title&order=position,id'),
    T.rest('trip?select=budget,travelers'),
  ]);
  days.forEach((d, i) => { d.number = i + 1; });
  return { expenses, days, budget: (one(trip) || {}).budget || {} };
}

function brief(e, b, days) {
  const d = days.find(d => d.id === e.day_id);
  const t = twdOf(e, b);
  return {
    id: e.id, title: e.title, category: e.category, day: d ? d.number : null,
    amount: e.amount == null ? null : Number(e.amount), currency: cur(e.currency),
    twd: t == null ? null : round(t),
    ...(e.amount == null ? { quote: '未報價' } : t == null ? { warning: `沒有 ${cur(e.currency)} 的匯率，用 set_budget 設定後才會換算` } : {}),
    tax: TAX[e.tax] || '未確認', status: STATUS[e.status] || e.status, paid_by: e.paid_by, note: e.note,
  };
}

function summary({ expenses, days, budget: b }) {
  const rows = expenses.map(e => ({ e, t: twdOf(e, b) }));
  const sum = f => round(rows.filter(f).reduce((s, r) => s + (r.t || 0), 0));
  const total = sum(() => true), people = Number(b.people) || 0;
  const byCat = {};
  rows.forEach(({ e, t }) => { if (t != null) byCat[e.category] = (byCat[e.category] || 0) + t; });
  return {
    total_twd: total, ...(people ? { per_person_twd: round(total / people), people } : {}),
    paid_twd: sum(r => r.e.status === 'paid'), due_twd: sum(r => r.e.status === 'due'), estimate_twd: sum(r => r.e.status === 'estimate'),
    by_category: Object.fromEntries(Object.entries(byCat).sort((a, c) => c[1] - a[1]).map(([k, v]) => [k, round(v)])),
    no_quote: rows.filter(r => r.e.amount == null).map(r => r.e.title),
    no_rate: [...new Set(rows.filter(r => r.e.amount != null && r.t == null).map(r => cur(r.e.currency)))],
    rates: b.rates || {}, rate_date: b.rate_date || null, surcharge_percent: b.surcharge ?? null,
  };
}

async function getBudget() {
  const all = await load();
  return { summary: summary(all), expenses: all.expenses.map(e => brief(e, all.budget, all.days)), link: `${SITE}/#prep`, categories: CATS };
}

function num(v, label) {
  if (v === null || v === '') return null;
  const n = Number(String(v).replace(/[,\s]/g, ''));
  if (!Number.isFinite(n) || n < 0) throw new Error(`${label} 要是 0 以上的數字`);
  return n;
}
async function saveExpense(args) {
  const p = {};
  if (args.title !== undefined) p.title = String(args.title).trim();
  if (args.category !== undefined) p.category = String(args.category).trim() || '其他';
  if (args.amount !== undefined) p.amount = num(args.amount, 'amount');
  if (args.currency !== undefined) p.currency = cur(args.currency);
  if (args.tax !== undefined) { const v = { included: 'incl', excluded: 'excl', unknown: '' }[args.tax]; if (v === undefined) throw new Error('tax 只能是 included、excluded、unknown'); p.tax = v; }
  if (args.status !== undefined) { if (!STATUS[args.status]) throw new Error('status 只能是 paid、due、estimate'); p.status = args.status; }
  if (args.paid_by !== undefined) p.paid_by = String(args.paid_by).trim();
  if (args.note !== undefined) p.note = String(args.note).trim();
  if (args.day !== undefined) {
    if (args.day === null || +args.day === 0) p.day_id = null;
    else { const days = await T.rest('days?select=id&order=position,id'); const d = days[Number(args.day) - 1]; if (!d) throw new Error(`沒有第 ${args.day} 天`); p.day_id = d.id; }
  }
  const all = await load();
  if (args.expense_id) {
    if (!Object.keys(p).length) throw new Error('沒有要修改的欄位');
    const r = one(await T.rest(`expenses?id=eq.${enc(args.expense_id)}`, { method: 'PATCH', body: p, prefer: 'return=representation' }));
    if (!r) throw new Error(`找不到費用 ${args.expense_id}`);
    return { updated: brief(r, all.budget, all.days) };
  }
  if (!p.title) throw new Error('新增費用需要 title');
  p.position = all.expenses.length ? Math.max(...all.expenses.map(e => e.position)) + 10 : 0;
  const r = one(await T.rest('expenses', { method: 'POST', body: p, prefer: 'return=representation' }));
  return { added: brief(r, all.budget, all.days) };
}
async function deleteExpense({ expense_id }) {
  const rows = await T.rest(`expenses?id=eq.${enc(expense_id)}`, { method: 'DELETE', prefer: 'return=representation' });
  if (!rows || !rows.length) throw new Error(`找不到費用 ${expense_id}`);
  return { deleted: expense_id, title: rows[0].title, undo: '可用 get_history 找到這筆刪除，再用 undo_change 還原' };
}
async function setBudget(args) {
  const t = one(await T.rest('trip?select=budget'));
  const b = { ...((t && t.budget) || {}) };
  if (args.rates !== undefined) {
    const rates = { ...(b.rates || {}) };
    for (const [k, v] of Object.entries(args.rates || {})) { const c = cur(k); if (c === 'TWD') continue; if (v === null || v === 0) delete rates[c]; else rates[c] = num(v, `${c} 匯率`); }
    b.rates = rates;
  }
  if (args.rate_date !== undefined) b.rate_date = String(args.rate_date || '').trim();
  if (args.people !== undefined) b.people = args.people ? Math.max(1, Math.round(+args.people)) : null;
  if (args.surcharge_percent !== undefined) b.surcharge = args.surcharge_percent === null ? null : num(args.surcharge_percent, 'surcharge_percent');
  await T.rest('trip?id=eq.main', { method: 'PATCH', body: { budget: b } });
  return { budget: b, summary: summary(await load()) };
}

module.exports = { getBudget, saveExpense, deleteExpense, setBudget, twdOf, CATS };
