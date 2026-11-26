# AGENTS.md — `tg-markdown-bot`

## Overview
Dual-implementation Telegram bot rendering GitHub Flavored Markdown via Telegram's native **Rich Messages API** (`sendRichMessage`, `editMessageText` with `rich_message`, and `InputRichMessageContent`), with automatic RTL detection (`is_rtl`), 32,768-char chunking, and automatic `parse_mode="HTML"` fallback. Supports personal DMs (text + `.md` files), group `/md` commands (direct or reply), channel auto-formatting (`prefix`/`all`/`off`), stateless DM-to-channel publishing (`copyMessage`), and inline mode (`@botname <markdown>`).

## Repository Layout
- `python/` — Python 3.11+ polling bot using `python-telegram-bot`
  - `src/tg_markdown_bot/converter.py` — Pure stdlib Markdown → Telegram HTML converter & 4096-char splitter
  - `src/tg_markdown_bot/bot.py` — Telegram update handlers
  - `src/tg_markdown_bot/config.py` — Environment configuration
  - `tests/test_converter.py` — Pytest unit tests
- `cloudflare-worker/` — Zero-dependency TypeScript Cloudflare Worker webhook bot
  - `src/converter.ts` — 1:1 TypeScript port of `converter.py`
  - `src/telegram.ts` — Typed Telegram Bot API `fetch` client
  - `src/handlers.ts` — Telegram update handlers
  - `src/index.ts` — Worker `fetch` entrypoint + `X-Telegram-Bot-Api-Secret-Token` check
  - `scripts/set-webhook.sh` & `scripts/set-webhook.ps1` — Cross-platform webhook registration helpers
  - `tests/converter.test.ts` — Node native test runner suite

## Build & Test Commands
- **Python:**
  ```bash
  cd python && pytest
  ```
- **Cloudflare Worker:**
  ```bash
  cd cloudflare-worker && npm test && npm run typecheck
  ```

## Parity Rule
Keep `python/src/tg_markdown_bot/converter.py` and `cloudflare-worker/src/converter.ts` behaviorally identical whenever adding or fixing Markdown syntax rules, and update both test suites together.

## Environment Variables
- `BOT_TOKEN` (required) — Telegram BotFather token
- `ALLOWED_USER_IDS` (optional) — Comma-separated Telegram user IDs allowed in DM & channel publishing
- `TARGET_CHANNELS` (optional) — Comma-separated `@channel` or `-100...` IDs for DM publish buttons
- `CHANNEL_AUTO_FORMAT` (optional) — `prefix` (default), `all`, or `off`
- `WEBHOOK_SECRET` (Cloudflare Worker optional) — Shared secret verified via `X-Telegram-Bot-Api-Secret-Token`
