from tg_markdown_bot.converter import (
    looks_like_markdown,
    markdown_to_telegram_html,
    split_markdown_to_html_chunks,
    strip_md_prefix,
)


def test_headings():
    md = "# Title\n## Subtitle\n### Section"
    assert markdown_to_telegram_html(md) == (
        "<b><u>Title</u></b>\n"
        "<b>Subtitle</b>\n"
        "<b><i>Section</i></b>"
    )


def test_inline_formatting_and_snake_case_safety():
    md = "**bold** *italic* ***both*** ~~gone~~ ++under++ ||secret|| snake_case_var _real italic_"
    assert markdown_to_telegram_html(md) == (
        "<b>bold</b> <i>italic</i> <b><i>both</i></b> <s>gone</s> "
        "<u>under</u> <tg-spoiler>secret</tg-spoiler> snake_case_var <i>real italic</i>"
    )


def test_code_and_html_escaping():
    md = "Use `a < b && **raw**` here.\n\n```python\nif x < 10:\n    print('<b>hi</b>')\n```"
    assert markdown_to_telegram_html(md) == (
        "Use <code>a &lt; b &amp;&amp; **raw**</code> here.\n\n"
        '<pre><code class="language-python">if x &lt; 10:\n'
        "    print('&lt;b&gt;hi&lt;/b&gt;')</code></pre>"
    )


def test_lists_and_checklists():
    md = "- [x] Done\n- [ ] Todo\n- Item\n  - Nested\n1. First"
    assert markdown_to_telegram_html(md) == (
        "☑ Done\n"
        "☐ Todo\n"
        "• Item\n"
        "  ◦ Nested\n"
        "1. First"
    )


def test_links_and_images():
    md = "Read [the **docs**](https://example.com?a=1&b=2) and ![Logo](https://example.com/a.png)"
    assert markdown_to_telegram_html(md) == (
        'Read <a href="https://example.com?a=1&amp;b=2">the <b>docs</b></a> '
        'and <a href="https://example.com/a.png">🖼 Logo</a>'
    )


def test_blockquotes_and_obsidian_callouts():
    md = "> [!tip] Pro Tip\n> Use `HTML` mode.\n\n> [!warning]- Expandable\n> Hidden details"
    assert markdown_to_telegram_html(md) == (
        "<blockquote>💡 <b>Pro Tip</b>\nUse <code>HTML</code> mode.</blockquote>\n\n"
        "<blockquote expandable>⚠️ <b>Expandable</b>\nHidden details</blockquote>"
    )


def test_gfm_table():
    md = "| Name | Score |\n| --- | --- |\n| Alice | 10 |\n| Bob | 9 |"
    rendered = markdown_to_telegram_html(md)
    assert rendered.startswith("<pre>")
    assert rendered.endswith("</pre>")
    assert "Alice │ 10" in rendered
    assert "─┼─" in rendered


def test_strip_md_prefix():
    assert strip_md_prefix("/md **hi**") == (True, "**hi**")
    assert strip_md_prefix("/md@MyBot\n# Hello") == (True, "# Hello")
    assert strip_md_prefix("#md\nLine 1") == (True, "Line 1")
    assert strip_md_prefix("Normal post") == (False, "Normal post")


def test_looks_like_markdown():
    assert looks_like_markdown("# Heading")
    assert looks_like_markdown("Hello **world**")
    assert not looks_like_markdown("Just a plain message with no formatting.")


def test_splitting_long_document():
    md = "\n\n".join(f"## Section {i}\n" + ("word " * 80) for i in range(20))
    chunks = split_markdown_to_html_chunks(md, max_length=1000)
    assert len(chunks) > 1
    assert all(len(c) <= 1000 for c in chunks)
    assert "<b>Section 0</b>" in chunks[0]
    assert "<b>Section 19</b>" in chunks[-1]
