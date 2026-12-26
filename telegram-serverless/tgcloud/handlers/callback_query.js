// @ts-expect-error "sdk" is provided by the Telegram Serverless runtime.
import { api, cache, InputFile } from "sdk";
import { createBot } from "../lib/bot.js";
import { config } from "../lib/config.js";
                                                                

const bot = createBot(api, config, { cache, InputFile });

export default async function (payload                       )                {
  await bot.handleCallbackQuery(payload);
}
