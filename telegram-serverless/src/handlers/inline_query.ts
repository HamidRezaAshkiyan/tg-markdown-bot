// @ts-expect-error "sdk" is provided by the Telegram Serverless runtime.
import { api } from "sdk";
import { createBot } from "../lib/bot.ts";
import { config } from "../lib/config.ts";
import type { TelegramInlineQuery } from "../lib/telegram.ts";

const bot = createBot(api, config);

export default async function (payload: TelegramInlineQuery): Promise<void> {
  await bot.handleInlineQuery(payload);
}
