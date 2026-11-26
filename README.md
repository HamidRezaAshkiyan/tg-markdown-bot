# tg-markdown-bot

A Telegram bot that renders **GitHub Flavored Markdown** using Telegram's native **[Rich Messages API](https://core.telegram.org/bots/api#rich-message-formatting-options)** (`sendRichMessage`, with automatic HTML fallback) across personal DMs, groups, channels, and inline mode.

> **New here?** Follow the full step-by-step setup guide in **[SETUP.md](./SETUP.md)** (BotFather, local Python, Cloudflare Workers, Groups, Channels, Inline Mode, and Troubleshooting).

This repository includes **two feature-identical implementations** so you can compare and pick the one that fits best:

| Feature | `python/` (`python-telegram-bot`) | `cloudflare-worker/` (TypeScript) |
| :--- | :--- | :--- |
| **Transport** | Long polling (works behind NAT/VPN) | HTTPS Webhook (instant edge response) |
| **Hosting** | Local machine, VPS, or Docker | Cloudflare Workers free tier (24/7, \$0) |
| **Runtime deps** | `python-telegram-bot`, `python-dotenv` | Zero runtime dependencies |
| **Best for** | Instant local testing, private networks | Always-on production with zero server maintenance |

> **Important:** Telegram allows only one delivery mode per bot token at a time. If you set a webhook for the Cloudflare Worker and later want to test the Python polling bot with the same token, run the webhook script with `--delete` (macOS) or `-Delete` (Windows) first.

---

## Supported Workflows

1. **Personal DM:** Send any Markdown text or upload a `.md`/`.txt` file → get a styled Telegram message back.
   - If `TARGET_CHANNELS` is configured, each preview includes **📢 Post to @channel** buttons that publish cleanly via `copyMessage` (stripping the buttons).
2. **Groups:** Run `/md <your markdown>` or reply to any message with `/md`.
3. **Channels:**
   - **DM → Channel:** Preview in DM, tap the publish button.
   - **In-Channel Auto-Format:** Add the bot as a channel admin with *Edit messages of others* permission:
     - `CHANNEL_AUTO_FORMAT=prefix` *(default)*: Start a channel post with `#md` or `/md` and the bot strips the prefix and formats the post in-place.
     - `CHANNEL_AUTO_FORMAT=all`: Automatically formats any channel post containing Markdown.
     - `CHANNEL_AUTO_FORMAT=off`: Disables auto-editing.
4. **Inline Mode (Anywhere):** Type `@YourBotName **bold** _italic_` in any chat, group, or channel and tap the result card.

---

## Supported Markdown Syntax (Telegram Rich Messages)

- Native headings `#` through `######`
- `**bold**`, `*italic*`, `_italic_`, `~~strike~~`, `==marked highlight==`, `||spoiler||`
- `` `inline code` `` and fenced ```` ```lang ```` code blocks
- Native GFM tables (`| Col A | Col B |`) with alignment, borders, and striping
- Native bullet lists (`-`, `*`, `+`), numbered lists (`1.`), and checklists (`- [x]`, `- [ ]`)
- Native blockquotes (`>`), collapsible `<details><summary>...</summary>...</details>` blocks, and footnotes (`[^1]`)
- Native LaTeX math formulas (`$x^2 + y^2$` and `$$E = mc^2$$`)
- Native horizontal rules (`---`) and automatic RTL detection (`is_rtl: true`) for Persian/Arabic text
- Up to **32,768 UTF-8 characters** per message (auto-chunked cleanly above that, with automatic `parse_mode="HTML"` fallback if needed)

---

## 1. Create Your Bot in BotFather

1. Open [@BotFather](https://t.me/BotFather) and run `/newbot` to get your `BOT_TOKEN`.
2. *(For inline mode)* Run `/setinline` → select your bot → set a placeholder like `Type Markdown...`.
3. *(Optional)* Run `/setcommands` and paste:
   ```text
   start - Welcome & quick guide
   help - Markdown formatting cheat sheet
   md - Format Markdown text (or reply to a message)
   channels - List configured target channels
   id - Show your user ID and current chat ID
   ```

---

## 2. Option A — Run the Python Bot (Local Polling)

```bash
cd python
python3.12 -m venv .venv
source .venv/bin/activate        # Windows PowerShell: .\.venv\Scripts\Activate.ps1
pip install -e ".[dev]"

cp .env.example .env             # Edit .env and paste your BOT_TOKEN
python -m tg_markdown_bot
```

Run tests:
```bash
pytest
```

---

## 3. Option B — Deploy the Cloudflare Worker (Free 24/7 Serverless)

```bash
cd cloudflare-worker
npm install

# Run unit tests & typecheck
npm test
npm run typecheck

# Authenticate with Cloudflare (one-time)
npx wrangler login

# Set secrets
npx wrangler secret put BOT_TOKEN
npx wrangler secret put WEBHOOK_SECRET   # Any random secret string

# Deploy
npm run deploy
```

Then register the webhook with your deployed Worker URL (`https://tg-markdown-bot.<your-subdomain>.workers.dev`):

**macOS / Linux:**
```bash
chmod +x scripts/set-webhook.sh
BOT_TOKEN="your-token" \
WORKER_URL="https://tg-markdown-bot.<your-subdomain>.workers.dev" \
WEBHOOK_SECRET="your-secret" \
./scripts/set-webhook.sh
```

**Windows (PowerShell 7):**
```powershell
./scripts/set-webhook.ps1 `
  -BotToken "your-token" `
  -WorkerUrl "https://tg-markdown-bot.<your-subdomain>.workers.dev" `
  -WebhookSecret "your-secret"
```

To remove the webhook (e.g., to switch back to Python polling):
- macOS/Linux: `BOT_TOKEN="your-token" ./scripts/set-webhook.sh --delete`
- Windows: `./scripts/set-webhook.ps1 -BotToken "your-token" -Delete`
