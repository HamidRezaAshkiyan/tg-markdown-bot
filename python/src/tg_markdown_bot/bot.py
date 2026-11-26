from __future__ import annotations

import hashlib
import logging

from telegram import (
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    InlineQueryResultArticle,
    InputTextMessageContent,
    LinkPreviewOptions,
    Update,
)
from telegram.constants import ChatType, ParseMode
from telegram.error import BadRequest, TelegramError
from telegram.ext import (
    Application,
    CallbackQueryHandler,
    CommandHandler,
    ContextTypes,
    InlineQueryHandler,
    MessageHandler,
    filters,
)

from .config import Config
from .converter import (
    TELEGRAM_RICH_MAX_LENGTH,
    is_rtl_text,
    looks_like_markdown,
    markdown_to_telegram_html,
    split_markdown_to_html_chunks,
    split_rich_markdown_chunks,
    strip_md_prefix,
)

logger = logging.getLogger(__name__)

WELCOME_MD = """# ✨ Markdown Formatter Bot

Send me any **standard Markdown** (GitHub or Obsidian style) and I'll reply with a cleanly styled Telegram message.

### How to use
- **Personal DM:** Paste Markdown or upload a `.md` file
- **Groups:** Use `/md <your markdown>` or reply to any message with `/md`
- **Channels:** Add me as an admin (with *Edit messages* permission) and start a post with `#md`, or publish directly from DM using `TARGET_CHANNELS`
- **Anywhere (Inline):** Type `@YourBotName **hello**` in any chat

Send `/help` for the full formatting cheat sheet, or `/id` to see your user/chat ID.
"""

HELP_MD = """# 📖 Supported Markdown Cheat Sheet

- `# Heading 1` → **++Heading 1++**
- `## Heading 2` → **Heading 2**
- `### Heading 3` → ***Heading 3***
- `**bold**` / `*italic*` / `***bold italic***`
- `~~strikethrough~~` / `++underline++` / `||spoiler||`
- `` `inline code` `` and fenced ` ```lang ` code blocks
- `[Link](https://telegram.org)`
- `- bullet` and `1. numbered` lists
- `- [x] done` and `- [ ] todo` checklists
- `> Blockquotes` and `>! Expandable quotes`
- Obsidian callouts: `> [!tip] Title` or `> [!warning]- Collapsible`
- GFM Tables (`| Col A | Col B |`) rendered in monospace
- `---` horizontal divider
"""


def _build_channel_keyboard(channels: tuple[str, ...]) -> InlineKeyboardMarkup | None:
    if not channels:
        return None
    buttons = [
        [InlineKeyboardButton(f"📢 Post to {ch}", callback_data=f"pub:{idx}")]
        for idx, ch in enumerate(channels)
    ]
    return InlineKeyboardMarkup(buttons)


async def _send_rich_message_api(
    bot,
    chat_id: int | str,
    markdown: str,
    reply_to_message_id: int | None = None,
    reply_markup: InlineKeyboardMarkup | None = None,
) -> None:
    payload: dict[str, object] = {
        "chat_id": chat_id,
        "rich_message": {
            "markdown": markdown,
            "is_rtl": is_rtl_text(markdown),
        },
    }
    if reply_to_message_id is not None:
        payload["reply_parameters"] = {"message_id": reply_to_message_id}
    if reply_markup is not None:
        payload["reply_markup"] = reply_markup.to_dict()
    await bot.do_api_request("sendRichMessage", api_kwargs=payload)


async def _send_styled_chunks(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
    raw_markdown: str,
    reply_markup: InlineKeyboardMarkup | None = None,
) -> None:
    message = update.effective_message
    if not message:
        return

    rich_chunks = split_rich_markdown_chunks(raw_markdown)
    if not rich_chunks:
        await message.reply_text("Nothing to format.")
        return

    for chunk in rich_chunks:
        try:
            await _send_rich_message_api(
                context.bot,
                chat_id=message.chat_id,
                markdown=chunk,
                reply_to_message_id=message.message_id,
                reply_markup=reply_markup,
            )
        except TelegramError as exc:
            logger.warning("sendRichMessage failed, falling back to HTML: %s", exc)
            for html_chunk in split_markdown_to_html_chunks(chunk):
                await message.reply_text(
                    html_chunk,
                    parse_mode=ParseMode.HTML,
                    reply_markup=reply_markup,
                    link_preview_options=LinkPreviewOptions(is_disabled=True),
                )


def create_application(config: Config) -> Application:
    app = Application.builder().token(config.bot_token).build()

    async def cmd_start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        if update.effective_chat and update.effective_chat.type == ChatType.PRIVATE:
            if not config.is_user_allowed(update.effective_user.id if update.effective_user else None):
                return
        await _send_styled_chunks(update, context, WELCOME_MD)

    async def cmd_help(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        if update.effective_chat and update.effective_chat.type == ChatType.PRIVATE:
            if not config.is_user_allowed(update.effective_user.id if update.effective_user else None):
                return
        await _send_styled_chunks(update, context, HELP_MD)

    async def cmd_id(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        if not update.effective_message or not update.effective_chat:
            return
        user_id = update.effective_user.id if update.effective_user else "unknown"
        chat_id = update.effective_chat.id
        chat_type = update.effective_chat.type
        await update.effective_message.reply_text(
            f"<b>User ID:</b> <code>{user_id}</code>\n"
            f"<b>Chat ID:</b> <code>{chat_id}</code> (<i>{chat_type}</i>)",
            parse_mode=ParseMode.HTML,
        )

    async def cmd_channels(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        if not update.effective_message:
            return
        if not config.is_user_allowed(update.effective_user.id if update.effective_user else None):
            return
        if not config.target_channels:
            await update.effective_message.reply_text(
                "No target channels configured yet.\n"
                "Set <code>TARGET_CHANNELS=@yourchannel,-1001234567890</code> in your <code>.env</code> file.",
                parse_mode=ParseMode.HTML,
            )
            return
        lines = "\n".join(f"• <code>{ch}</code>" for ch in config.target_channels)
        await update.effective_message.reply_text(
            f"<b>Configured target channels:</b>\n{lines}",
            parse_mode=ParseMode.HTML,
        )

    async def cmd_md(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        """Handle /md <markdown> or replying to a message with /md in DMs and groups."""
        message = update.effective_message
        chat = update.effective_chat
        if not message or not chat:
            return

        if chat.type == ChatType.PRIVATE:
            if not config.is_user_allowed(update.effective_user.id if update.effective_user else None):
                return

        raw_text = message.text or ""
        _, body = strip_md_prefix(raw_text)

        if not body and message.reply_to_message:
            body = message.reply_to_message.text or message.reply_to_message.caption or ""

        if not body.strip():
            await message.reply_text(
                "Usage: <code>/md **your markdown**</code> or reply to any message with <code>/md</code>.",
                parse_mode=ParseMode.HTML,
            )
            return

        keyboard = _build_channel_keyboard(config.target_channels) if chat.type == ChatType.PRIVATE else None
        await _send_styled_chunks(update, context, body, reply_markup=keyboard)

    async def handle_private_text(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        message = update.effective_message
        if not message or not message.text:
            return
        if not config.is_user_allowed(update.effective_user.id if update.effective_user else None):
            return

        keyboard = _build_channel_keyboard(config.target_channels)
        await _send_styled_chunks(update, context, message.text, reply_markup=keyboard)

    async def handle_private_document(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        """Render uploaded .md or .txt files in personal DM."""
        message = update.effective_message
        if not message or not message.document:
            return
        if not config.is_user_allowed(update.effective_user.id if update.effective_user else None):
            return

        doc = message.document
        filename = (doc.file_name or "").lower()
        if not (filename.endswith(".md") or filename.endswith(".markdown") or filename.endswith(".txt")):
            await message.reply_text("Please send a `.md`, `.markdown`, or `.txt` file.", parse_mode=ParseMode.MARKDOWN)
            return

        if doc.file_size and doc.file_size > 200_000:
            await message.reply_text("File is too large (max 200 KB).")
            return

        tg_file = await doc.get_file()
        data = await tg_file.download_as_bytearray()
        text = data.decode("utf-8", errors="replace")

        keyboard = _build_channel_keyboard(config.target_channels)
        await _send_styled_chunks(update, context, text, reply_markup=keyboard)

    async def handle_channel_post(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        """Auto-format channel posts in-place when the bot is a channel admin."""
        if config.channel_auto_format == "off":
            return

        post = update.channel_post
        if not post or not post.text:
            return

        raw_text = post.text
        if config.channel_auto_format == "prefix":
            matched, body = strip_md_prefix(raw_text)
            if not matched or not body.strip():
                return
        else:
            if not looks_like_markdown(raw_text):
                return
            _, body = strip_md_prefix(raw_text)

        trimmed = body.strip()
        if not trimmed or len(trimmed) > TELEGRAM_RICH_MAX_LENGTH:
            return

        try:
            await context.bot.do_api_request(
                "editMessageText",
                api_kwargs={
                    "chat_id": post.chat_id,
                    "message_id": post.message_id,
                    "rich_message": {
                        "markdown": trimmed,
                        "is_rtl": is_rtl_text(trimmed),
                    },
                },
            )
        except BadRequest as exc:
            if "message is not modified" in str(exc).lower():
                return
            logger.warning("Rich editMessageText failed, trying HTML fallback: %s", exc)
            rendered = markdown_to_telegram_html(trimmed)
            if not rendered or rendered == raw_text or len(rendered) > 4096:
                return
            try:
                await context.bot.edit_message_text(
                    chat_id=post.chat_id,
                    message_id=post.message_id,
                    text=rendered,
                    parse_mode=ParseMode.HTML,
                    link_preview_options=LinkPreviewOptions(is_disabled=True),
                )
            except TelegramError as fallback_exc:
                logger.error("Telegram error editing channel post %s: %s", post.message_id, fallback_exc)
        except TelegramError as exc:
            logger.error("Telegram error editing channel post %s: %s", post.message_id, exc)

    async def handle_publish_callback(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        """Publish a DM preview message to a configured channel via copyMessage."""
        query = update.callback_query
        if not query or not query.data or not query.message:
            return

        if not config.is_user_allowed(query.from_user.id if query.from_user else None):
            await query.answer("Not authorized.", show_alert=True)
            return

        if not query.data.startswith("pub:"):
            return

        try:
            idx = int(query.data.split(":", 1)[1])
            target_channel = config.target_channels[idx]
        except (ValueError, IndexError):
            await query.answer("Channel no longer configured.", show_alert=True)
            return

        try:
            await context.bot.copy_message(
                chat_id=target_channel,
                from_chat_id=query.message.chat_id,
                message_id=query.message.message_id,
            )
            await query.answer(f"Posted to {target_channel}!")

            # Mark that button as posted while keeping other channel buttons clickable
            existing_markup = query.message.reply_markup
            if existing_markup:
                new_rows = []
                for row in existing_markup.inline_keyboard:
                    new_row = []
                    for btn in row:
                        if btn.callback_data == query.data:
                            new_row.append(
                                InlineKeyboardButton(f"✅ Posted to {target_channel}", callback_data=btn.callback_data)
                            )
                        else:
                            new_row.append(btn)
                    new_rows.append(new_row)
                await query.edit_message_reply_markup(reply_markup=InlineKeyboardMarkup(new_rows))
        except TelegramError as exc:
            logger.error("Failed to publish to %s: %s", target_channel, exc)
            await query.answer(f"Failed: {exc.message[:160]}", show_alert=True)

    async def handle_inline_query(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        """Allow formatting in any chat via `@YourBotName **markdown**`."""
        inline_query = update.inline_query
        if not inline_query:
            return

        query_text = inline_query.query.strip()
        if not query_text:
            return

        rendered = markdown_to_telegram_html(query_text)
        if not rendered:
            return

        if len(rendered) > 4096:
            rendered = rendered[:4093] + "..."

        result_id = hashlib.sha256(query_text.encode("utf-8")).hexdigest()[:32]
        preview = query_text.replace("\n", " ")[:120]

        results = [
            InlineQueryResultArticle(
                id=result_id,
                title="✨ Send styled Markdown",
                description=preview,
                input_message_content=InputTextMessageContent(
                    message_text=rendered,
                    parse_mode=ParseMode.HTML,
                    link_preview_options=LinkPreviewOptions(is_disabled=True),
                ),
            )
        ]
        await inline_query.answer(results, cache_time=5, is_personal=True)

    app.add_handler(CommandHandler("start", cmd_start))
    app.add_handler(CommandHandler("help", cmd_help))
    app.add_handler(CommandHandler("id", cmd_id))
    app.add_handler(CommandHandler("channels", cmd_channels))
    app.add_handler(CommandHandler("md", cmd_md))

    # Personal DM handlers
    app.add_handler(
        MessageHandler(
            filters.ChatType.PRIVATE & filters.TEXT & ~filters.COMMAND,
            handle_private_text,
        )
    )
    app.add_handler(
        MessageHandler(
            filters.ChatType.PRIVATE & filters.Document.ALL,
            handle_private_document,
        )
    )

    # Channel auto-format handler
    app.add_handler(
        MessageHandler(
            filters.UpdateType.CHANNEL_POST & filters.TEXT,
            handle_channel_post,
        )
    )

    # DM -> Channel publish button
    app.add_handler(CallbackQueryHandler(handle_publish_callback, pattern=r"^pub:\d+$"))

    # Inline mode (@botname <markdown>)
    app.add_handler(InlineQueryHandler(handle_inline_query))

    return app
