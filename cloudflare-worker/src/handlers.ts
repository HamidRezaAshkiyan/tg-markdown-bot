import {
  looksLikeMarkdown,
  markdownToTelegramHtml,
  splitMarkdownToHtmlChunks,
  stripMdPrefix,
} from "./converter";
import {
  InlineKeyboardMarkup,
  TelegramCallbackQuery,
  TelegramClient,
  TelegramInlineQuery,
  TelegramMessage,
  TelegramUpdate,
} from "./telegram";

export type ChannelAutoFormatMode = "prefix" | "all" | "off";

export interface BotConfig {
  botToken: string;
  webhookSecret?: string;
  allowedUserIds: Set<number>;
  targetChannels: string[];
  channelAutoFormat: ChannelAutoFormatMode;
}

const WELCOME_MD = `# ✨ Markdown Formatter Bot

Send me any **standard Markdown** (GitHub or Obsidian style) and I'll reply with a cleanly styled Telegram message.

### How to use
- **Personal DM:** Paste Markdown or upload a \`.md\` file
- **Groups:** Use \`/md <your markdown>\` or reply to any message with \`/md\`
- **Channels:** Add me as an admin (with *Edit messages* permission) and start a post with \`#md\`, or publish directly from DM using \`TARGET_CHANNELS\`
- **Anywhere (Inline):** Type \`@YourBotName **hello**\` in any chat

Send \`/help\` for the full formatting cheat sheet, or \`/id\` to see your user/chat ID.`;

const HELP_MD = `# 📖 Supported Markdown Cheat Sheet

- \`# Heading 1\` → **++Heading 1++**
- \`## Heading 2\` → **Heading 2**
- \`### Heading 3\` → ***Heading 3***
- \`**bold**\` / \`*italic*\` / \`***bold italic***\`
- \`~~strikethrough~~\` / \`++underline++\` / \`||spoiler||\`
- \`\\\`inline code\\\`\` and fenced \` \`\`\`lang \` code blocks
- \`[Link](https://telegram.org)\`
- \`- bullet\` and \`1. numbered\` lists
- \`- [x] done\` and \`- [ ] todo\` checklists
- \`> Blockquotes\` and \`>! Expandable quotes\`
- Obsidian callouts: \`> [!tip] Title\` or \`> [!warning]- Collapsible\`
- GFM Tables (\`| Col A | Col B |\`) rendered in monospace
- \`---\` horizontal divider`;

function isUserAllowed(config: BotConfig, userId?: number): boolean {
  if (config.allowedUserIds.size === 0) return true;
  return userId !== undefined && config.allowedUserIds.has(userId);
}

function buildChannelKeyboard(channels: string[]): InlineKeyboardMarkup | undefined {
  if (channels.length === 0) return undefined;
  return {
    inline_keyboard: channels.map((ch, idx) => [
      { text: `📢 Post to ${ch}`, callback_data: `pub:${idx}` },
    ]),
  };
}

function extractCommand(text: string): string | null {
  const match = text.trimStart().match(/^\/([a-zA-Z0-9_]+)(?:@\w+)?(?:\s|$)/);
  return match ? match[1].toLowerCase() : null;
}

async function sendStyledChunks(
  tg: TelegramClient,
  chatId: number,
  replyToMessageId: number,
  rawMarkdown: string,
  replyMarkup?: InlineKeyboardMarkup,
): Promise<void> {
  const chunks = splitMarkdownToHtmlChunks(rawMarkdown);
  if (chunks.length === 0) {
    await tg.sendMessage(chatId, "Nothing to format.", { replyToMessageId });
    return;
  }

  for (const chunk of chunks) {
    await tg.sendMessage(chatId, chunk, {
      parseMode: "HTML",
      replyToMessageId,
      replyMarkup,
      disableLinkPreview: true,
    });
  }
}

async function handleMessage(
  tg: TelegramClient,
  config: BotConfig,
  msg: TelegramMessage,
): Promise<void> {
  const isPrivate = msg.chat.type === "private";
  const text = msg.text ?? "";
  const cmd = text ? extractCommand(text) : null;

  if (cmd === "start" || cmd === "help") {
    if (isPrivate && !isUserAllowed(config, msg.from?.id)) return;
    const md = cmd === "start" ? WELCOME_MD : HELP_MD;
    await tg.sendMessage(msg.chat.id, markdownToTelegramHtml(md), {
      parseMode: "HTML",
      replyToMessageId: msg.message_id,
      disableLinkPreview: true,
    });
    return;
  }

  if (cmd === "id") {
    const userId = msg.from?.id ?? "unknown";
    await tg.sendMessage(
      msg.chat.id,
      `<b>User ID:</b> <code>${userId}</code>\n<b>Chat ID:</b> <code>${msg.chat.id}</code> (<i>${msg.chat.type}</i>)`,
      { parseMode: "HTML", replyToMessageId: msg.message_id },
    );
    return;
  }

  if (cmd === "channels") {
    if (!isUserAllowed(config, msg.from?.id)) return;
    if (config.targetChannels.length === 0) {
      await tg.sendMessage(
        msg.chat.id,
        "No target channels configured yet.\nSet <code>TARGET_CHANNELS=@yourchannel,-1001234567890</code> in <code>wrangler.toml</code> or Worker variables.",
        { parseMode: "HTML", replyToMessageId: msg.message_id },
      );
      return;
    }
    const list = config.targetChannels.map((ch) => `• <code>${ch}</code>`).join("\n");
    await tg.sendMessage(msg.chat.id, `<b>Configured target channels:</b>\n${list}`, {
      parseMode: "HTML",
      replyToMessageId: msg.message_id,
    });
    return;
  }

  if (cmd === "md") {
    if (isPrivate && !isUserAllowed(config, msg.from?.id)) return;
    let { body } = stripMdPrefix(text);
    if (!body && msg.reply_to_message) {
      body = msg.reply_to_message.text ?? msg.reply_to_message.caption ?? "";
    }
    if (!body.trim()) {
      await tg.sendMessage(
        msg.chat.id,
        "Usage: <code>/md **your markdown**</code> or reply to any message with <code>/md</code>.",
        { parseMode: "HTML", replyToMessageId: msg.message_id },
      );
      return;
    }
    const keyboard = isPrivate ? buildChannelKeyboard(config.targetChannels) : undefined;
    await sendStyledChunks(tg, msg.chat.id, msg.message_id, body, keyboard);
    return;
  }

  // Personal DM: plain text or .md/.txt file
  if (!isPrivate) return;
  if (!isUserAllowed(config, msg.from?.id)) return;

  if (msg.document) {
    const filename = (msg.document.file_name ?? "").toLowerCase();
    if (!filename.endsWith(".md") && !filename.endsWith(".markdown") && !filename.endsWith(".txt")) {
      await tg.sendMessage(msg.chat.id, "Please send a .md, .markdown, or .txt file.", {
        replyToMessageId: msg.message_id,
      });
      return;
    }
    if (msg.document.file_size && msg.document.file_size > 200_000) {
      await tg.sendMessage(msg.chat.id, "File is too large (max 200 KB).", {
        replyToMessageId: msg.message_id,
      });
      return;
    }
    const content = await tg.downloadFileText(msg.document.file_id);
    const keyboard = buildChannelKeyboard(config.targetChannels);
    await sendStyledChunks(tg, msg.chat.id, msg.message_id, content, keyboard);
    return;
  }

  if (text && !cmd) {
    const keyboard = buildChannelKeyboard(config.targetChannels);
    await sendStyledChunks(tg, msg.chat.id, msg.message_id, text, keyboard);
  }
}

async function handleChannelPost(
  tg: TelegramClient,
  config: BotConfig,
  post: TelegramMessage,
): Promise<void> {
  if (config.channelAutoFormat === "off") return;
  const rawText = post.text;
  if (!rawText) return;

  let body: string;
  if (config.channelAutoFormat === "prefix") {
    const res = stripMdPrefix(rawText);
    if (!res.matched || !res.body.trim()) return;
    body = res.body;
  } else {
    if (!looksLikeMarkdown(rawText)) return;
    body = stripMdPrefix(rawText).body;
  }

  const rendered = markdownToTelegramHtml(body);
  if (!rendered || rendered === rawText || rendered.length > 4096) return;

  try {
    await tg.editMessageText(post.chat.id, post.message_id, rendered, {
      parseMode: "HTML",
      disableLinkPreview: true,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.toLowerCase().includes("message is not modified")) {
      console.error("Failed to edit channel post:", msg);
    }
  }
}

async function handleCallbackQuery(
  tg: TelegramClient,
  config: BotConfig,
  query: TelegramCallbackQuery,
): Promise<void> {
  if (!query.data || !query.message) return;

  if (!isUserAllowed(config, query.from.id)) {
    await tg.answerCallbackQuery(query.id, "Not authorized.", true);
    return;
  }

  if (!query.data.startsWith("pub:")) return;
  const idx = Number.parseInt(query.data.slice(4), 10);
  const targetChannel = config.targetChannels[idx];
  if (!targetChannel) {
    await tg.answerCallbackQuery(query.id, "Channel no longer configured.", true);
    return;
  }

  try {
    await tg.copyMessage(targetChannel, query.message.chat.id, query.message.message_id);
    await tg.answerCallbackQuery(query.id, `Posted to ${targetChannel}!`);

    const existing = query.message.reply_markup;
    if (existing) {
      const updatedMarkup: InlineKeyboardMarkup = {
        inline_keyboard: existing.inline_keyboard.map((row) =>
          row.map((btn) =>
            btn.callback_data === query.data
              ? { text: `✅ Posted to ${targetChannel}`, callback_data: btn.callback_data }
              : btn,
          ),
        ),
      };
      await tg.editMessageReplyMarkup(
        query.message.chat.id,
        query.message.message_id,
        updatedMarkup,
      );
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await tg.answerCallbackQuery(query.id, `Failed: ${msg.slice(0, 160)}`, true);
  }
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function handleInlineQuery(
  tg: TelegramClient,
  inlineQuery: TelegramInlineQuery,
): Promise<void> {
  const queryText = inlineQuery.query.trim();
  if (!queryText) return;

  let rendered = markdownToTelegramHtml(queryText);
  if (!rendered) return;
  if (rendered.length > 4096) {
    rendered = `${rendered.slice(0, 4093)}...`;
  }

  const resultId = (await sha256Hex(queryText)).slice(0, 32);
  const preview = queryText.replace(/\n/g, " ").slice(0, 120);

  await tg.answerInlineQuery(inlineQuery.id, [
    {
      type: "article",
      id: resultId,
      title: "✨ Send styled Markdown",
      description: preview,
      input_message_content: {
        message_text: rendered,
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
      },
    },
  ]);
}

export async function handleUpdate(
  tg: TelegramClient,
  config: BotConfig,
  update: TelegramUpdate,
): Promise<void> {
  if (update.message) {
    await handleMessage(tg, config, update.message);
  } else if (update.channel_post) {
    await handleChannelPost(tg, config, update.channel_post);
  } else if (update.callback_query) {
    await handleCallbackQuery(tg, config, update.callback_query);
  } else if (update.inline_query) {
    await handleInlineQuery(tg, update.inline_query);
  }
}
