export const TELEGRAM_MAX_LENGTH = 4096;
export const TELEGRAM_RICH_MAX_LENGTH = 32768;

const RTL_CHAR_RE = /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const LTR_CHAR_RE = /[A-Za-z\u00C0-\u024F\u0400-\u04FF]/;

/** Return true if the first strong directional character in the text is RTL (Persian/Arabic/Hebrew). */
export function isRtlText(text: string): boolean {
  for (const ch of text) {
    if (RTL_CHAR_RE.test(ch)) return true;
    if (LTR_CHAR_RE.test(ch)) return false;
  }
  return false;
}

const CALLOUT_ICONS: Record<string, string> = {
  note: "ℹ️",
  info: "ℹ️",
  tip: "💡",
  hint: "💡",
  important: "❗",
  warning: "⚠️",
  caution: "⚠️",
  danger: "🚨",
  error: "❌",
  bug: "🐛",
  example: "📌",
  quote: "💬",
  success: "✅",
  check: "✅",
  question: "❓",
  faq: "❓",
  todo: "📝",
  abstract: "📋",
  summary: "📋",
};

const MARKDOWN_HINT_RE =
  /(^|\n)\s{0,3}(#{1,6}\s|[-*+]\s|\d+\.\s|>\s?|```|---|\*\*\*|___|\|.+\|)|(\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\|\|[^|]+\|\||`[^`]+`|\[[^\]]+\]\([^)]+\))/m;

export function looksLikeMarkdown(text: string): boolean {
  return MARKDOWN_HINT_RE.test(text);
}

export function stripMdPrefix(text: string): { matched: boolean; body: string } {
  const stripped = text.trimStart();
  const match = stripped.match(/^(?:\/md(?:@\w+)?|#md)(?:[ \t]+|\r?\n|$)/i);
  if (!match) {
    return { matched: false, body: text };
  }
  return {
    matched: true,
    body: stripped.slice(match[0].length).replace(/^[\r\n]+/, ""),
  };
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttr(url: string): string {
  return escapeHtml(url).replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
}

function formatTable(lines: string[]): string {
  const rows: string[][] = [];
  for (let idx = 0; idx < lines.length; idx++) {
    const cells = lines[idx]
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((c) => c.trim());
    if (idx === 1 && cells.filter(Boolean).every((c) => /^:?-{2,}:?$/.test(c))) {
      continue;
    }
    rows.push(cells);
  }

  if (rows.length === 0) return "";

  const colCount = Math.max(...rows.map((r) => r.length));
  const normalized = rows.map((r) => [...r, ...Array(colCount - r.length).fill("")]);
  const widths = Array.from({ length: colCount }, (_, c) =>
    Math.max(...normalized.map((r) => r[c].length)),
  );

  const formatted: string[] = [];
  for (let rIdx = 0; rIdx < normalized.length; rIdx++) {
    const row = normalized[rIdx];
    formatted.push(row.map((cell, c) => cell.padEnd(widths[c])).join(" │ "));
    if (rIdx === 0 && normalized.length > 1) {
      formatted.push(widths.map((w) => "─".repeat(w)).join("─┼─"));
    }
  }

  return `<pre>${escapeHtml(formatted.join("\n"))}</pre>`;
}

function convertInlineFormattingOnly(escaped: string): string {
  // Bold + Italic: ***text***
  escaped = escaped.replace(/\*\*\*(?=\S)(.+?)(?<=\S)\*\*\*/g, "<b><i>$1</i></b>");
  // Bold: **text** or __text__
  escaped = escaped.replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, "<b>$1</b>");
  escaped = escaped.replace(/(?<!\w)__(?=\S)(.+?)(?<=\S)__(?!\w)/g, "<b>$1</b>");
  // Strikethrough: ~~text~~
  escaped = escaped.replace(/~~(?=\S)(.+?)(?<=\S)~~/g, "<s>$1</s>");
  // Underline: ++text++
  escaped = escaped.replace(/\+\+(?=\S)(.+?)(?<=\S)\+\+/g, "<u>$1</u>");
  // Spoiler: ||text||
  escaped = escaped.replace(/\|\|(?=\S)(.+?)(?<=\S)\|\|/g, "<tg-spoiler>$1</tg-spoiler>");
  // Italic: *text*
  escaped = escaped.replace(/(?<!\*)\*(?!\*)(?=\S)(.+?)(?<=\S)(?<!\*)\*(?!\*)/g, "<i>$1</i>");
  // Italic: _text_ (word-boundary safe so snake_case_var stays untouched)
  escaped = escaped.replace(/(?<!\w)_(?=\S)([^_\n]+?)(?<=\S)_(?!\w)/g, "<i>$1</i>");
  return escaped;
}

function convertInline(text: string): string {
  const placeholders: string[] = [];

  const stash = (snippet: string): string => {
    const token = `\x00PH${placeholders.length}\x00`;
    placeholders.push(snippet);
    return token;
  };

  // 1. Inline code
  text = text.replace(/`([^`\n]+)`/g, (_, code: string) =>
    stash(`<code>${escapeHtml(code)}</code>`),
  );

  // 2. Images ![alt](url) -> link with icon
  text = text.replace(/!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g, (_, alt: string, url: string) => {
    const label = alt.trim() || "Image";
    return stash(`<a href="${escapeAttr(url.trim())}">🖼 ${escapeHtml(label)}</a>`);
  });

  // 3. Links [label](url)
  text = text.replace(
    /\[([^\]]+)\]\((https?:\/\/[^)\s]+|tg:\/\/[^)\s]+)\)/g,
    (_, label: string, url: string) => {
      const renderedLabel = convertInlineFormattingOnly(escapeHtml(label));
      return stash(`<a href="${escapeAttr(url.trim())}">${renderedLabel}</a>`);
    },
  );

  // 4. Escape HTML in remaining raw text
  text = escapeHtml(text);

  // 5. Apply inline formatting
  text = convertInlineFormattingOnly(text);

  // 6. Restore placeholders
  for (let idx = 0; idx < placeholders.length; idx++) {
    text = text.replace(`\x00PH${idx}\x00`, placeholders[idx]);
  }

  return text;
}

function convertBlockquote(quoteLines: string[]): string {
  let expandable = false;
  const cleaned: string[] = [];

  for (let idx = 0; idx < quoteLines.length; idx++) {
    const raw = quoteLines[idx];
    if (idx === 0 && raw.startsWith(">!")) {
      expandable = true;
      cleaned.push(raw.slice(2).replace(/^ /, ""));
      continue;
    }
    cleaned.push(raw.replace(/^>\s?/, ""));
  }

  const first = (cleaned[0] ?? "").trim();
  const calloutMatch = first.match(/^\[!([a-zA-Z]+)\]([+-])?(?:\s+(.*))?$/);
  let inner: string;

  if (calloutMatch) {
    const kind = calloutMatch[1].toLowerCase();
    const fold = calloutMatch[2];
    const customTitle = (calloutMatch[3] ?? "").trim();
    if (fold === "-") expandable = true;
    const icon = CALLOUT_ICONS[kind] ?? "📌";
    const title = customTitle || kind.charAt(0).toUpperCase() + kind.slice(1);
    const bodyLines = cleaned.slice(1).map((l) => convertInline(l));
    const header = `${icon} <b>${convertInline(title)}</b>`;
    inner = bodyLines.length > 0 ? [header, ...bodyLines].join("\n") : header;
  } else {
    inner = cleaned.map((l) => convertInline(l)).join("\n");
  }

  const tag = expandable ? "blockquote expandable" : "blockquote";
  return `<${tag}>${inner}</blockquote>`;
}

function isTableStart(lines: string[], index: number): boolean {
  if (index + 1 >= lines.length) return false;
  const header = lines[index].trim();
  const sep = lines[index + 1].trim();
  if (!header.includes("|") || !sep.includes("|")) return false;
  const sepCells = sep
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim())
    .filter(Boolean);
  return sepCells.length > 0 && sepCells.every((c) => /^:?-{2,}:?$/.test(c));
}

export function markdownToTelegramHtml(md: string): string {
  const normalized = md.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = normalized.split("\n");
  const blocks: string[] = [];

  let i = 0;
  const n = lines.length;

  while (i < n) {
    const line = lines[i];

    // 1. Fenced code block
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})\s*([a-zA-Z0-9_+-]*)\s*$/);
    if (fenceMatch) {
      const fence = fenceMatch[1];
      const lang = fenceMatch[2].trim();
      const closeRe = new RegExp(`^\\s*\\${fence[0]}{${fence.length},}\\s*$`);
      const codeLines: string[] = [];
      i++;
      while (i < n && !closeRe.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < n) i++;
      const escapedCode = escapeHtml(codeLines.join("\n"));
      if (lang) {
        blocks.push(`<pre><code class="language-${escapeAttr(lang)}">${escapedCode}</code></pre>`);
      } else {
        blocks.push(`<pre>${escapedCode}</pre>`);
      }
      continue;
    }

    // 2. GFM Table
    if (isTableStart(lines, i)) {
      const tableLines: string[] = [];
      while (i < n && lines[i].includes("|") && lines[i].trim()) {
        tableLines.push(lines[i]);
        i++;
      }
      blocks.push(formatTable(tableLines));
      continue;
    }

    // 3. Blockquote
    if (/^\s*>/.test(line)) {
      const quoteLines: string[] = [];
      while (i < n && /^\s*>/.test(lines[i])) {
        quoteLines.push(lines[i].trimStart());
        i++;
      }
      blocks.push(convertBlockquote(quoteLines));
      continue;
    }

    // 4. Horizontal rule
    if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      blocks.push("───────────────");
      i++;
      continue;
    }

    // 5. Headings
    const headingMatch = line.match(/^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = convertInline(headingMatch[2].trim());
      if (level === 1) blocks.push(`<b><u>${content}</u></b>`);
      else if (level === 2) blocks.push(`<b>${content}</b>`);
      else if (level === 3) blocks.push(`<b><i>${content}</i></b>`);
      else blocks.push(`<i><b>${content}</b></i>`);
      i++;
      continue;
    }

    // 6. Task list
    const taskMatch = line.match(/^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/);
    if (taskMatch) {
      const indent = "  ".repeat(Math.floor(taskMatch[1].length / 2));
      const marker = taskMatch[2].toLowerCase() === "x" ? "☑" : "☐";
      blocks.push(`${indent}${marker} ${convertInline(taskMatch[3])}`);
      i++;
      continue;
    }

    // 7. Unordered list
    const ulMatch = line.match(/^(\s*)[-*+]\s+(.*)$/);
    if (ulMatch) {
      const depth = Math.floor(ulMatch[1].length / 2);
      const indent = "  ".repeat(depth);
      const bullet = ["•", "◦", "▪"][Math.min(depth, 2)];
      blocks.push(`${indent}${bullet} ${convertInline(ulMatch[2])}`);
      i++;
      continue;
    }

    // 8. Ordered list
    const olMatch = line.match(/^(\s*)(\d+)\.\s+(.*)$/);
    if (olMatch) {
      const depth = Math.floor(olMatch[1].length / 2);
      const indent = "  ".repeat(depth);
      blocks.push(`${indent}${olMatch[2]}. ${convertInline(olMatch[3])}`);
      i++;
      continue;
    }

    // 9. Blank or paragraph line
    blocks.push(line.trim() ? convertInline(line) : "");
    i++;
  }

  return blocks.join("\n").trim().replace(/\n{3,}/g, "\n\n");
}

function splitRawBlocks(md: string): string[] {
  const lines = md.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const blocks: string[] = [];
  let buf: string[] = [];
  let inFence = false;
  let fenceChar = "";
  let fenceLen = 0;

  for (const line of lines) {
    if (!inFence) {
      const m = line.match(/^\s*(`{3,}|~{3,})/);
      if (m) {
        if (buf.length > 0) {
          blocks.push(buf.join("\n"));
          buf = [];
        }
        inFence = true;
        fenceChar = m[1][0];
        fenceLen = m[1].length;
        buf.push(line);
        continue;
      }
      if (!line.trim()) {
        if (buf.length > 0) {
          blocks.push(buf.join("\n"));
          buf = [];
        }
        continue;
      }
      buf.push(line);
    } else {
      buf.push(line);
      const closeRe = new RegExp(`^\\s*\\${fenceChar}{${fenceLen},}\\s*$`);
      if (closeRe.test(line)) {
        blocks.push(buf.join("\n"));
        buf = [];
        inFence = false;
      }
    }
  }

  if (buf.length > 0) blocks.push(buf.join("\n"));
  return blocks;
}

function splitOversizedBlock(rawBlock: string, maxLength: number): string[] {
  const fenceMatch = rawBlock.match(
    /^\s*(`{3,}|~{3,})\s*([a-zA-Z0-9_+-]*)\s*\n([\s\S]*?)\n\s*(?:`{3,}|~{3,})\s*$/,
  );
  if (fenceMatch) {
    const [, fence, lang, body] = fenceMatch;
    const bodyLines = body.split("\n");
    const slices: string[] = [];
    let acc: string[] = [];
    for (const line of bodyLines) {
      const candidate = markdownToTelegramHtml(
        `${fence}${lang}\n${[...acc, line].join("\n")}\n${fence}`,
      );
      if (candidate.length <= maxLength) {
        acc.push(line);
      } else {
        if (acc.length > 0) {
          slices.push(markdownToTelegramHtml(`${fence}${lang}\n${acc.join("\n")}\n${fence}`));
        }
        acc = [line];
      }
    }
    if (acc.length > 0) {
      slices.push(markdownToTelegramHtml(`${fence}${lang}\n${acc.join("\n")}\n${fence}`));
    }
    return slices;
  }

  const lines = rawBlock.split("\n");
  const slices: string[] = [];
  let acc: string[] = [];
  for (const line of lines) {
    const candidate = markdownToTelegramHtml([...acc, line].join("\n"));
    if (candidate.length <= maxLength) {
      acc.push(line);
    } else {
      if (acc.length > 0) {
        slices.push(markdownToTelegramHtml(acc.join("\n")));
        acc = [];
      }
      const single = markdownToTelegramHtml(line);
      if (single.length <= maxLength) {
        acc = [line];
      } else {
        const safeStep = Math.max(1, maxLength - 100);
        for (let start = 0; start < line.length; start += safeStep) {
          slices.push(escapeHtml(line.slice(start, start + safeStep)));
        }
      }
    }
  }
  if (acc.length > 0) slices.push(markdownToTelegramHtml(acc.join("\n")));
  return slices;
}

export function splitMarkdownToHtmlChunks(
  md: string,
  maxLength: number = TELEGRAM_MAX_LENGTH,
): string[] {
  const rendered = markdownToTelegramHtml(md);
  if (!rendered) return [];
  if (rendered.length <= maxLength) return [rendered];

  const rawBlocks = splitRawBlocks(md);
  const chunks: string[] = [];
  let current = "";

  for (const rawBlock of rawBlocks) {
    const htmlBlock = markdownToTelegramHtml(rawBlock);
    if (!htmlBlock) continue;

    const candidate = current ? `${current}\n\n${htmlBlock}` : htmlBlock;
    if (candidate.length <= maxLength) {
      current = candidate;
      continue;
    }

    if (current) {
      chunks.push(current);
      current = "";
    }

    if (htmlBlock.length <= maxLength) {
      current = htmlBlock;
    } else {
      chunks.push(...splitOversizedBlock(rawBlock, maxLength));
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

/**
 * Split raw Markdown into chunks <= maxLength (default 32,768 for Telegram Rich Messages),
 * preserving fenced code blocks and paragraph boundaries.
 */
export function splitRichMarkdownChunks(
  md: string,
  maxLength: number = TELEGRAM_RICH_MAX_LENGTH,
): string[] {
  const normalized = md.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!normalized) return [];
  if (normalized.length <= maxLength) return [normalized];

  const rawBlocks = splitRawBlocks(normalized);
  const chunks: string[] = [];
  let current = "";

  for (const block of rawBlocks) {
    const candidate = current ? `${current}\n\n${block}` : block;
    if (candidate.length <= maxLength) {
      current = candidate;
      continue;
    }

    if (current) {
      chunks.push(current);
      current = "";
    }

    if (block.length <= maxLength) {
      current = block;
    } else {
      // Split an oversized single block by lines (re-wrapping fences if needed)
      const fenceMatch = block.match(
        /^\s*(`{3,}|~{3,})\s*([a-zA-Z0-9_+-]*)\s*\n([\s\S]*?)\n\s*(?:`{3,}|~{3,})\s*$/,
      );
      if (fenceMatch) {
        const [, fence, lang, body] = fenceMatch;
        const header = `${fence}${lang}\n`;
        const footer = `\n${fence}`;
        let acc: string[] = [];
        for (const line of body.split("\n")) {
          const next = `${header}${[...acc, line].join("\n")}${footer}`;
          if (next.length <= maxLength) {
            acc.push(line);
          } else {
            if (acc.length > 0) chunks.push(`${header}${acc.join("\n")}${footer}`);
            acc = [line];
          }
        }
        if (acc.length > 0) chunks.push(`${header}${acc.join("\n")}${footer}`);
      } else {
        for (let start = 0; start < block.length; start += maxLength) {
          chunks.push(block.slice(start, start + maxLength));
        }
      }
    }
  }

  if (current) chunks.push(current);
  return chunks;
}
