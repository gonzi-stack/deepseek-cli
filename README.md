# DeepSeek Code CLI

Terminal coding agent built exclusively for **DeepSeek V4** models (`deepseek-flash` & `deepseek-v4-pro`) — zero external npm dependencies.

## Install & Run

```bash
npm install -g github:gonzi-stack/deepseek-cli
```

```bash
deepseek cli
```

---

## Preview

### English (default)

![DeepSeek Code CLI — English](assets/screenshot-en.png)

### Español (`/language es`)

![DeepSeek Code CLI — Español](assets/screenshot-es.png)

---

## Features

- **DeepSeek Account Login (PKCE)** — sign in directly from your browser with your DeepSeek account (no API key required) or use `DEEPSEEK_API_KEY`.
- **DeepSeek V4 Only** — strict model registry supporting `deepseek-flash` (1M context) and `deepseek-v4-pro` (1M context) with `reasoning_effort` (`low` | `high` | `max`) and full `reasoning_content` preservation across tool turns.
- **OpenCode-style Auto-Compactor** — automatically compacts older history at 80% context while keeping recent ~15k tokens verbatim, plus overflow recovery.
- **Token Saver** — smart tool output truncation, old tool result pruning, `read_file` deduplication, and DeepSeek Prompt Cache optimization.
- **Interactive TUI** — live Discord-style `/` slash command palette, clickable rounded session tab cards, animated mini pixel-art mascot, `Ctrl+A` / `Ctrl+E` select-all, and colored diff previews.
- **Agentic Workflow** — parallel tool calls, isolated read-only subagents (`spawn_subagent`), native `web_search` / `web_fetch`, granular permissions (`/permissions`, `/plan`), checkpoints (`/undo`), project memory (`DEEPSEEK.md` / `AGENTS.md`), and verification loop (`/goal`).
- **Custom User Skills (`/skill`)** — create, import (`SKILL.md`), edit, delete, enable/disable with checkmarks, and view enabled token usage summaries.
- **Bilingual Fixed UI (`/language`)** — switch fixed UI labels between English (default) and Spanish without affecting your chat conversation.

## Commands

| Command | Description |
|---|---|
| `/new` | Start a new clean session |
| `/sessions` | Open saved sessions picker (auto-titled) |
| `/tabs [on\|off]` | Toggle clickable session tabs (off restores native wheel scroll) |
| `/workspace [path]` | Open or create a workspace folder |
| `/goal <task>` | Run and verify in a loop until confirmed (`effort: max`) |
| `/model [id]` | Switch between `deepseek-flash` and `deepseek-v4-pro` |
| `/effort [low\|high\|max]` | Set reasoning effort level |
| `/skill [agregar\|editar\|eliminar]` | Manage your custom skills, toggle enabled state & token summary |
| `/plan [on\|off]` | Toggle read-only Plan Mode |
| `/permissions [mode]` | `default` \| `acceptEdits` \| `plan` \| `bypassPermissions` |
| `/undo` | Undo the last file change (checkpoint) |
| `/init` | Create `DEEPSEEK.md` project memory |
| `/compact [auto on\|off]` | Manually compact conversation or toggle auto-compaction |
| `/saver [off\|balanced\|aggressive]` | Configure Token Saver mode |
| `/language [en\|es]` | Change fixed UI language |
| `/stats` · `/cost` | Context, cache hit rate, savings, and estimated cost |
| `/login` · `/logout` · `/whoami` | Manage DeepSeek account session |
| `/key <api-key>` | Save `DEEPSEEK_API_KEY` as an alternative |
| `/help` · `/exit` | Show help or exit |

## License

[MIT](LICENSE)
