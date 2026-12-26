// Bot logic for the Telegram Serverless implementation.
//
// Ported from ../cloudflare-worker/src/handlers.ts. The only structural
// change: instead of a hand-rolled fetch client carrying a bot token, every
// Bot API call goes through the platform SDK's `api` object, which the
// handlers inject here. That keeps this module unit-testable with a mock.

import {
  isRtlText,
  looksLikeMarkdown,
  markdownToTelegramHtml,
  splitMarkdownToHtmlChunks,
  splitRichMarkdownChunks,
  stripMdPrefix,
  TELEGRAM_RICH_MAX_LENGTH,
} from "./converter.ts";
import type { BotConfig } from "./config.ts";
import type {
  InputFileCtor,
  KeyValueStore,
  InlineKeyboardMarkup,
  TelegramApi,
  TelegramCallbackQuery,
  TelegramInlineQuery,
  TelegramMessage,
} from "./telegram.ts";

const WELCOME_MD = `# ✨ Telegram Rich Markdown Bot

Send me any **GitHub Flavored Markdown** and I'll render it using Telegram's native **Rich Messages** (real headings, tables, checklists, math formulas, collapsible sections, and up to 32,768 characters).

### How to use
- **Personal DM:** Paste Markdown or upload a \`.md\` file
- **Groups:** Use \`/md <your markdown>\` or reply to any message with \`/md\`
- **Channels:** Add me as an admin (with *Edit messages* permission) and start a post with \`#md\`, or publish directly from DM
- **Anywhere (Inline):** Type \`@YourBotName **hello**\` in any chat

Send \`/editor\` to write in the Mini App editor, \`/help\` for the full Rich Markdown cheat sheet, or \`/id\` to see your user/chat ID.`;

const HELP_MD = `# 📖 Telegram Rich Markdown Cheat Sheet

| Syntax | Result |
| :--- | :--- |
| \`#\` .. \`######\` | Native Headings (H1–H6) |
| \`**bold**\` / \`*italic*\` | **bold** / *italic* |
| \`~~strike~~\` / \`==mark==\` | ~~strike~~ / ==mark== |
| \`\\|\\|spoiler\\|\\|\` | ||spoiler|| |
| \`\\\`code\\\`\` / \`\\\`\\\`\\\`lang\` | Inline & fenced code |
| \`$x^2 + y^2$\` / \`$$E=mc^2$$\` | Native LaTeX math |
| \`- [x] Done\` / \`- [ ] Todo\` | Native checklists |
| \`> Quote\` | Native blockquotes |
| \`<details><summary>...</summary>...</details>\` | Collapsible blocks |
| \`[^1]\` + \`[^1]: Note\` | Native footnotes |
| \`---\` | Native divider |

> Persian/Arabic RTL text is detected automatically (\`is_rtl: true\`).`;

export interface BotDeps {
  cache?: KeyValueStore;
  InputFile?: InputFileCtor;
}

export function createBot(api: TelegramApi, config: BotConfig, deps: BotDeps = {}) {
  function isUserAllowed(userId?: number): boolean {
    if (config.allowedUserIds.size === 0) return true;
    return userId !== undefined && config.allowedUserIds.has(userId);
  }

  function buildPreviewKeyboard(channels: string[]): InlineKeyboardMarkup {
    return {
      inline_keyboard: [
        ...channels.map((ch, idx) => [
          { text: `📢 Post to ${ch}`, callback_data: `pub:${idx}` },
        ]),
        [{ text: "📄 Get .md file", callback_data: "file" }],
      ],
    };
  }

  function extractCommand(text: string): string | null {
    const match = text.trimStart().match(/^\/([a-zA-Z0-9_]+)(?:@\w+)?(?:\s|$)/);
    return match ? match[1].toLowerCase() : null;
  }

  async function sendStyledChunks(
    chatId: number,
    replyToMessageId: number,
    rawMarkdown: string,
    replyMarkup?: InlineKeyboardMarkup,
  ): Promise<number | undefined> {
    const richChunks = splitRichMarkdownChunks(rawMarkdown);
    if (richChunks.length === 0) {
      await api.sendMessage({
        chat_id: chatId,
        text: "Nothing to format.",
        reply_parameters: { message_id: replyToMessageId },
      });
      return;
    }

    let lastMessageId: number | undefined;
    for (const chunk of richChunks) {
      try {
        const sent = await api.sendRichMessage({
          chat_id: chatId,
          rich_message: { markdown: chunk, is_rtl: isRtlText(chunk) },
          reply_parameters: { message_id: replyToMessageId },
          reply_markup: replyMarkup,
        });
        lastMessageId = sent?.message_id;
      } catch (err) {
        console.warn("sendRichMessage failed, falling back to HTML:", err);
        for (const htmlChunk of splitMarkdownToHtmlChunks(chunk)) {
          const sent = await api.sendMessage({
            chat_id: chatId,
            text: htmlChunk,
            parse_mode: "HTML",
            reply_parameters: { message_id: replyToMessageId },
            reply_markup: replyMarkup,
            link_preview_options: { is_disabled: true },
          });
          lastMessageId = sent?.message_id;
        }
      }
    }
    // Remember the source so "Get .md file" can hand it back (cache: 7 days,
    // 64 KB value cap — longer documents simply skip the file button store).
    if (deps.cache && lastMessageId && rawMarkdown.length < 60_000) {
      try {
        await deps.cache.set(`src:${chatId}:${lastMessageId}`, rawMarkdown, {
          ttl: 7 * 24 * 3600,
        });
      } catch {
        // best effort only
      }
    }
    return lastMessageId;
  }

  // Send rendered Markdown to any chat (used by the Mini App endpoint).
  async function sendMarkdownTo(chatId: number | string, rawMarkdown: string): Promise<void> {
    const richChunks = splitRichMarkdownChunks(rawMarkdown);
    for (const chunk of richChunks) {
      try {
        await api.sendRichMessage({
          chat_id: chatId,
          rich_message: { markdown: chunk, is_rtl: isRtlText(chunk) },
        });
      } catch {
        for (const htmlChunk of splitMarkdownToHtmlChunks(chunk)) {
          await api.sendMessage({
            chat_id: chatId,
            text: htmlChunk,
            parse_mode: "HTML",
            link_preview_options: { is_disabled: true },
          });
        }
      }
    }
  }

  async function handleMessage(msg: TelegramMessage): Promise<void> {
    const isPrivate = msg.chat.type === "private";
    const text = msg.text ?? "";
    const cmd = text ? extractCommand(text) : null;

    if (cmd === "start" || cmd === "help") {
      if (isPrivate && !isUserAllowed(msg.from?.id)) return;
      await sendStyledChunks(msg.chat.id, msg.message_id, cmd === "start" ? WELCOME_MD : HELP_MD);
      return;
    }

    if (cmd === "editor" || cmd === "app") {
      if (!config.miniAppUrl) {
        await api.sendMessage({
          chat_id: msg.chat.id,
          text: "Mini App URL is not configured yet. Set <code>MINI_APP_URL</code> in <code>src/lib/config.ts</code> and redeploy.",
          parse_mode: "HTML",
          reply_parameters: { message_id: msg.message_id },
        });
        return;
      }
      await api.sendMessage({
        chat_id: msg.chat.id,
        text: "✍️ Open the Markdown editor — write, preview, then send it here or post it to a channel.",
        reply_parameters: { message_id: msg.message_id },
        reply_markup: {
          inline_keyboard: [
            [{ text: "✍️ Open Markdown editor", web_app: { url: config.miniAppUrl } }],
          ],
        },
      });
      return;
    }

    if (cmd === "id") {
      const userId = msg.from?.id ?? "unknown";
      await api.sendMessage({
        chat_id: msg.chat.id,
        text: `<b>User ID:</b> <code>${userId}</code>\n<b>Chat ID:</b> <code>${msg.chat.id}</code> (<i>${msg.chat.type}</i>)`,
        parse_mode: "HTML",
        reply_parameters: { message_id: msg.message_id },
      });
      return;
    }

    if (cmd === "channels") {
      if (!isUserAllowed(msg.from?.id)) return;
      if (config.targetChannels.length === 0) {
        await api.sendMessage({
          chat_id: msg.chat.id,
          text: "No target channels configured yet.\nSet <code>TARGET_CHANNELS</code> in <code>tgcloud/lib/config.js</code> and redeploy.",
          parse_mode: "HTML",
          reply_parameters: { message_id: msg.message_id },
        });
        return;
      }
      const list = config.targetChannels.map((ch) => `• <code>${ch}</code>`).join("\n");
      await api.sendMessage({
        chat_id: msg.chat.id,
        text: `<b>Configured target channels:</b>\n${list}`,
        parse_mode: "HTML",
        reply_parameters: { message_id: msg.message_id },
      });
      return;
    }

    if (cmd === "md") {
      if (isPrivate && !isUserAllowed(msg.from?.id)) return;
      let { body } = stripMdPrefix(text);
      if (!body && msg.reply_to_message) {
        body = msg.reply_to_message.text ?? msg.reply_to_message.caption ?? "";
      }
      if (!body.trim()) {
        await api.sendMessage({
          chat_id: msg.chat.id,
          text: "Usage: <code>/md **your markdown**</code> or reply to any message with <code>/md</code>.",
          parse_mode: "HTML",
          reply_parameters: { message_id: msg.message_id },
        });
        return;
      }
      const keyboard = isPrivate ? buildPreviewKeyboard(config.targetChannels) : undefined;
      await sendStyledChunks(msg.chat.id, msg.message_id, body, keyboard);
      return;
    }

    // Personal DM: plain text or .md/.txt file
    if (!isPrivate) return;
    if (!isUserAllowed(msg.from?.id)) return;

    if (msg.document) {
      const filename = (msg.document.file_name ?? "").toLowerCase();
      if (!filename.endsWith(".md") && !filename.endsWith(".markdown") && !filename.endsWith(".txt")) {
        await api.sendMessage({
          chat_id: msg.chat.id,
          text: "Please send a .md, .markdown, or .txt file.",
          reply_parameters: { message_id: msg.message_id },
        });
        return;
      }
      if (msg.document.file_size && msg.document.file_size > 200_000) {
        await api.sendMessage({
          chat_id: msg.chat.id,
          text: "File is too large (max 200 KB).",
          reply_parameters: { message_id: msg.message_id },
        });
        return;
      }
      // The platform resolves the file_id and fetches the bytes for us,
      // so no bot token or download URL is needed.
      const bytes = await api.getFileContent(msg.document.file_id);
      const content = new TextDecoder().decode(bytes);
      const keyboard = buildPreviewKeyboard(config.targetChannels);
      await sendStyledChunks(msg.chat.id, msg.message_id, content, keyboard);
      return;
    }

    if (text && !cmd) {
      const keyboard = buildPreviewKeyboard(config.targetChannels);
      await sendStyledChunks(msg.chat.id, msg.message_id, text, keyboard);
    }
  }

  async function handleChannelPost(post: TelegramMessage): Promise<void> {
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

    const trimmed = body.trim();
    if (!trimmed || trimmed.length > TELEGRAM_RICH_MAX_LENGTH) return;

    try {
      await api.editMessageText({
        chat_id: post.chat.id,
        message_id: post.message_id,
        rich_message: { markdown: trimmed, is_rtl: isRtlText(trimmed) },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.toLowerCase().includes("message is not modified")) return;
      console.warn("editMessageText rich failed, trying HTML fallback:", message);
      const rendered = markdownToTelegramHtml(trimmed);
      if (!rendered || rendered === rawText || rendered.length > 4096) return;
      try {
        await api.editMessageText({
          chat_id: post.chat.id,
          message_id: post.message_id,
          text: rendered,
          parse_mode: "HTML",
          link_preview_options: { is_disabled: true },
        });
      } catch (fallbackErr) {
        console.error("Failed to edit channel post:", fallbackErr);
      }
    }
  }

  async function handleCallbackQuery(query: TelegramCallbackQuery): Promise<void> {
    if (!query.data || !query.message) return;

    if (!isUserAllowed(query.from.id)) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: "Not authorized.",
        show_alert: true,
      });
      return;
    }

    if (query.data === "file") {
      const key = `src:${query.message.chat.id}:${query.message.message_id}`;
      const source = deps.cache ? await deps.cache.get(key) : null;
      if (typeof source !== "string" || !deps.InputFile) {
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: "Source expired — send the Markdown again.",
          show_alert: true,
        });
        return;
      }
      await api.sendDocument({
        chat_id: query.message.chat.id,
        document: new deps.InputFile(new TextEncoder().encode(source), "post.md", {
          type: "text/markdown",
        }),
        caption: "📄 Your Markdown source",
      });
      await api.answerCallbackQuery({ callback_query_id: query.id, text: "Sent as post.md" });
      return;
    }

    if (!query.data.startsWith("pub:")) return;
    const idx = Number.parseInt(query.data.slice(4), 10);
    const targetChannel = config.targetChannels[idx];
    if (!targetChannel) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: "Channel no longer configured.",
        show_alert: true,
      });
      return;
    }

    try {
      await api.copyMessage({
        chat_id: targetChannel,
        from_chat_id: query.message.chat.id,
        message_id: query.message.message_id,
      });
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: `Posted to ${targetChannel}!`,
      });

      const existing = query.message.reply_markup;
      if (existing) {
        const updatedMarkup = {
          inline_keyboard: existing.inline_keyboard.map((row) =>
            row.map((btn) =>
              btn.callback_data === query.data
                ? { text: `✅ Posted to ${targetChannel}`, callback_data: btn.callback_data }
                : btn,
            ),
          ),
        };
        await api.editMessageReplyMarkup({
          chat_id: query.message.chat.id,
          message_id: query.message.message_id,
          reply_markup: updatedMarkup,
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: `Failed: ${message.slice(0, 160)}`,
        show_alert: true,
      });
    }
  }

  // Small stable hash for the inline result id (crypto.subtle is not
  // guaranteed in the Serverless sandbox, and uniqueness is all we need).
  function hashId(input: string): string {
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < input.length; i++) {
      const ch = input.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
  }

  async function handleInlineQuery(inlineQuery: TelegramInlineQuery): Promise<void> {
    const queryText = inlineQuery.query.trim();
    if (!queryText) return;

    const markdown =
      queryText.length > TELEGRAM_RICH_MAX_LENGTH
        ? `${queryText.slice(0, TELEGRAM_RICH_MAX_LENGTH - 3)}...`
        : queryText;

    await api.answerInlineQuery({
      inline_query_id: inlineQuery.id,
      cache_time: 5,
      is_personal: true,
      results: [
        {
          type: "article",
          id: hashId(queryText),
          title: "✨ Send Rich Markdown",
          description: queryText.replace(/\n/g, " ").slice(0, 120),
          input_message_content: {
            rich_message: {
              markdown,
              is_rtl: isRtlText(markdown),
            },
          },
        },
      ],
    });
  }

  return { handleMessage, handleChannelPost, handleCallbackQuery, handleInlineQuery, sendMarkdownTo };
}
