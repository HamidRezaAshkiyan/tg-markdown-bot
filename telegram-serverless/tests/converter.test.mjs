import assert from "node:assert/strict";
import test from "node:test";
import {
  looksLikeMarkdown,
  markdownToTelegramHtml,
  splitMarkdownToHtmlChunks,
  stripMdPrefix,
} from "../tgcloud/lib/converter.js";

test("headings render with visual hierarchy", () => {
  const md = "# Title\n## Subtitle\n### Section";
  assert.equal(
    markdownToTelegramHtml(md),
    "<b><u>Title</u></b>\n<b>Subtitle</b>\n<b><i>Section</i></b>",
  );
});

test("inline formatting preserves snake_case identifiers", () => {
  const md = "**bold** *italic* ***both*** ~~gone~~ ++under++ ||secret|| snake_case_var _real italic_";
  assert.equal(
    markdownToTelegramHtml(md),
    "<b>bold</b> <i>italic</i> <b><i>both</i></b> <s>gone</s> <u>under</u> <tg-spoiler>secret</tg-spoiler> snake_case_var <i>real italic</i>",
  );
});

test("code blocks and inline code escape HTML", () => {
  const md = "Use `a < b && **raw**` here.\n\n```python\nif x < 10:\n    print('<b>hi</b>')\n```";
  assert.equal(
    markdownToTelegramHtml(md),
    "Use <code>a &lt; b &amp;&amp; **raw**</code> here.\n\n" +
      '<pre><code class="language-python">if x &lt; 10:\n' +
      "    print('&lt;b&gt;hi&lt;/b&gt;')</code></pre>",
  );
});

test("lists and checklists", () => {
  const md = "- [x] Done\n- [ ] Todo\n- Item\n  - Nested\n1. First";
  assert.equal(
    markdownToTelegramHtml(md),
    "☑ Done\n☐ Todo\n• Item\n  ◦ Nested\n1. First",
  );
});

test("links and images", () => {
  const md = "Read [the **docs**](https://example.com?a=1&b=2) and ![Logo](https://example.com/a.png)";
  assert.equal(
    markdownToTelegramHtml(md),
    'Read <a href="https://example.com?a=1&amp;b=2">the <b>docs</b></a> and <a href="https://example.com/a.png">🖼 Logo</a>',
  );
});

test("blockquotes and obsidian callouts", () => {
  const md = "> [!tip] Pro Tip\n> Use `HTML` mode.\n\n> [!warning]- Expandable\n> Hidden details";
  assert.equal(
    markdownToTelegramHtml(md),
    "<blockquote>💡 <b>Pro Tip</b>\nUse <code>HTML</code> mode.</blockquote>\n\n" +
      "<blockquote expandable>⚠️ <b>Expandable</b>\nHidden details</blockquote>",
  );
});

test("GFM tables render in aligned <pre>", () => {
  const md = "| Name | Score |\n| --- | --- |\n| Alice | 10 |\n| Bob | 9 |";
  const rendered = markdownToTelegramHtml(md);
  assert.ok(rendered.startsWith("<pre>"));
  assert.ok(rendered.endsWith("</pre>"));
  assert.ok(rendered.includes("Alice │ 10"));
  assert.ok(rendered.includes("─┼─"));
});

test("stripMdPrefix handles /md, /md@bot, and #md", () => {
  assert.deepEqual(stripMdPrefix("/md **hi**"), { matched: true, body: "**hi**" });
  assert.deepEqual(stripMdPrefix("/md@MyBot\n# Hello"), { matched: true, body: "# Hello" });
  assert.deepEqual(stripMdPrefix("#md\nLine 1"), { matched: true, body: "Line 1" });
  assert.deepEqual(stripMdPrefix("Normal post"), { matched: false, body: "Normal post" });
});

test("looksLikeMarkdown detects markdown", () => {
  assert.equal(looksLikeMarkdown("# Heading"), true);
  assert.equal(looksLikeMarkdown("Hello **world**"), true);
  assert.equal(looksLikeMarkdown("Just a plain message with no formatting."), false);
});

test("splitMarkdownToHtmlChunks splits cleanly under maxLength", () => {
  const md = Array.from({ length: 20 }, (_, i) => `## Section ${i}\n${"word ".repeat(80)}`).join("\n\n");
  const chunks = splitMarkdownToHtmlChunks(md, 1000);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((c) => c.length <= 1000));
  assert.ok(chunks[0].includes("<b>Section 0</b>"));
  assert.ok(chunks.at(-1)?.includes("<b>Section 19</b>"));
});
