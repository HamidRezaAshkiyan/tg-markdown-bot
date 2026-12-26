// @ts-expect-error "sdk" is provided by the Telegram Serverless runtime.
import { api } from "sdk";
import { createBot } from "../lib/bot.js";
import { config } from "../lib/config.js";
                                                                

const bot = createBot(api, config);

export default async function (payload                       )                {
  await bot.handleCallbackQuery(payload);
}
