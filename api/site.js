// 依部署環境產生的檔案：/config.js、/manifest.webmanifest、/ai（llms.txt）、/skill.md（使用手冊）、/install.sh、/duplicate。
// 範本在 docs/，{{SITE}} 等變數換成這個網站自己的網址與旅程名稱，同一份程式碼部署到哪裡都正確。
const { SITE, SB_URL, SB_KEY, MCP_NAME } = require('./_lib/env');
const D = require('./_lib/docs');

const FILES = {
  llms: ['llms.txt', 'text/plain; charset=utf-8'],
  skill: ['skill.md', 'text/markdown; charset=utf-8'],
  install: ['install.sh', 'text/plain; charset=utf-8'],
  duplicate: ['duplicate.md', 'text/plain; charset=utf-8'],
  manifest: ['manifest.webmanifest', 'application/manifest+json'],
};

module.exports = async function handler(req, res) {
  const f = String(req.query.f || '');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-cache, max-age=0');
  if (f === 'config') {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    return res.status(200).send(`window.BALI_CONFIG=${JSON.stringify({ url: SB_URL, key: SB_KEY, site: SITE, mcp: MCP_NAME })};\n`);
  }
  const file = FILES[f];
  if (!file) return res.status(404).send('not found');
  const text = D.read(file[0]);
  res.setHeader('Content-Type', file[1]);
  const v = await D.vars();
  // install.sh 會被 curl | sh 執行：旅程名稱是任何人都能改的內容，拿掉所有 shell 特殊字元
  if (f === 'install') for (const k of ['LABEL', 'SHORT', 'DATES']) v[k] = String(v[k]).replace(/["'`$\\!;|<>(){}\[\]\n\r]/g, '');
  return res.status(200).send(D.fill(text, v, f === 'manifest'));
};
