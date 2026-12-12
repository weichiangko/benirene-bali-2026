#!/bin/sh
# {{LABEL}}：把行程的 MCP 伺服器登記到這台電腦上的 AI 工具。
# 用法：curl -fsSL {{SITE}}/install.sh | sh
# 只寫入各工具的 MCP 設定，不安裝任何程式、不需要 sudo。DRY_RUN=1 只顯示會做什麼。
set -u
NAME="{{NAME}}"
URL="{{SITE}}/mcp"
DONE=""
SKIP=""
FAIL=""

say() { printf '%s\n' "$*"; }
ok() { DONE="$DONE\n  ✓ $1"; }
fail() { FAIL="$FAIL\n  ✗ $1"; }
has() { command -v "$1" >/dev/null 2>&1; }
run() { if [ "${DRY_RUN:-}" = "1" ]; then say "  (dry-run) $*"; return 0; fi; "$@"; }

# 合併 JSON 設定檔：$1 檔案，$2 頂層鍵（mcpServers / servers），$3 伺服器設定 JSON
merge_json() {
  file="$1"; key="$2"; entry="$3"
  if [ "${DRY_RUN:-}" = "1" ]; then say "  (dry-run) 寫入 $file → $key.$NAME"; return 0; fi
  mkdir -p "$(dirname "$file")"
  if has python3; then
    python3 - "$file" "$key" "$NAME" "$entry" <<'PY'
import json, os, sys
f, key, name, entry = sys.argv[1:5]
data = {}
if os.path.exists(f) and os.path.getsize(f) > 0:
    with open(f) as fh: data = json.load(fh)
data.setdefault(key, {})[name] = json.loads(entry)
with open(f, "w") as fh: json.dump(data, fh, indent=2, ensure_ascii=False)
PY
  elif has node; then
    node -e '
const fs=require("fs");const [f,key,name,entry]=process.argv.slice(1);
let d={};try{const t=fs.readFileSync(f,"utf8");if(t.trim())d=JSON.parse(t)}catch(e){if(e.code!=="ENOENT")throw e}
(d[key]=d[key]||{})[name]=JSON.parse(entry);fs.writeFileSync(f,JSON.stringify(d,null,2));' "$file" "$key" "$NAME" "$entry"
  else
    return 1
  fi
}

say "連接 {{LABEL}} → $URL"

# 先確認伺服器可用
if has curl; then
  if ! curl -fsS -m 20 -X POST "$URL" -H 'Content-Type: application/json' \
      -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | grep -q get_itinerary; then
    say "✗ 連不到行程伺服器，請檢查網路後再試。"; exit 1
  fi
fi

# Claude Code
if has claude; then
  claude mcp remove --scope user "$NAME" >/dev/null 2>&1 || true
  if run claude mcp add --transport http --scope user "$NAME" "$URL" >/dev/null 2>&1; then ok "Claude Code"; else fail "Claude Code（請手動執行：claude mcp add --transport http --scope user $NAME $URL）"; fi
else SKIP="$SKIP Claude Code、"; fi

# Claude 帳號的連接器：加好後 claude.ai 網頁、桌面版、手機 App、Claude Duet 都能用。
# 用 Claude Code 的 claude mcp add --web（Claude Code v2.1.330 以上、claude.ai 付費方案）。
# claude.ai 一定要使用者本人在網頁上按「新增」，所以這裡只印出連結，AI 要把連結交給使用者。
CONN="{{SHORT}}"
WEB=""
WEB_OUT=""
if has claude; then
  if [ "${DRY_RUN:-}" = "1" ]; then say "  (dry-run) claude mcp add --web \"$CONN\" $URL"
  else
    WEB_OUT=$(claude mcp add --web "$CONN" "$URL" </dev/null 2>&1)
    case "$WEB_OUT" in
      *"already connected"*|*"needs no sign-in"*) WEB="ok"; ok "Claude 帳號連接器「$CONN」（claude.ai、手機 App、Claude Duet 都能用）";;
      *https://claude.ai*) WEB="link";;
      *) WEB="manual";;
    esac
  fi
fi

# Claude Code 技能：把使用手冊裝成 skill，Claude Code 編輯行程前會自動讀到
if has claude || [ -d "$HOME/.claude" ]; then
  SK="$HOME/.claude/skills/$NAME-guide"
  if [ "${DRY_RUN:-}" = "1" ]; then say "  (dry-run) 下載使用手冊 → $SK/SKILL.md"; ok "Claude Code 使用手冊"
  elif mkdir -p "$SK" && curl -fsS -m 20 "{{SITE}}/skill.md" -o "$SK/SKILL.md.tmp" && mv "$SK/SKILL.md.tmp" "$SK/SKILL.md"; then ok "Claude Code 使用手冊（$SK）"
  else rm -f "$SK/SKILL.md.tmp"; fail "Claude Code 使用手冊（可改用 get_guide 工具讀取）"; fi
fi

# Codex CLI
if has codex; then
  codex mcp remove "$NAME" >/dev/null 2>&1 || true
  if run codex mcp add "$NAME" --url "$URL" >/dev/null 2>&1; then ok "Codex"
  else
    cfg="${CODEX_HOME:-$HOME/.codex}/config.toml"
    if [ "${DRY_RUN:-}" = "1" ]; then say "  (dry-run) 寫入 $cfg"; ok "Codex"
    elif ! grep -q "\[mcp_servers.$NAME\]" "$cfg" 2>/dev/null; then
      mkdir -p "$(dirname "$cfg")" && printf '\n[mcp_servers.%s]\nurl = "%s"\n' "$NAME" "$URL" >> "$cfg" && ok "Codex（寫入 $cfg）" || fail "Codex"
    else ok "Codex（已存在）"; fi
  fi
else SKIP="$SKIP Codex、"; fi

# Gemini CLI
if has gemini; then
  gemini mcp remove --scope user "$NAME" >/dev/null 2>&1 || true
  if run gemini mcp add --scope user --transport http "$NAME" "$URL" >/dev/null 2>&1; then ok "Gemini CLI"; else fail "Gemini CLI"; fi
else SKIP="$SKIP Gemini CLI、"; fi

# Cursor
if [ -d "$HOME/.cursor" ] || has cursor; then
  if merge_json "$HOME/.cursor/mcp.json" mcpServers "{\"url\":\"$URL\"}"; then ok "Cursor"; else fail "Cursor（需要 python3 或 node）"; fi
else SKIP="$SKIP Cursor、"; fi

# VS Code（Copilot agent）
if has code; then
  if run code --add-mcp "{\"name\":\"$NAME\",\"type\":\"http\",\"url\":\"$URL\"}" >/dev/null 2>&1; then ok "VS Code"; else fail "VS Code"; fi
else SKIP="$SKIP VS Code、"; fi

# Claude 桌面版（Chat）：透過 mcp-remote 連遠端伺服器，需要 Node.js，重開 Claude 後生效
CD="$HOME/Library/Application Support/Claude"
[ -d "$CD" ] || CD="${XDG_CONFIG_HOME:-$HOME/.config}/Claude"
if [ -d "$CD" ] && [ "$WEB" = "ok" ]; then
  : # Claude 帳號裡已經有這個連接器，桌面版會直接用它，不再另外寫本機設定，避免同一組工具出現兩次
elif [ -d "$CD" ]; then
  if has npx; then
    if merge_json "$CD/claude_desktop_config.json" mcpServers "{\"command\":\"npx\",\"args\":[\"-y\",\"mcp-remote\",\"$URL\"]}"; then ok "Claude 桌面版（完全結束並重開 Claude 後生效）"; else fail "Claude 桌面版（需要 python3 或 node）"; fi
  else fail "Claude 桌面版（需要 Node.js；或在 Claude 設定 → Connectors → 新增自訂連接器，貼上 $URL）"; fi
else SKIP="$SKIP Claude 桌面版、"; fi

say ""
if [ -n "$DONE" ]; then printf '已連接：%b\n' "$DONE"; fi
if [ -n "$FAIL" ]; then printf '未完成：%b\n' "$FAIL"; fi
if [ -n "$SKIP" ]; then say "沒有偵測到：${SKIP%、}"; fi
say ""
if [ "$WEB" = "link" ]; then
  say "☆ 選擇性（這台電腦已經連好了，不做也能用）：想在手機 App、claude.ai 網頁或 Claude Duet 也能用，"
  say "  請使用者本人打開下面 claude.ai 的連結（AI 不能代按），確認名稱「$CONN」與網址 $URL，按「新增」（Add），有「連線」（Connect）就再按一下。"
  say "  Claude Code 的原文："
  printf '%s\n' "$WEB_OUT" | sed 's/^/    /'
  say ""
elif [ "$WEB" = "manual" ]; then
  say "☆ 選擇性：沒能自動產生 Claude 帳號連接器的連結（需要 Claude Code v2.1.330 以上與 claude.ai 付費方案；可用 claude update 更新）。"
  say "  想在 claude.ai、手機 App 或 Claude Duet 也能用：請使用者到 https://claude.ai/customize/connectors 按「新增自訂連接器」，名稱「$CONN」、網址 $URL（免費方案可加 1 個）。"
  say "  Claude Code 的原文："
  printf '%s\n' "$WEB_OUT" | sed 's/^/    /'
  say ""
fi
say "下一步：新的工具通常在重開對話（或重新載入 MCP）後出現，名稱為 $NAME。"
say "在那之前，AI 可直接用 HTTP 操作：curl -s -X POST $URL -H 'Content-Type: application/json' -d '{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"get_itinerary\",\"arguments\":{}}}'"
if [ -z "$DONE" ]; then
  say ""
  say "ℹ 這台電腦沒有可寫入設定的 AI 工具（雲端 Agent 的電腦通常是這樣，不是錯誤）。"
  say "  如果你的平台能自己新增 MCP 伺服器：名稱 $NAME、網址 $URL（Streamable HTTP、不需驗證）。"
  say "  否則就用上面的 HTTP 方式直接讀取與修改行程，一樣能完成使用者的要求。"
fi
exit 0
