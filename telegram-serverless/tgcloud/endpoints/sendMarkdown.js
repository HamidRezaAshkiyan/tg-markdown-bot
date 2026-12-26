// @ts-expect-error "sdk" is provided by the Telegram Serverless runtime.
import { api, EndpointError } from "sdk";
import { createBot } from "../lib/bot.js";
import { config } from "../lib/config.js";

                 
                    
                                                                               
                           
 

               
                                     
 

const bot = createBot(api, config);

export default async function (input       , ctx     ) {
  const userId = ctx.initData.user.id;
  if (config.allowedUserIds.size > 0 && !config.allowedUserIds.has(userId)) {
    throw new EndpointError("Not authorized.");
  }
  const markdown = (input.markdown ?? "").trim();
  if (!markdown) throw new EndpointError("Write some Markdown first.");
  if (markdown.length > 200_000) throw new EndpointError("Markdown is too large.");

  let chatId                  = userId;
  let where = "your DM";
  if (typeof input.target === "number") {
    const channel = config.targetChannels[input.target];
    if (!channel) throw new EndpointError("Channel no longer configured.");
    chatId = channel;
    where = channel;
  }
  await bot.sendMarkdownTo(chatId, markdown);
  return { ok: true, where };
}
