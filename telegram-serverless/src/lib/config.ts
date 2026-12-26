// Telegram Serverless has no environment variables or secrets store, so
// configuration lives here in code. Edit these values, run `npm run build`,
// then redeploy with `npx tgcloud push`.

export type ChannelAutoFormatMode = "prefix" | "all" | "off";

export interface BotConfig {
  allowedUserIds: Set<number>;
  targetChannels: string[];
  channelAutoFormat: ChannelAutoFormatMode;
  miniAppUrl: string;
}

// Telegram user IDs allowed to use the bot in DMs and publish to channels.
// Empty array = everyone is allowed.
export const ALLOWED_USER_IDS: number[] = [];

// Channels offered as "Post to ..." buttons after a DM preview,
// e.g. ["@yourchannel", "-1001234567890"]. The bot must be an admin there.
export const TARGET_CHANNELS: string[] = [];

// In-channel auto-formatting: "prefix" (only posts starting with #md or /md),
// "all" (any post that looks like Markdown), or "off".
export const CHANNEL_AUTO_FORMAT: ChannelAutoFormatMode = "prefix";

// Public URL of this bot's Mini App, printed by `npx tgcloud push`
// (https://app<app_id>.tgcloud.ai/). Empty = /editor button disabled.
export const MINI_APP_URL = "";

export const config: BotConfig = {
  allowedUserIds: new Set(ALLOWED_USER_IDS),
  targetChannels: TARGET_CHANNELS,
  channelAutoFormat: CHANNEL_AUTO_FORMAT,
  miniAppUrl: MINI_APP_URL,
};
