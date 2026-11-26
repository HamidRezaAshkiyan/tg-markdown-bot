import { BotConfig, ChannelAutoFormatMode, handleUpdate } from "./handlers";
import { TelegramClient, TelegramUpdate } from "./telegram";

export interface Env {
  BOT_TOKEN: string;
  WEBHOOK_SECRET?: string;
  ALLOWED_USER_IDS?: string;
  TARGET_CHANNELS?: string;
  CHANNEL_AUTO_FORMAT?: string;
}

function parseConfig(env: Env): BotConfig {
  const allowedUserIds = new Set<number>();
  for (const part of (env.ALLOWED_USER_IDS ?? "").split(",")) {
    const trimmed = part.trim();
    if (trimmed) {
      const num = Number.parseInt(trimmed, 10);
      if (!Number.isNaN(num)) allowedUserIds.add(num);
    }
  }

  const targetChannels = (env.TARGET_CHANNELS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const rawMode = (env.CHANNEL_AUTO_FORMAT ?? "prefix").trim().toLowerCase();
  const channelAutoFormat: ChannelAutoFormatMode =
    rawMode === "all" || rawMode === "off" ? rawMode : "prefix";

  return {
    botToken: env.BOT_TOKEN,
    webhookSecret: env.WEBHOOK_SECRET,
    allowedUserIds,
    targetChannels,
    channelAutoFormat,
  };
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // Health check endpoint
    if (request.method === "GET" && url.pathname === "/") {
      return new Response("tg-markdown-bot worker is running.", { status: 200 });
    }

    if (request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    if (!env.BOT_TOKEN) {
      return new Response("BOT_TOKEN secret is not configured", { status: 500 });
    }

    // Verify Telegram webhook secret token when configured
    if (env.WEBHOOK_SECRET) {
      const incomingSecret = request.headers.get("X-Telegram-Bot-Api-Secret-Token");
      if (incomingSecret !== env.WEBHOOK_SECRET) {
        return new Response("Unauthorized", { status: 401 });
      }
    }

    let update: TelegramUpdate;
    try {
      update = (await request.json()) as TelegramUpdate;
    } catch {
      return new Response("Invalid JSON", { status: 400 });
    }

    const config = parseConfig(env);
    const tg = new TelegramClient(config.botToken);

    // Process update in waitUntil so Telegram gets an immediate 200 OK
    ctx.waitUntil(
      handleUpdate(tg, config, update).catch((err) => {
        console.error("Unhandled update error:", err);
      }),
    );

    return new Response("OK", { status: 200 });
  },
};
