// 公版更新：複製出去的網站把公版（範本 repo）的最新程式碼更新進自己的 GitHub repo，
// Vercel 會自動重新部署，部署時資料庫也自動升級（scripts/setup-db.mjs）。行程內容存在資料庫，不受影響。
// 需要網站主人先用 set_github_token 存一次 GitHub 權杖（只要那個 repo 的 Contents 讀寫權限）。
const { SITE, TEMPLATE_REPO, TEMPLATE_SITE } = require('./env');
const AUTH = require('./auth');

const GH = 'https://api.github.com';
// 會被公版覆蓋的程式碼；其他檔案（例如網站主人自己加的）保持不動
const MANAGED = [/^api\//, /^dist\//, /^supabase\//, /^scripts\//, /^docs\//, /^(vercel\.json|package\.json|package-lock\.json|README\.md|\.gitignore|\.vercelignore)$/];
const managed = p => MANAGED.some(re => re.test(p));
const repoOf = url => { const m = String(url || '').match(/github\.com[/:]([^/]+)\/([^/#?]+?)(?:\.git)?\/?$/i); return m ? `${m[1]}/${m[2]}` : ''; };
const TEMPLATE = repoOf(TEMPLATE_REPO);

async function gh(path, { token, method = 'GET', body } = {}) {
  const r = await fetch(path.startsWith('http') ? path : `${GH}${path}`, {
    method,
    headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'trip-site-updater', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const text = await r.text();
  const data = text ? JSON.parse(text) : null;
  if (!r.ok) { const e = new Error(`GitHub ${r.status}：${(data && data.message) || text.slice(0, 120)}`); e.status = r.status; throw e; }
  return data;
}

// 這個網站部署自哪個 repo：存過的設定 > Vercel 的系統環境變數
async function siteRepo() {
  const saved = await AUTH.getSecret('github');
  const envRepo = process.env.VERCEL_GIT_REPO_OWNER && process.env.VERCEL_GIT_REPO_SLUG ? `${process.env.VERCEL_GIT_REPO_OWNER}/${process.env.VERCEL_GIT_REPO_SLUG}` : '';
  return {
    repo: (saved && saved.repo) || envRepo,
    branch: (saved && saved.branch) || process.env.VERCEL_GIT_COMMIT_REF || 'main',
    token: saved && saved.token,
    provider: process.env.VERCEL_GIT_PROVIDER || (envRepo ? 'github' : ''),
  };
}
const isTemplate = repo => SITE === TEMPLATE_SITE || (!!repo && repo.toLowerCase() === TEMPLATE.toLowerCase());

async function templateHead(token) {
  const c = await gh(`/repos/${TEMPLATE}/commits/main`, { token });
  return { sha: c.sha, tree: c.commit.tree.sha, date: c.commit.committer.date, message: c.commit.message.split('\n')[0] };
}
async function changelog(since, token, limit = 15) {
  try {
    if (since) {
      const cmp = await gh(`/repos/${TEMPLATE}/compare/${since}...main`, { token });
      return { count: cmp.ahead_by, items: cmp.commits.slice(-limit).reverse().map(c => `${c.commit.committer.date.slice(0, 10)} ${c.commit.message.split('\n')[0]}`) };
    }
    const list = await gh(`/repos/${TEMPLATE}/commits?sha=main&per_page=${limit}`, { token });
    return { count: null, items: list.map(c => `${c.commit.committer.date.slice(0, 10)} ${c.commit.message.split('\n')[0]}`) };
  } catch { return { count: null, items: [] }; }
}
const tree = async (repo, sha, token) => (await gh(`/repos/${repo}/git/trees/${sha}?recursive=1`, { token })).tree.filter(x => x.type === 'blob');

// 比對：公版有、這裡沒有或內容不同的檔案；公版已刪掉的程式碼檔
function diff(tpl, mine) {
  const have = new Map(mine.map(x => [x.path, x]));
  const want = new Map(tpl.filter(x => managed(x.path)).map(x => [x.path, x]));
  const changed = [...want.values()].filter(x => { const h = have.get(x.path); return !h || h.sha !== x.sha || h.mode !== x.mode; });
  const removed = mine.filter(x => managed(x.path) && !want.has(x.path));
  return { changed, removed };
}

const NO_GIT = name => ({
  can_update: false,
  reason: '這個網站不是從 GitHub repo 部署的（例如用 vercel 指令直接上傳），沒辦法自動更新。',
  how: [
    '能執行指令的 AI（例如 Claude Code）可以照這幾步更新，行程內容不會變：',
    `git clone --depth 1 ${TEMPLATE_REPO}.git trip-update && cd trip-update`,
    `npx -y vercel@latest link --yes --project ${name}`,
    'npx -y vercel@latest --prod --yes',
  ],
});

async function checkUpdate() {
  const s = await siteRepo();
  if (isTemplate(s.repo)) return { is_template: true, message: '這個網站就是公版本身，不需要更新。複製出去的網站可以用 check_update／update_site 更新到這裡的最新版本。', template: TEMPLATE_REPO };
  const sync = await AUTH.getSecret('template_sync');
  let head;
  try { head = await templateHead(s.token); } catch (e) { return { error: `讀不到公版（${e.message}）`, template: TEMPLATE_REPO }; }
  const log = await changelog(sync && sync.sha, s.token);
  const out = { template: TEMPLATE_REPO, latest: { sha: head.sha.slice(0, 7), date: head.date, message: head.message }, last_update: sync ? { sha: sync.sha.slice(0, 7), at: sync.at } : null, whats_new: log.items };
  if (!s.repo) return { ...out, ...NO_GIT(new URL(SITE).hostname.split('.')[0]) };
  out.site_repo = `https://github.com/${s.repo}`;
  if (!s.token) {
    return { ...out, can_update: false, needs_token: true, up_to_date: sync ? sync.sha === head.sha : null,
      next: `要一鍵更新，請網站主人建立一個 GitHub 權杖並用 set_github_token 存進來（只要做一次）：到 https://github.com/settings/personal-access-tokens/new → Repository access 選「Only select repositories」→ ${s.repo} → Permissions 的 Contents 設為「Read and write」→ 產生後把權杖給 AI。` };
  }
  try {
    const ref = await gh(`/repos/${s.repo}/git/ref/heads/${encodeURIComponent(s.branch)}`, { token: s.token });
    const mineCommit = await gh(`/repos/${s.repo}/git/commits/${ref.object.sha}`, { token: s.token });
    const d = diff(await tree(TEMPLATE, head.tree, s.token), await tree(s.repo, mineCommit.tree.sha, s.token));
    const n = d.changed.length + d.removed.length;
    return { ...out, can_update: n > 0, up_to_date: n === 0, files_to_update: n, files: [...d.changed.map(x => x.path), ...d.removed.map(x => `（刪除）${x.path}`)].slice(0, 40),
      next: n ? '用 update_site 更新（行程內容不會變，約 1–2 分鐘後新版上線）。' : '已經是最新版本。' };
  } catch (e) {
    return { ...out, can_update: false, error: e.status === 401 || e.status === 404 ? `GitHub 權杖沒有 ${s.repo} 的權限（${e.message}），請重新用 set_github_token 存一個有 Contents 讀寫權限的權杖。` : e.message };
  }
}

// 限制同時上傳的數量，避免 GitHub 擋請求
async function pool(list, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k]); } })); return out; }

async function updateSite() {
  const s = await siteRepo();
  if (isTemplate(s.repo)) return { is_template: true, message: '這個網站就是公版本身，不需要更新。' };
  if (!s.repo) return NO_GIT(new URL(SITE).hostname.split('.')[0]);
  if (!s.token) { const c = await checkUpdate(); return { updated: false, ...c }; }
  const head = await templateHead(s.token);
  const ref = await gh(`/repos/${s.repo}/git/ref/heads/${encodeURIComponent(s.branch)}`, { token: s.token });
  const parent = await gh(`/repos/${s.repo}/git/commits/${ref.object.sha}`, { token: s.token });
  const d = diff(await tree(TEMPLATE, head.tree, s.token), await tree(s.repo, parent.tree.sha, s.token));
  const sync = await AUTH.getSecret('template_sync');
  if (!d.changed.length && !d.removed.length) {
    await AUTH.setSecret('template_sync', { sha: head.sha, at: new Date().toISOString() });
    return { updated: false, up_to_date: true, message: '已經是最新版本，不用更新。' };
  }
  // 公版的檔案內容（blob）複製到這個 repo
  const entries = await pool(d.changed, 6, async x => {
    const blob = await gh(`/repos/${TEMPLATE}/git/blobs/${x.sha}`, { token: s.token });
    const made = await gh(`/repos/${s.repo}/git/blobs`, { token: s.token, method: 'POST', body: { content: blob.content.replace(/\n/g, ''), encoding: 'base64' } });
    return { path: x.path, mode: x.mode, type: 'blob', sha: made.sha };
  });
  for (const x of d.removed) entries.push({ path: x.path, mode: x.mode, type: 'blob', sha: null });
  const t = await gh(`/repos/${s.repo}/git/trees`, { token: s.token, method: 'POST', body: { base_tree: parent.tree.sha, tree: entries } });
  const commit = await gh(`/repos/${s.repo}/git/commits`, { token: s.token, method: 'POST', body: { message: `更新到公版最新版本（${head.sha.slice(0, 7)}）\n\n來源：${TEMPLATE_REPO}/commit/${head.sha}`, tree: t.sha, parents: [parent.sha] } });
  await gh(`/repos/${s.repo}/git/refs/heads/${encodeURIComponent(s.branch)}`, { token: s.token, method: 'PATCH', body: { sha: commit.sha } });
  await AUTH.setSecret('template_sync', { sha: head.sha, at: new Date().toISOString() });
  const log = await changelog(sync && sync.sha, s.token);
  return {
    updated: true, files_updated: d.changed.length, files_removed: d.removed.length, commit: `https://github.com/${s.repo}/commit/${commit.sha}`,
    whats_new: log.items,
    message: `已更新 ${d.changed.length + d.removed.length} 個檔案。Vercel 正在自動重新部署，約 1–2 分鐘後新版上線（資料庫會一併升級，行程內容不會變）。如果有開著的網站，重新打開就是新版。`,
  };
}

async function setGithubToken({ token, repo, branch, remove }) {
  if (remove) { await AUTH.delSecret('github'); return { saved: false, message: '已移除 GitHub 權杖。' }; }
  token = String(token || '').trim();
  if (!/^(github_pat_|ghp_|gho_|ghu_|ghs_)[A-Za-z0-9_]{20,}$/.test(token)) { const e = new Error('這看起來不像 GitHub 權杖（應該以 github_pat_ 或 ghp_ 開頭）'); e.code = 400; throw e; }
  const s = await siteRepo();
  const target = repoOf(repo) || String(repo || '').replace(/^\/+|\/+$/g, '') || s.repo;
  if (!target) { const e = new Error('不知道這個網站的 GitHub repo，請一併提供 repo（例如 yourname/rome-2027）'); e.code = 400; throw e; }
  let info;
  try { info = await gh(`/repos/${target}`, { token }); } catch (e) { const er = new Error(`這個權杖讀不到 ${target}（${e.message}）。請確認建立權杖時有選這個 repo。`); er.code = 400; throw er; }
  if (info.permissions && info.permissions.push === false) { const e = new Error(`這個權杖對 ${target} 只有讀取權限，請把 Contents 設為「Read and write」`); e.code = 400; throw e; }
  await AUTH.setSecret('github', { token, repo: info.full_name, branch: branch || s.branch || info.default_branch || 'main', at: new Date().toISOString() });
  return { saved: true, repo: info.full_name, message: `已存好 GitHub 權杖（只用來更新 ${info.full_name}）。現在可以用 check_update 看有什麼新功能，用 update_site 一鍵更新。` };
}

module.exports = { checkUpdate, updateSite, setGithubToken, TEMPLATE };
