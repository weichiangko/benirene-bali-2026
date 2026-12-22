// 檢查介面文字有沒有漏翻：app.js 的 $t('…')、會在畫面上翻譯的常數、index.html 骨架文字，每種語言都要有譯文。用法：npm run check:i18n
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), UI = require('../dist/i18n-ui.js'), I = require('../dist/i18n.js');
const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8'), html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
const CJK = /[\u3400-\u9fff]/, need = new Set(), un = s => s.replace(/\\n/g, '\n').replace(/\\(.)/g, '$1');
for (const m of app.matchAll(/\$t\('((?:[^'\\]|\\.)*)'/g)) need.add(un(m[1]));
// 常數：表單、密碼視窗、紀錄欄位名稱等（畫面使用時才翻）
for (const [a, b] of [['const EST=', '\n'], ['const CURN=', '\n'], ['const MODE_NAME=', '\n'], ['const PWM=', '\nlet pw'], ['const LINKHINT=', '\nconst TBL='], ['const OPN=', '\n'], ['const FN=', '\n']]) {
  const i = app.indexOf(a); if (i < 0) throw new Error('找不到 ' + a);
  for (const m of app.slice(i, app.indexOf(b, i + 1)).replace(/\$t\('(?:[^'\\]|\\.)*'/g, '').matchAll(/'((?:[^'\\]|\\.)*)'/g)) if (CJK.test(m[1]) && m[1] !== '其他') need.add(un(m[1]));
}
const body = html.slice(html.indexOf('<body>')).replace(/<script[\s\S]*?<\/script>/g, '');
for (const m of body.matchAll(/>([^<]+)<|(?:aria-label|aria-roledescription|placeholder|title|alt)="([^"]+)"/g)) { const s = m[1] || m[2]; if (CJK.test(s)) need.add(s); }
let bad = 0;
for (const lang of Object.keys(I.LANGS).filter(l => l !== I.SOURCE)) {
  const d = UI[lang] || {}, miss = [...need].filter(k => d[k] === undefined);
  const args = s => [...new Set((s.match(/\{\d(?=[?}])/g) || []))].sort().join();
  const broken = Object.entries(d).filter(([k, v]) => /["<>]/.test(v) || CJK.test(v) || args(k) !== args(v));
  const unused = Object.keys(d).filter(k => !need.has(k));
  miss.forEach(k => console.error(`[${lang}] 沒有譯文：${JSON.stringify(k)}`));
  broken.forEach(([k, v]) => console.error(`[${lang}] 譯文有問題（引號、中文或 {n} 對不上）：${JSON.stringify(k)} → ${JSON.stringify(v)}`));
  if (process.argv.includes('--unused')) unused.forEach(k => console.log(`[${lang}] 沒用到：${JSON.stringify(k)}`));
  bad += miss.length + broken.length;
  console.log(`[${lang}] ${need.size} 句介面文字，缺 ${miss.length}，有問題 ${broken.length}`);
}
process.exit(bad ? 1 : 0);
