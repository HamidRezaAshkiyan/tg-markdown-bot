export interface TelegramUser {
  id: number;
  username?: string;
}

export interface TelegramChat {
  id: number;
  type: "private" | "group" | "supergroup" | "channel";
}

export interface TelegramDocument {
  file_id: string;
  file_name?: string;
  file_size?: number;
}

export interface InlineKeyboardButton {
  text: string;
  callback_data?: string;
}

export interface InlineKeyboardMarkup {
  inline_keyboard: InlineKeyboardButton[][];
}

export interface TelegramMessage {
  message_id: number;
  from?: TelegramUser;
  chat: TelegramChat;
  text?: string;
  caption?: string;
  document?: TelegramDocument;
  reply_to_message?: TelegramMessage;
  reply_markup?: InlineKeyboardMarkup;
}

export interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  message?: TelegramMessage;
  data?: string;
}

export interface TelegramInlineQuery {
  id: string;
  from: TelegramUser;
  query: string;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  channel_post?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
  inline_query?: TelegramInlineQuery;
}

export interface InputRichMessage {
  markdown?: string;
  html?: string;
  is_rtl?: boolean;
  skip_entity_detection?: boolean;
}

interface TelegramApiResponse<T = unknown> {
  ok: boolean;
  result?: T;
  description?: string;
}

export class TelegramClient {
  private readonly apiBase: string;
  private readonly fileBase: string;

  constructor(token: string) {
    this.apiBase = `https://api.telegram.org/bot${token}`;
    this.fileBase = `https://api.telegram.org/file/bot${token}`;
  }

  async call<T = unknown>(method: string, payload: Record<string, unknown>): Promise<T> {
    const res = await fetch(`${this.apiBase}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as TelegramApiResponse<T>;
    if (!data.ok) {
      throw new Error(`Telegram API ${method} failed: ${data.description ?? res.statusText}`);
    }
    return data.result as T;
  }

  async sendMessage(
    chatId: number | string,
    text: string,
    options: {
      parseMode?: "HTML" | "MarkdownV2";
      replyToMessageId?: number;
      replyMarkup?: InlineKeyboardMarkup;
      disableLinkPreview?: boolean;
    } = {},
  ): Promise<TelegramMessage> {
    return this.call<TelegramMessage>("sendMessage", {
      chat_id: chatId,
      text,
      parse_mode: options.parseMode,
      reply_parameters: options.replyToMessageId
        ? { message_id: options.replyToMessageId }
        : undefined,
      reply_markup: options.replyMarkup,
      link_preview_options: options.disableLinkPreview ? { is_disabled: true } : undefined,
    });
  }

  async sendRichMessage(
    chatId: number | string,
    richMessage: InputRichMessage,
    options: {
      replyToMessageId?: number;
      replyMarkup?: InlineKeyboardMarkup;
    } = {},
  ): Promise<TelegramMessage> {
    return this.call<TelegramMessage>("sendRichMessage", {
      chat_id: chatId,
      rich_message: richMessage,
      reply_parameters: options.replyToMessageId
        ? { message_id: options.replyToMessageId }
        : undefined,
      reply_markup: options.replyMarkup,
    });
  }

  async editMessageText(
    chatId: number | string,
    messageId: number,
    text: string,
    options: { parseMode?: "HTML"; disableLinkPreview?: boolean } = {},
  ): Promise<void> {
    await this.call("editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      text,
      parse_mode: options.parseMode,
      link_preview_options: options.disableLinkPreview ? { is_disabled: true } : undefined,
    });
  }

  async editMessageRichContent(
    chatId: number | string,
    messageId: number,
    richMessage: InputRichMessage,
  ): Promise<void> {
    await this.call("editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      rich_message: richMessage,
    });
  }

  async editMessageReplyMarkup(
    chatId: number | string,
    messageId: number,
    replyMarkup: InlineKeyboardMarkup,
  ): Promise<void> {
    await this.call("editMessageReplyMarkup", {
      chat_id: chatId,
      message_id: messageId,
      reply_markup: replyMarkup,
    });
  }

  async copyMessage(
    targetChatId: number | string,
    fromChatId: number | string,
    messageId: number,
  ): Promise<void> {
    await this.call("copyMessage", {
      chat_id: targetChatId,
      from_chat_id: fromChatId,
      message_id: messageId,
    });
  }

  async answerCallbackQuery(
    callbackQueryId: string,
    text?: string,
    showAlert = false,
  ): Promise<void> {
    await this.call("answerCallbackQuery", {
      callback_query_id: callbackQueryId,
      text,
      show_alert: showAlert,
    });
  }

  async answerInlineQuery(
    inlineQueryId: string,
    results: unknown[],
  ): Promise<void> {
    await this.call("answerInlineQuery", {
      inline_query_id: inlineQueryId,
      results,
      cache_time: 5,
      is_personal: true,
    });
  }

  async downloadFileText(fileId: string): Promise<string> {
    const file = await this.call<{ file_path?: string }>("getFile", { file_id: fileId });
    if (!file.file_path) {
      throw new Error("Telegram getFile returned no file_path");
    }
    const res = await fetch(`${this.fileBase}/${file.file_path}`);
    if (!res.ok) {
      throw new Error(`Failed to download file: ${res.status}`);
    }
    return res.text();
  }
}
