// 確認旅費 note 能存多行「- 」條列，且 MCP / OpenAPI 說明有寫出這個寫法。
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const tripPath = require.resolve('../api/_lib/trip.js');
const i18nPath = require.resolve('../api/_lib/i18n.js');

const NOTE = [
  'Gede Mahema 11/21 WhatsApp 每日報價（合計 IDR 4,450,000）：',
  '- 12/26：IDR 650,000（Mahema 本人）',
  '- 12/27：IDR 700,000（Mahema 本人）',
  '每天 10 小時，含油錢。',
].join('\n');
const NOTE_EN = [
  'Gede Mahema 11/21 WhatsApp daily quotes (total IDR 4,450,000):',
  '- 12/26: IDR 650,000 (Mahema himself)',
  '- 12/27: IDR 700,000 (Mahema himself)',
  '10 hours/day, includes petrol.',
].join('\n');

const expenses = [];
const trip = { id: 'main', budget: { rates: { IDR: 0.001793 }, people: 2 }, travelers: 'Ben & Irene' };

require.cache[tripPath] = {
  id: tripPath, filename: tripPath, loaded: true,
  exports: {
    SITE: 'http://localhost',
    fileList: files => files || [],
    rest: async (path, opts = {}) => {
      if (path.startsWith('expenses?select=')) return expenses.map(e => ({ ...e }));
      if (path.startsWith('trip?select=')) return [trip];
      if (path === 'expenses' && opts.method === 'POST') {
        const row = { id: 'e-test-note', ...opts.body };
        expenses.push(row);
        return [row];
      }
      const m = path.match(/^expenses\?id=eq\.([^&]+)/);
      if (m && opts.method === 'PATCH') {
        const row = expenses.find(e => e.id === decodeURIComponent(m[1]));
        if (!row) return [];
        Object.assign(row, opts.body);
        return [row];
      }
      throw new Error('unexpected rest ' + path);
    },
  },
};

require.cache[i18nPath] = {
  id: i18nPath, filename: i18nPath, loaded: true,
  exports: {
    current: () => ({}),
    withTr: async (_table, patch) => patch,
  },
};

const B = require('../api/_lib/budget.js');
const mcpSrc = readFileSync(new URL('../api/mcp.js', import.meta.url), 'utf8');

const fail = [];
const ok = (cond, msg) => { if (!cond) fail.push(msg); };

const created = await B.saveExpense({
  title: '包車司機測試',
  category: '交通',
  amount: 4450000,
  currency: 'IDR',
  tax: 'included',
  status: 'due',
  note: `\n${NOTE}\n`,
  translations: { en: { title: 'Driver test', note: NOTE_EN } },
});
ok(created.added?.note === NOTE, '新增時 note 應保留內部換行與「- 」條列，只去掉頭尾空白');
ok(created.added.note.includes('\n- 12/26'), '新增後的 note 應仍含換行後的條列行');

const edited = await B.saveExpense({
  expense_id: 'e-test-note',
  note: NOTE.replace('每天 10 小時，含油錢。', '每天 10 小時，含油錢、停車。').replace(/\n/g, '\r\n'),
});
ok(edited.updated?.note.includes('\n- 12/27：IDR 700,000'), '修改 note 後仍應保留條列換行');
ok(!edited.updated.note.includes('\r'), '應把 CRLF 收成 LF，避免網站拆行失敗');

const listed = await B.getBudget();
const row = listed.expenses.find(e => e.id === 'e-test-note');
ok(row?.note === edited.updated.note, 'get_budget 應原樣回傳多行 note');

const saveBlock = mcpSrc.slice(mcpSrc.indexOf("['save_expense'"), mcpSrc.indexOf("['delete_expense'"));
ok(saveBlock.includes("['save_expense'"), 'MCP 應有 save_expense');
ok(/「- 」/.test(saveBlock), 'save_expense 說明應提到「- 」條列');
ok(/換行/.test(saveBlock), 'note 參數說明應提到換行');

const skill = readFileSync(new URL('../docs/skill.md', import.meta.url), 'utf8');
const llms = readFileSync(new URL('../docs/llms.txt', import.meta.url), 'utf8');
ok(/`note` 可寫多行/.test(skill) && /`- `/.test(skill), 'skill.md 應說明旅費 note 的多行條列');
ok(/`note` 可寫多行/.test(llms) && /`- `/.test(llms), 'llms.txt 應說明旅費 note 的多行條列');

const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
ok(app.includes("checkDetailHtml(e.note,'ex:'+e.id)"), '旅費備註應走與待辦相同的條列渲染');
ok(!app.includes('linkify(e.note)'), '旅費備註不應再只用 linkify 攤成一段');

if (fail.length) {
  fail.forEach(m => console.error('FAIL', m));
  process.exit(1);
}
console.log('expense note checks passed');
console.log(JSON.stringify({ created: created.added.note, edited: edited.updated.note }, null, 2));
