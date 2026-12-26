import assert from "node:assert/strict";
import test from "node:test";
import { createBot } from "../src/lib/bot.ts";

function mockApi(overrides = {}) {
  const calls = [];
  const api = new Proxy(
    {},
    {
      get(_, method) {
        return async (params) => {
          calls.push({ method, params });
          if (overrides[method]) return overrides[method](params);
          return {};
        };
      },
    },
  );
  return { api, calls };
}

const baseConfig = {
  allowedUserIds: new Set(),
  targetChannels: ["@mychannel"],
  channelAutoFormat: "prefix",
  miniAppUrl: "https://app123.tgcloud.ai/",
};

test("DM markdown is sent as a rich message with publish button", async () => {
  const { api, calls } = mockApi();
  const bot = createBot(api, baseConfig);
  await bot.handleMessage({
    message_id: 1,
    from: { id: 42 },
    chat: { id: 42, type: "private" },
    text: "# Hello **world**",
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "sendRichMessage");
  assert.equal(calls[0].params.rich_message.markdown, "# Hello **world**");
  assert.equal(calls[0].params.rich_message.is_rtl, false);
  assert.equal(
    calls[0].params.reply_markup.inline_keyboard[0][0].callback_data,
    "pub:0",
  );
});

test("Persian DM text is flagged RTL", async () => {
  const { api, calls } = mockApi();
  const bot = createBot(api, baseConfig);
  await bot.handleMessage({
    message_id: 1,
    from: { id: 42 },
    chat: { id: 42, type: "private" },
    text: "# سلام دنیا",
  });
  assert.equal(calls[0].params.rich_message.is_rtl, true);
});

test("rich failure falls back to HTML", async () => {
  const { api, calls } = mockApi({
    sendRichMessage: () => {
      throw new Error("boom");
    },
  });
  const bot = createBot(api, baseConfig);
  await bot.handleMessage({
    message_id: 1,
    from: { id: 42 },
    chat: { id: 42, type: "private" },
    text: "**bold**",
  });
  assert.equal(calls[1].method, "sendMessage");
  assert.equal(calls[1].params.parse_mode, "HTML");
  assert.equal(calls[1].params.text, "<b>bold</b>");
});

test("group /md formats, plain group text is ignored", async () => {
  const { api, calls } = mockApi();
  const bot = createBot(api, baseConfig);
  await bot.handleMessage({
    message_id: 1,
    from: { id: 42 },
    chat: { id: -100, type: "supergroup" },
    text: "just chatting **bold**",
  });
  assert.equal(calls.length, 0);
  await bot.handleMessage({
    message_id: 2,
    from: { id: 42 },
    chat: { id: -100, type: "supergroup" },
    text: "/md **bold**",
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].params.rich_message.markdown, "**bold**");
  assert.equal(calls[0].params.reply_markup, undefined);
});

test(".md document is downloaded via getFileContent and rendered", async () => {
  const { api, calls } = mockApi({
    getFileContent: () => new TextEncoder().encode("# From file"),
  });
  const bot = createBot(api, baseConfig);
  await bot.handleMessage({
    message_id: 1,
    from: { id: 42 },
    chat: { id: 42, type: "private" },
    document: { file_id: "abc", file_name: "note.md", file_size: 11 },
  });
  assert.equal(calls[0].method, "getFileContent");
  assert.equal(calls[1].method, "sendRichMessage");
  assert.equal(calls[1].params.rich_message.markdown, "# From file");
});

test("channel post with #md prefix is edited in place, without prefix ignored", async () => {
  const { api, calls } = mockApi();
  const bot = createBot(api, baseConfig);
  await bot.handleChannelPost({
    message_id: 5,
    chat: { id: -1001, type: "channel" },
    text: "plain post",
  });
  assert.equal(calls.length, 0);
  await bot.handleChannelPost({
    message_id: 6,
    chat: { id: -1001, type: "channel" },
    text: "#md # Title",
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "editMessageText");
  assert.equal(calls[0].params.rich_message.markdown, "# Title");
});

test("publish callback copies the message to the channel", async () => {
  const { api, calls } = mockApi();
  const bot = createBot(api, baseConfig);
  await bot.handleCallbackQuery({
    id: "q1",
    from: { id: 42 },
    data: "pub:0",
    message: {
      message_id: 9,
      chat: { id: 42, type: "private" },
      reply_markup: {
        inline_keyboard: [[{ text: "📢 Post to @mychannel", callback_data: "pub:0" }]],
      },
    },
  });
  assert.equal(calls[0].method, "copyMessage");
  assert.equal(calls[0].params.chat_id, "@mychannel");
  assert.equal(calls[1].method, "answerCallbackQuery");
  assert.equal(calls[2].method, "editMessageReplyMarkup");
});

test("inline query returns a rich article result", async () => {
  const { api, calls } = mockApi();
  const bot = createBot(api, baseConfig);
  await bot.handleInlineQuery({ id: "i1", from: { id: 42 }, query: "**hi**" });
  assert.equal(calls[0].method, "answerInlineQuery");
  const result = calls[0].params.results[0];
  assert.equal(result.type, "article");
  assert.equal(result.input_message_content.rich_message.markdown, "**hi**");
});

test("allowlist blocks strangers in DM", async () => {
  const { api, calls } = mockApi();
  const bot = createBot(api, { ...baseConfig, allowedUserIds: new Set([7]) });
  await bot.handleMessage({
    message_id: 1,
    from: { id: 42 },
    chat: { id: 42, type: "private" },
    text: "**hi**",
  });
  assert.equal(calls.length, 0);
});

test("DM preview keyboard includes Get .md file, callback sends the source", async () => {
  const store = new Map();
  const cache = {
    get: async (k) => store.get(k) ?? null,
    set: async (k, v) => void store.set(k, v),
  };
  class FakeInputFile {
    constructor(bytes, filename, options) {
      this.bytes = bytes; this.filename = filename; this.options = options;
    }
  }
  const { api, calls } = mockApi({ sendRichMessage: () => ({ message_id: 77 }) });
  const bot = createBot(api, baseConfig, { cache, InputFile: FakeInputFile });
  await bot.handleMessage({
    message_id: 1, from: { id: 42 }, chat: { id: 42, type: "private" }, text: "# Hi",
  });
  const rows = calls[0].params.reply_markup.inline_keyboard;
  assert.equal(rows[rows.length - 1][0].callback_data, "file");
  await bot.handleCallbackQuery({
    id: "q2", from: { id: 42 }, data: "file",
    message: { message_id: 77, chat: { id: 42, type: "private" } },
  });
  const doc = calls.find((c) => c.method === "sendDocument");
  assert.equal(doc.params.document.filename, "post.md");
  assert.equal(new TextDecoder().decode(doc.params.document.bytes), "# Hi");
});

test("/editor replies with a Mini App button", async () => {
  const { api, calls } = mockApi();
  const bot = createBot(api, baseConfig);
  await bot.handleMessage({
    message_id: 1, from: { id: 42 }, chat: { id: 42, type: "private" }, text: "/editor",
  });
  assert.equal(
    calls[0].params.reply_markup.inline_keyboard[0][0].web_app.url,
    "https://app123.tgcloud.ai/",
  );
});
