// @ts-expect-error "sdk" is provided by the Telegram Serverless runtime.
import { api, EndpointError } from "sdk";
import { createBot } from "../lib/bot.ts";
import { config } from "../lib/config.ts";

interface Input {
  markdown?: string;
  // "me" sends to the user's DM with the bot; a number indexes targetChannels.
  target?: string | number;
}

interface Ctx {
  initData: { user: { id: number } };
}

const bot = createBot(api, config);

export default async function (input: Input, ctx: Ctx) {
  const userId = ctx.initData.user.id;
  if (config.allowedUserIds.size > 0 && !config.allowedUserIds.has(userId)) {
    throw new EndpointError("Not authorized.");
  }
  const markdown = (input.markdown ?? "").trim();
  if (!markdown) throw new EndpointError("Write some Markdown first.");
  if (markdown.length > 200_000) throw new EndpointError("Markdown is too large.");

  let chatId: number | string = userId;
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
