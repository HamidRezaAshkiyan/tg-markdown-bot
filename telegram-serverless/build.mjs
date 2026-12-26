// Telegram Serverless deploys only .js modules, so the TypeScript source in
// src/ is compiled to tgcloud/ by stripping types (Node >= 22.13).
// Run `npm run build` after editing src/, then `npx tgcloud push`.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join } from "node:path";

const files = [
  "schema.ts",
  "lib/bot.ts",
  "lib/config.ts",
  "lib/converter.ts",
  "lib/telegram.ts",
  "handlers/message.ts",
  "handlers/channel_post.ts",
  "handlers/callback_query.ts",
  "handlers/inline_query.ts",
];

for (const file of files) {
  const source = readFileSync(join("src", file), "utf8");
  const js = stripTypeScriptTypes(source).replace(/(\bfrom\s+")(\.[^"]+)\.ts(")/g, "$1$2.js$3");
  const out = join("tgcloud", file.replace(/\.ts$/, ".js"));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, js);
  console.log(`src/${file} -> ${out}`);
}
