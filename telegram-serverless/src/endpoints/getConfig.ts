// @ts-expect-error "sdk" is provided by the Telegram Serverless runtime.
import { EndpointError } from "sdk";
import { config } from "../lib/config.ts";

interface Ctx {
  initData: { user: { id: number } };
}

export default async function (_input: Record<string, unknown>, ctx: Ctx) {
  if (
    config.allowedUserIds.size > 0 &&
    !config.allowedUserIds.has(ctx.initData.user.id)
  ) {
    throw new EndpointError("Not authorized.");
  }
  return { targetChannels: config.targetChannels };
}
