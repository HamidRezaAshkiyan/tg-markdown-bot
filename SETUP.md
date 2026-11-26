# Setup Guide — `tg-markdown-bot`

This guide walks through setting up the bot from scratch — starting in your **personal DM**, then adding it to **groups**, **channels**, and **inline mode** — for both the **Python** and **Cloudflare Worker** versions.

---

## Step 1: Create Your Bot in Telegram (`@BotFather`)

1. Open Telegram and message **[@BotFather](https://t.me/BotFather)**.
2. Send `/newbot`, choose a display name (e.g., `Markdown Formatter`), and choose a username ending in `bot` (e.g., `my_md_formatter_bot`).
3. Copy the **HTTP API token** (`BOT_TOKEN`) — keep it secret and never commit it to Git.
4. **Enable Inline Mode** (so you can type `@yourbot **bold**` in any chat):
   - Send `/setinline` → pick your bot → enter a placeholder like `Type Markdown...`
5. **Set the Bot Command Menu** (optional, makes `/` autocomplete nice):
   - Send `/setcommands` → pick your bot → paste:
     ```text
     start - Welcome & quick guide
     help - Markdown formatting cheat sheet
     md - Format Markdown text (or reply to a message)
     channels - List configured target channels
     id - Show your user ID and current chat ID
     ```

---

## Step 2: Choose How to Run the Bot

You can run **either** Option A (Python locally) or Option B (Cloudflare Worker free 24/7).

> **Note:** Telegram allows only one active delivery method per bot token (either polling **or** webhook). If you switch from Cloudflare Worker back to Python, delete the webhook first (see [Switching Modes](#switching-between-python-and-cloudflare-worker)).

---

### Option A: Python Bot (Fastest for Local Testing)

**Requirements:** Python 3.11+

#### macOS / Linux
```bash
cd python
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"

cp .env.example .env
# Open .env and paste your BOT_TOKEN
python -m tg_markdown_bot
```

#### Windows (PowerShell 7)
```powershell
cd python
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e ".[dev]"

Copy-Item .env.example .env
# Open .env and paste your BOT_TOKEN
python -m tg_markdown_bot
```

Open your bot in Telegram and send `/start` or paste any Markdown!

---

### Option B: Cloudflare Worker (Free 24/7 Serverless Hosting)

**Requirements:** Node.js 20+ and a free [Cloudflare account](https://dash.cloudflare.com/sign-up).

1. **Install dependencies & log in to Cloudflare:**
   ```bash
   cd cloudflare-worker
   npm install
   npx wrangler login
   ```
2. **Set your secrets in Cloudflare:**
   ```bash
   npx wrangler secret put BOT_TOKEN
   npx wrangler secret put WEBHOOK_SECRET
   ```
   - For `WEBHOOK_SECRET`, enter any random string (e.g., `my-super-secret-token-2026`). Telegram will send this in the `X-Telegram-Bot-Api-Secret-Token` header so unauthorized callers cannot spoof updates.
3. **Deploy the Worker:**
   ```bash
   npm run deploy
   ```
   Wrangler will print your live URL, e.g.:
   `https://tg-markdown-bot.<your-subdomain>.workers.dev`
4. **Register the Telegram Webhook:**

   **macOS / Linux:**
   ```bash
   chmod +x scripts/set-webhook.sh
   BOT_TOKEN="YOUR_BOT_TOKEN" \
   WORKER_URL="https://tg-markdown-bot.<your-subdomain>.workers.dev" \
   WEBHOOK_SECRET="YOUR_WEBHOOK_SECRET" \
   ./scripts/set-webhook.sh
   ```

   **Windows (PowerShell 7):**
   ```powershell
   ./scripts/set-webhook.ps1 `
     -BotToken "YOUR_BOT_TOKEN" `
     -WorkerUrl "https://tg-markdown-bot.<your-subdomain>.workers.dev" `
     -WebhookSecret "YOUR_WEBHOOK_SECRET"
   ```

   You should see `{"ok":true,"result":true,"description":"Webhook was set"}`.

5. **Optional Worker variables** (`ALLOWED_USER_IDS`, `TARGET_CHANNELS`, `CHANNEL_AUTO_FORMAT`):
   - Edit `[vars]` in `cloudflare-worker/wrangler.toml` and re-run `npm run deploy`, **or** configure them in Cloudflare Dashboard → *Workers & Pages* → `tg-markdown-bot` → *Settings* → *Variables and Secrets*.

---

## Step 3: Lock Down Access to Yourself (Recommended)

Before connecting channels, restrict DM & channel-publishing access to your own Telegram account:

1. Send `/id` to your bot in DM.
2. Copy the numeric `User ID` (e.g., `123456789`).
3. Set `ALLOWED_USER_IDS=123456789` (comma-separated for multiple users):
   - **Python:** in `python/.env`, then restart the bot.
   - **Cloudflare Worker:** in `cloudflare-worker/wrangler.toml` (or Dashboard) and re-deploy.

---

## Step 4: Use in Groups

1. Open your Telegram group → **Add Members** → add `@YourBotName`.
2. In the group, use either:
   - `/md **Hello** from the group!`
   - Reply to any existing plain-text Markdown message with `/md`.

*(Group Privacy Mode in `@BotFather` can stay **Enabled** — `/md` commands always reach the bot.)*

---

## Step 5: Use in Channels

First, add your bot to the channel as an **Administrator**:
- Open Channel → **Administrators** → **Add Admin** → select `@YourBotName`.
- Grant **Post Messages** (for DM → Channel publishing) and **Edit Messages of Others** (for in-channel auto-formatting).

### Mode 1: Preview in DM → One-Tap Publish to Channel
1. Find your channel identifier:
   - **Public channel:** `@your_channel_username`
   - **Private channel:** Forward any post from your channel to `@userinfobot` or `@RawDataBot` to get the `-100...` chat ID.
2. Set `TARGET_CHANNELS=@your_channel,-1001234567890` in `.env` or `wrangler.toml`.
3. Send Markdown to your bot in DM → review the styled preview → tap **📢 Post to @your_channel**.
   - The bot publishes a clean copy via `copyMessage` (without the buttons) and updates the button to **✅ Posted**.

### Mode 2: Auto-Format Posts Directly Inside the Channel
Controlled by `CHANNEL_AUTO_FORMAT`:
- `prefix` *(default, safest)*: Start a channel post with `#md` or `/md` on the first line. The bot strips the marker and edits your post in-place into styled HTML.
  ```markdown
  #md
  # Weekly Update
  - Shipped **v1.2**
  - Fixed `auth_token` bug
  ```
- `all`: Every channel post containing Markdown syntax is automatically edited in-place.
- `off`: Disables in-channel auto-editing (use DM → Channel button only).

---

## Step 6: Use Inline Mode in Any Chat

Once `/setinline` is enabled in `@BotFather`, you don't even need to add the bot to a chat:
1. In **any** DM, group, or channel, type `@YourBotName **Hello** _world_`.
2. Tap **✨ Send styled Markdown** in the popup above the input box.

---

## Switching Between Python and Cloudflare Worker

- **Cloudflare Worker → Python polling:** Delete the webhook first, otherwise Python will fail with `409 Conflict: terminated by other getUpdates request`:
  - macOS/Linux: `BOT_TOKEN="..." ./cloudflare-worker/scripts/set-webhook.sh --delete`
  - Windows: `./cloudflare-worker/scripts/set-webhook.ps1 -BotToken "..." -Delete`
- **Python polling → Cloudflare Worker:** Stop the Python process (`Ctrl+C`) and run `set-webhook.sh` / `set-webhook.ps1`.

---

## Troubleshooting

| Symptom | Cause & Fix |
| :--- | :--- |
| `409 Conflict` in Python | A webhook is still registered or another instance is running. Delete the webhook with `--delete` / `-Delete`. |
| Bot ignores DM messages | Check `ALLOWED_USER_IDS` — send `/id` to verify your numeric user ID matches. |
| "Failed: chat not found" when posting to channel | Ensure the bot is added as a **Channel Admin** with *Post Messages* permission, and double-check the `@username` or `-100...` ID. |
| Channel post isn't auto-formatted | Verify the bot has **Edit Messages of Others** admin permission, and check `CHANNEL_AUTO_FORMAT` (`prefix` requires `#md` or `/md` at the start). |
| Cloudflare Worker returns `401` | `WEBHOOK_SECRET` in Cloudflare doesn't match the `secret_token` passed to `set-webhook`. Re-run `set-webhook` with the matching secret. |
