# tg-markdown-bot — Telegram Serverless implementation

Third implementation of [tg-markdown-bot](../README.md), running entirely on
[Telegram Serverless](https://core.telegram.org/bots/serverless): no server,
no webhook to register, no bot token in code or config.

Feature-identical to the Python and Cloudflare Worker versions:

- **DMs:** send Markdown text or a `.md`/`.markdown`/`.txt` file → Rich Message back,
  with optional "📢 Post to @channel" publish buttons
- **Groups:** `/md <markdown>` or reply to a message with `/md`
- **Channels:** in-channel auto-format (`#md` prefix by default) by editing the post in place
- **Inline mode:** `@YourBotName **bold**` anywhere
- **Mini App editor:** `/editor` opens a Markdown editor with toolbar, live preview,
  draft autosave, "Send to me", channel publish buttons, and `.md` download
- **Get .md file:** every DM preview has a button that sends the source back as `post.md`
- Automatic RTL detection, 32,768-char chunking, HTML fallback if Rich Messages fail

## Layout

Authored in TypeScript under `src/`; `npm run build` strips types into
`tgcloud/` because Telegram Serverless deploys only `.js` modules.
Edit `src/`, never the generated `tgcloud/` output.

```
src/
  handlers/
    message.ts         DMs, groups, commands, .md uploads
    channel_post.ts    in-channel auto-format
    callback_query.ts  publish-to-channel buttons
    inline_query.ts    inline mode
  lib/
    bot.ts             all bot logic (createBot(api, config), unit-tested with a mock)
    converter.ts       Markdown → Telegram HTML fallback converter
    config.ts          ALLOWED_USER_IDS, TARGET_CHANNELS, CHANNEL_AUTO_FORMAT
    telegram.ts        Bot API types + the SDK api surface
  endpoints/
    getConfig.ts       Mini App: configured target channels
    sendMarkdown.ts    Mini App: render + send to DM or a channel
  miniapp/             editor front-end (app.ts, index.html, styles.css)
  schema.ts            no tables — this bot is stateless (source cache only)
tgcloud/               generated JS (build output, deployed as-is)
dist/                  generated Mini App build (static hosting)
tests/                 node:test suites (converter parity + bot behaviour)
```

## Configuration

Serverless has no environment variables or secrets store, so settings live in
`src/lib/config.ts`. Edit, rebuild, then redeploy:

| Setting | Meaning |
| :--- | :--- |
| `ALLOWED_USER_IDS` | Telegram user IDs allowed in DMs/publishing. `[]` = everyone |
| `TARGET_CHANNELS` | e.g. `["@yourchannel", "-1001234567890"]` for publish buttons |
| `CHANNEL_AUTO_FORMAT` | `"prefix"` (default), `"all"`, or `"off"` |
| `MINI_APP_URL` | `https://app<app_id>.tgcloud.ai/` printed by `tgcloud push`; enables `/editor` |

## Deploy

1. In [@BotFather](https://t.me/BotFather), open your bot → **Serverless** → turn it on.
   - ⚠️ A bot can only receive updates in one place. Turning Serverless on for a bot
     that currently runs on Cloudflare/Python takes over its updates. Use a separate
     bot if you want to keep the other implementation live.
   - For inline mode, also run `/setinline` in BotFather.
2. Get the CLI access token: BotFather → your bot → Serverless → CLI Access.
3. Deploy:

   ```bash
   cd telegram-serverless
   npm install                 # typescript + types (dev only)
   npm run build               # src/*.ts -> tgcloud/*.js
   npm run typecheck           # optional but recommended
   npm create @tgcloud/bot .   # one-time: installs the tgcloud CLI locally
   npx tgcloud login           # paste the CLI access token
   npx tgcloud push            # deploy handlers
   npx tgcloud webhook sync    # make allowed_updates match the handlers
   ```

4. Send the bot `/start` and some Markdown.

Optional BotFather commands (`/setcommands`):

```text
start - Welcome & quick guide
help - Markdown formatting cheat sheet
md - Format Markdown text (or reply to a message)
editor - Open the Markdown editor Mini App
channels - List configured target channels
id - Show your user ID and current chat ID
```

## Tests

```bash
npm test
```

## Notes / differences from the other implementations

- No `BOT_TOKEN` or `WEBHOOK_SECRET` anywhere: the platform owns the webhook
  and the SDK's `api` object is already authenticated as your bot.
- `.md` uploads are fetched with `api.getFileContent(file_id)`; the platform
  resolves the download, so no file URL or token handling is needed.
- Inline result IDs use a small local hash instead of SHA-256
  (`crypto.subtle` is not guaranteed in the Serverless sandbox).
