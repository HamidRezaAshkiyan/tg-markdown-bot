// Markdown editor Mini App. Compiled to dist/app.js by build.mjs, which
// inlines the converter so the preview matches the bot's HTML fallback.

declare const Telegram: {
  WebApp: {
    ready(): void;
    expand(): void;
    HapticFeedback?: { notificationOccurred(type: string): void };
    Serverless: {
      call(
        name: string,
        input: Record<string, unknown>,
        callback: (err: { message: string } | null, result?: unknown) => void,
      ): void;
    };
  };
};

// Provided by build.mjs (inlined from src/lib/converter.ts).
declare function markdownToTelegramHtml(md: string): string;
declare function isRtlText(text: string): boolean;

const tg = Telegram.WebApp;
tg.ready();
tg.expand();

const editor = document.getElementById("editor") as HTMLTextAreaElement;
const preview = document.getElementById("preview") as HTMLDivElement;
const status = document.getElementById("status") as HTMLDivElement;
const count = document.getElementById("count") as HTMLSpanElement;
const channelRow = document.getElementById("channels") as HTMLDivElement;

const SAMPLE = `# ✨ Hello from the editor

Write **GitHub Flavored Markdown** here, watch the preview, then send it as a native Telegram Rich Message.

- [x] Headings, tables, checklists
- [ ] Math: $E = mc^2$
- [ ] Collapsible <details> blocks

| Syntax | Works |
| :--- | :--- |
| Tables | ✅ |
| RTL فارسی | ✅ |`;

editor.value = localStorage.getItem("md-draft") || SAMPLE;

function render(): void {
  const md = editor.value;
  localStorage.setItem("md-draft", md);
  count.textContent = `${md.length.toLocaleString()} / 32,768`;
  preview.innerHTML = markdownToTelegramHtml(md) || "<i>Preview appears here…</i>";
  preview.dir = isRtlText(md) ? "rtl" : "ltr";
}

editor.addEventListener("input", render);

function wrapSelection(before: string, after: string = before): void {
  const { selectionStart: start, selectionEnd: end, value } = editor;
  const selected = value.slice(start, end) || "text";
  editor.value = value.slice(0, start) + before + selected + after + value.slice(end);
  editor.focus();
  editor.setSelectionRange(start + before.length, start + before.length + selected.length);
  render();
}

function prefixLines(prefix: string): void {
  const { selectionStart: start, value } = editor;
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  editor.value = value.slice(0, lineStart) + prefix + value.slice(lineStart);
  editor.focus();
  render();
}

const tools: Record<string, () => void> = {
  h: () => prefixLines("## "),
  bold: () => wrapSelection("**"),
  italic: () => wrapSelection("*"),
  strike: () => wrapSelection("~~"),
  code: () => wrapSelection("`"),
  link: () => wrapSelection("[", "](https://)"),
  list: () => prefixLines("- "),
  task: () => prefixLines("- [ ] "),
  quote: () => prefixLines("> "),
  spoiler: () => wrapSelection("||"),
};

document.querySelectorAll<HTMLButtonElement>("[data-tool]").forEach((btn) => {
  btn.addEventListener("click", () => tools[btn.dataset.tool ?? ""]?.());
});

function callServerless(
  name: string,
  input: Record<string, unknown>,
): Promise<{ targetChannels?: string[]; where?: string }> {
  return new Promise((resolve, reject) => {
    tg.Serverless.call(name, input, (err, result) => {
      if (err) reject(new Error(err.message));
      else resolve((result ?? {}) as { targetChannels?: string[]; where?: string });
    });
  });
}

function showStatus(text: string, ok: boolean): void {
  status.textContent = text;
  status.className = ok ? "status ok" : "status err";
}

async function send(target: string | number): Promise<void> {
  const markdown = editor.value.trim();
  if (!markdown) {
    showStatus("Write some Markdown first.", false);
    return;
  }
  showStatus("Sending…", true);
  try {
    const result = await callServerless("sendMarkdown", { markdown, target });
    showStatus(`✅ Sent to ${result.where ?? "you"}`, true);
    tg.HapticFeedback?.notificationOccurred("success");
  } catch (err) {
    showStatus(`❌ ${err instanceof Error ? err.message : String(err)}`, false);
    tg.HapticFeedback?.notificationOccurred("error");
  }
}

document.getElementById("send-me")?.addEventListener("click", () => void send("me"));
document.getElementById("download")?.addEventListener("click", () => {
  const blob = new Blob([editor.value], { type: "text/markdown" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "post.md";
  a.click();
  URL.revokeObjectURL(a.href);
});
document.getElementById("clear")?.addEventListener("click", () => {
  editor.value = "";
  render();
  editor.focus();
});

// Channel publish buttons, if any are configured.
void callServerless("getConfig", {})
  .then(({ targetChannels }) => {
    (targetChannels ?? []).forEach((channel, idx) => {
      const btn = document.createElement("button");
      btn.className = "channel";
      btn.textContent = `📢 Post to ${channel}`;
      btn.addEventListener("click", () => void send(idx));
      channelRow.appendChild(btn);
    });
  })
  .catch(() => {
    // Editor still works for DM sends if config fails to load.
  });

render();
