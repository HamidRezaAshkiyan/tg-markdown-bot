// Minimal Bot API shapes used by this bot, plus the SDK `api` surface.
// At runtime the handlers inject the platform SDK's `api` object, which is
// already authenticated as the bot — no token anywhere.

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

export interface InputRichMessage {
  markdown?: string;
  html?: string;
  is_rtl?: boolean;
  skip_entity_detection?: boolean;
}

export interface KeyValueStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, options?: { ttl?: number }): Promise<void>;
}

export type InputFileCtor = new (
  bytes: Uint8Array,
  filename: string,
  options?: { type?: string },
) => unknown;

export interface TelegramApi {
  sendMessage(params: Record<string, unknown>): Promise<TelegramMessage>;
  sendRichMessage(params: Record<string, unknown>): Promise<TelegramMessage>;
  editMessageText(params: Record<string, unknown>): Promise<unknown>;
  editMessageReplyMarkup(params: Record<string, unknown>): Promise<unknown>;
  copyMessage(params: Record<string, unknown>): Promise<unknown>;
  answerCallbackQuery(params: Record<string, unknown>): Promise<unknown>;
  answerInlineQuery(params: Record<string, unknown>): Promise<unknown>;
  getFileContent(fileId: string): Promise<Uint8Array>;
  sendDocument(params: Record<string, unknown>): Promise<unknown>;
  setChatMenuButton(params: Record<string, unknown>): Promise<unknown>;
}
