// @ts-expect-error "sdk" is provided by the Telegram Serverless runtime.
import { EndpointError } from "sdk";
import { config } from "../lib/config.js";

               
                                     
 

export default async function (_input                         , ctx     ) {
  if (
    config.allowedUserIds.size > 0 &&
    !config.allowedUserIds.has(ctx.initData.user.id)
  ) {
    throw new EndpointError("Not authorized.");
  }
  return { targetChannels: config.targetChannels };
}
