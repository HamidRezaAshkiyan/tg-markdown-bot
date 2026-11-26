from __future__ import annotations

import html
import re

TELEGRAM_MAX_LENGTH = 4096
TELEGRAM_RICH_MAX_LENGTH = 32768

_RTL_CHAR_RE = re.compile(r"[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]")
_LTR_CHAR_RE = re.compile(r"[A-Za-z\u00C0-\u024F\u0400-\u04FF]")


def is_rtl_text(text: str) -> bool:
    """Return True if the first strong directional character is RTL (Persian/Arabic/Hebrew)."""
    for ch in text:
        if _RTL_CHAR_RE.match(ch):
            return True
        if _LTR_CHAR_RE.match(ch):
            return False
    return False

_CALLOUT_ICONS: dict[str, str] = {
    "note": "ℹ️",
    "info": "ℹ️",
    "tip": "💡",
    "hint": "💡",
    "important": "❗",
    "warning": "⚠️",
    "caution": "⚠️",
    "danger": "🚨",
    "error": "❌",
    "bug": "🐛",
    "example": "📌",
    "quote": "💬",
    "success": "✅",
    "check": "✅",
    "question": "❓",
    "faq": "❓",
    "todo": "📝",
    "abstract": "📋",
    "summary": "📋",
}

_MARKDOWN_HINT_RE = re.compile(
    r"(^|\n)\s{0,3}(#{1,6}\s|[-*+]\s|\d+\.\s|>\s?|```|---|\*\*\*|___|\|.+\|)"
    r"|(\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\|\|[^|]+\|\||`[^`]+`|\[[^\]]+\]\([^)]+\))",
    re.MULTILINE,
)


def looks_like_markdown(text: str) -> bool:
    """Return True if the text appears to contain Markdown formatting."""
    return bool(_MARKDOWN_HINT_RE.search(text))


def strip_md_prefix(text: str) -> tuple[bool, str]:
    """Check for a leading '/md' or '#md' trigger and strip it if present."""
    stripped = text.lstrip()
    match = re.match(r"^(?:/md(?:@\w+)?|#md)(?:[ \t]+|\r?\n|$)", stripped, re.IGNORECASE)
    if not match:
        return False, text
    return True, stripped[match.end() :].lstrip("\r\n")


def _escape_html(text: str) -> str:
    return html.escape(text, quote=False)


def _escape_attr(url: str) -> str:
    return html.escape(url, quote=True)


def _format_table(lines: list[str]) -> str:
    """Render a GFM Markdown table as an aligned monospace <pre> block."""
    rows: list[list[str]] = []
    for idx, line in enumerate(lines):
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        # Skip the separator row (e.g., | --- | :---: |)
        if idx == 1 and all(re.fullmatch(r":?-{2,}:?", c) for c in cells if c):
            continue
        rows.append(cells)

    if not rows:
        return ""

    col_count = max(len(r) for r in rows)
    normalized = [r + [""] * (col_count - len(r)) for r in rows]
    widths = [max(len(r[c]) for r in normalized) for c in range(col_count)]

    formatted_lines: list[str] = []
    for r_idx, row in enumerate(normalized):
        formatted_lines.append(
            " │ ".join(cell.ljust(widths[c]) for c, cell in enumerate(row))
        )
        if r_idx == 0 and len(normalized) > 1:
            formatted_lines.append("─┼─".join("─" * w for w in widths))

    return f"<pre>{_escape_html(chr(10).join(formatted_lines))}</pre>"


def _convert_inline(text: str) -> str:
    """Convert inline Markdown syntax to Telegram HTML safely."""
    placeholders: list[str] = []

    def stash(html_snippet: str) -> str:
        token = f"\x00PH{len(placeholders)}\x00"
        placeholders.append(html_snippet)
        return token

    # 1. Extract inline code (`...`) first so nothing inside is formatted
    def _replace_code(match: re.Match[str]) -> str:
        code_content = match.group(1)
        return stash(f"<code>{_escape_html(code_content)}</code>")

    text = re.sub(r"`([^`\n]+)`", _replace_code, text)

    # 2. Extract Markdown images ![alt](url) -> clickable link with icon
    def _replace_image(match: re.Match[str]) -> str:
        alt = match.group(1).strip() or "Image"
        url = match.group(2).strip()
        return stash(f'<a href="{_escape_attr(url)}">🖼 {_escape_html(alt)}</a>')

    text = re.sub(r"!\[([^\]]*)\]\((https?://[^)\s]+)\)", _replace_image, text)

    # 3. Extract Markdown links [label](url)
    def _replace_link(match: re.Match[str]) -> str:
        label = match.group(1)
        url = match.group(2).strip()
        # Allow basic formatting inside link labels by converting recursively
        rendered_label = _convert_inline_formatting_only(_escape_html(label))
        return stash(f'<a href="{_escape_attr(url)}">{rendered_label}</a>')

    text = re.sub(r"\[([^\]]+)\]\((https?://[^)\s]+|tg://[^)\s]+)\)", _replace_link, text)

    # 4. Escape HTML special characters in remaining raw text
    text = _escape_html(text)

    # 5. Apply inline formatting (bold, italic, strike, underline, spoiler)
    text = _convert_inline_formatting_only(text)

    # 6. Restore stashed placeholders
    for idx, snippet in enumerate(placeholders):
        text = text.replace(f"\x00PH{idx}\x00", snippet)

    return text


def _convert_inline_formatting_only(escaped: str) -> str:
    """Apply inline Markdown tags on already HTML-escaped text."""
    # Bold + Italic: ***text***
    escaped = re.sub(
        r"\*\*\*(?=\S)(.+?)(?<=\S)\*\*\*",
        r"<b><i>\1</i></b>",
        escaped,
    )
    # Bold: **text** or __text__
    escaped = re.sub(
        r"\*\*(?=\S)(.+?)(?<=\S)\*\*",
        r"<b>\1</b>",
        escaped,
    )
    escaped = re.sub(
        r"(?<!\w)__(?=\S)(.+?)(?<=\S)__(?!\w)",
        r"<b>\1</b>",
        escaped,
    )
    # Strikethrough: ~~text~~
    escaped = re.sub(
        r"~~(?=\S)(.+?)(?<=\S)~~",
        r"<s>\1</s>",
        escaped,
    )
    # Underline: ++text++
    escaped = re.sub(
        r"\+\+(?=\S)(.+?)(?<=\S)\+\+",
        r"<u>\1</u>",
        escaped,
    )
    # Spoiler: ||text||
    escaped = re.sub(
        r"\|\|(?=\S)(.+?)(?<=\S)\|\|",
        r"<tg-spoiler>\1</tg-spoiler>",
        escaped,
    )
    # Italic: *text* (not preceded/followed by *)
    escaped = re.sub(
        r"(?<!\*)\*(?!\*)(?=\S)(.+?)(?<=\S)(?<!\*)\*(?!\*)",
        r"<i>\1</i>",
        escaped,
    )
    # Italic: _text_ (word-boundary safe so snake_case_var stays untouched)
    escaped = re.sub(
        r"(?<!\w)_(?=\S)([^_\n]+?)(?<=\S)_(?!\w)",
        r"<i>\1</i>",
        escaped,
    )
    return escaped


def _convert_blockquote(quote_lines: list[str]) -> str:
    """Convert consecutive blockquote lines (including Obsidian callouts) to Telegram HTML."""
    expandable = False
    cleaned: list[str] = []

    for idx, raw in enumerate(quote_lines):
        # Support '>!' on first line for explicit expandable blockquote
        if idx == 0 and raw.startswith(">!"):
            expandable = True
            cleaned.append(raw[2:].lstrip(" "))
            continue
        cleaned.append(re.sub(r"^>\s?", "", raw))

    # Check for Obsidian callout syntax on the first line: [!type]+/- Optional Title
    first = cleaned[0].strip() if cleaned else ""
    callout_match = re.match(r"^\[!([a-zA-Z]+)\]([+-])?(?:\s+(.*))?$", first)
    if callout_match:
        kind = callout_match.group(1).lower()
        fold = callout_match.group(2)
        custom_title = (callout_match.group(3) or "").strip()
        if fold == "-":
            expandable = True
        icon = _CALLOUT_ICONS.get(kind, "📌")
        title = custom_title if custom_title else kind.capitalize()
        body_lines = [_convert_inline(line) for line in cleaned[1:]]
        header = f"{icon} <b>{_convert_inline(title)}</b>"
        inner = "\n".join([header, *body_lines]) if body_lines else header
    else:
        inner = "\n".join(_convert_inline(line) for line in cleaned)

    tag = "blockquote expandable" if expandable else "blockquote"
    return f"<{tag}>{inner}</blockquote>"


def _is_table_start(lines: list[str], index: int) -> bool:
    if index + 1 >= len(lines):
        return False
    header = lines[index].strip()
    sep = lines[index + 1].strip()
    if "|" not in header or "|" not in sep:
        return False
    sep_cells = [c.strip() for c in sep.strip("|").split("|")]
    return bool(sep_cells) and all(re.fullmatch(r":?-{2,}:?", c) for c in sep_cells if c)


def markdown_to_telegram_html(md: str) -> str:
    """Convert standard GitHub/Obsidian Markdown into styled Telegram HTML."""
    normalized = md.replace("\r\n", "\n").replace("\r", "\n")
    lines = normalized.split("\n")
    blocks: list[str] = []

    i = 0
    n = len(lines)
    while i < n:
        line = lines[i]

        # 1. Fenced code block (``` or ~~~)
        fence_match = re.match(r"^\s*(`{3,}|~{3,})\s*([a-zA-Z0-9_+-]*)\s*$", line)
        if fence_match:
            fence = fence_match.group(1)
            lang = fence_match.group(2).strip()
            code_lines: list[str] = []
            i += 1
            while i < n and not re.match(rf"^\s*{re.escape(fence[0])}{{{len(fence)},}}\s*$", lines[i]):
                code_lines.append(lines[i])
                i += 1
            if i < n:
                i += 1  # consume closing fence
            escaped_code = _escape_html("\n".join(code_lines))
            if lang:
                blocks.append(f'<pre><code class="language-{_escape_attr(lang)}">{escaped_code}</code></pre>')
            else:
                blocks.append(f"<pre>{escaped_code}</pre>")
            continue

        # 2. GFM Table
        if _is_table_start(lines, i):
            table_lines: list[str] = []
            while i < n and "|" in lines[i] and lines[i].strip():
                table_lines.append(lines[i])
                i += 1
            blocks.append(_format_table(table_lines))
            continue

        # 3. Blockquote (group consecutive '>' lines)
        if re.match(r"^\s*>", line):
            quote_lines: list[str] = []
            while i < n and re.match(r"^\s*>", lines[i]):
                quote_lines.append(lines[i].lstrip())
                i += 1
            blocks.append(_convert_blockquote(quote_lines))
            continue

        # 4. Horizontal rule (---, ***, ___)
        if re.match(r"^\s{0,3}([-*_])(?:\s*\1){2,}\s*$", line):
            blocks.append("───────────────")
            i += 1
            continue

        # 5. Headings (# to ######)
        heading_match = re.match(r"^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$", line)
        if heading_match:
            level = len(heading_match.group(1))
            content = _convert_inline(heading_match.group(2).strip())
            if level == 1:
                blocks.append(f"<b><u>{content}</u></b>")
            elif level == 2:
                blocks.append(f"<b>{content}</b>")
            elif level == 3:
                blocks.append(f"<b><i>{content}</i></b>")
            else:
                blocks.append(f"<i><b>{content}</b></i>")
            i += 1
            continue

        # 6. Task list / Checklist (- [ ] or - [x])
        task_match = re.match(r"^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$", line)
        if task_match:
            indent = "  " * (len(task_match.group(1)) // 2)
            checked = task_match.group(2).lower() == "x"
            marker = "☑" if checked else "☐"
            content = _convert_inline(task_match.group(3))
            blocks.append(f"{indent}{marker} {content}")
            i += 1
            continue

        # 7. Unordered list (- item, * item, + item)
        ul_match = re.match(r"^(\s*)[-*+]\s+(.*)$", line)
        if ul_match:
            depth = len(ul_match.group(1)) // 2
            indent = "  " * depth
            bullet = ["•", "◦", "▪"][min(depth, 2)]
            content = _convert_inline(ul_match.group(2))
            blocks.append(f"{indent}{bullet} {content}")
            i += 1
            continue

        # 8. Ordered list (1. item)
        ol_match = re.match(r"^(\s*)(\d+)\.\s+(.*)$", line)
        if ol_match:
            depth = len(ol_match.group(1)) // 2
            indent = "  " * depth
            num = ol_match.group(2)
            content = _convert_inline(ol_match.group(3))
            blocks.append(f"{indent}{num}. {content}")
            i += 1
            continue

        # 9. Empty line or normal paragraph line
        if not line.strip():
            blocks.append("")
        else:
            blocks.append(_convert_inline(line))
        i += 1

    # Collapse excessive consecutive blank lines (max 1 blank line between blocks)
    result = "\n".join(blocks).strip()
    result = re.sub(r"\n{3,}", "\n\n", result)
    return result


def split_markdown_to_html_chunks(
    md: str,
    max_length: int = TELEGRAM_MAX_LENGTH,
) -> list[str]:
    """Convert Markdown to Telegram HTML and split cleanly into chunks <= max_length.

    Splitting happens on Markdown paragraph/block boundaries before or between
    rendered blocks so HTML tags are never torn across messages.
    """
    rendered = markdown_to_telegram_html(md)
    if not rendered:
        return []
    if len(rendered) <= max_length:
        return [rendered]

    # Split raw markdown into top-level chunks (respecting fenced code blocks)
    raw_blocks = _split_raw_blocks(md)
    chunks: list[str] = []
    current = ""

    for raw_block in raw_blocks:
        html_block = markdown_to_telegram_html(raw_block)
        if not html_block:
            continue

        candidate = f"{current}\n\n{html_block}" if current else html_block
        if len(candidate) <= max_length:
            current = candidate
            continue

        if current:
            chunks.append(current)
            current = ""

        if len(html_block) <= max_length:
            current = html_block
        else:
            # Single oversized block (e.g. very long paragraph or code block)
            chunks.extend(_split_oversized_block(raw_block, max_length))

    if current:
        chunks.append(current)

    return chunks


def _split_raw_blocks(md: str) -> list[str]:
    lines = md.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    blocks: list[str] = []
    buf: list[str] = []
    in_fence = False
    fence_char = ""
    fence_len = 0

    for line in lines:
        if not in_fence:
            m = re.match(r"^\s*(`{3,}|~{3,})", line)
            if m:
                if buf:
                    blocks.append("\n".join(buf))
                    buf = []
                in_fence = True
                fence_char = m.group(1)[0]
                fence_len = len(m.group(1))
                buf.append(line)
                continue
            if not line.strip():
                if buf:
                    blocks.append("\n".join(buf))
                    buf = []
                continue
            buf.append(line)
        else:
            buf.append(line)
            if re.match(rf"^\s*{re.escape(fence_char)}{{{fence_len},}}\s*$", line):
                blocks.append("\n".join(buf))
                buf = []
                in_fence = False

    if buf:
        blocks.append("\n".join(buf))
    return blocks


def _split_oversized_block(raw_block: str, max_length: int) -> list[str]:
    # Check if it's a fenced code block so we can re-wrap each slice safely
    fence_match = re.match(r"^\s*(`{3,}|~{3,})\s*([a-zA-Z0-9_+-]*)\s*\n([\s\S]*?)\n\s*(?:`{3,}|~{3,})\s*$", raw_block)
    if fence_match:
        fence, lang, body = fence_match.group(1), fence_match.group(2), fence_match.group(3)
        body_lines = body.split("\n")
        slices: list[str] = []
        acc: list[str] = []
        for line in body_lines:
            candidate = markdown_to_telegram_html(f"{fence}{lang}\n" + "\n".join([*acc, line]) + f"\n{fence}")
            if len(candidate) <= max_length:
                acc.append(line)
            else:
                if acc:
                    slices.append(markdown_to_telegram_html(f"{fence}{lang}\n" + "\n".join(acc) + f"\n{fence}"))
                acc = [line]
        if acc:
            slices.append(markdown_to_telegram_html(f"{fence}{lang}\n" + "\n".join(acc) + f"\n{fence}"))
        return slices

    # Fallback: split by lines, or hard-split by character count if a single line is huge
    lines = raw_block.split("\n")
    slices = []
    acc = []
    for line in lines:
        candidate = markdown_to_telegram_html("\n".join([*acc, line]))
        if len(candidate) <= max_length:
            acc.append(line)
        else:
            if acc:
                slices.append(markdown_to_telegram_html("\n".join(acc)))
                acc = []
            single = markdown_to_telegram_html(line)
            if len(single) <= max_length:
                acc = [line]
            else:
                # Hard split plain text to avoid breaking HTML entities/tags
                safe_step = max(1, max_length - 100)
                for start in range(0, len(line), safe_step):
                    slices.append(_escape_html(line[start : start + safe_step]))
    if acc:
        slices.append(markdown_to_telegram_html("\n".join(acc)))
    return slices


def split_rich_markdown_chunks(
    md: str,
    max_length: int = TELEGRAM_RICH_MAX_LENGTH,
) -> list[str]:
    """Split raw Markdown into chunks <= max_length (32,768 for Telegram Rich Messages)."""
    normalized = md.replace("\r\n", "\n").replace("\r", "\n").strip()
    if not normalized:
        return []
    if len(normalized) <= max_length:
        return [normalized]

    raw_blocks = _split_raw_blocks(normalized)
    chunks: list[str] = []
    current = ""

    for block in raw_blocks:
        candidate = f"{current}\n\n{block}" if current else block
        if len(candidate) <= max_length:
            current = candidate
            continue

        if current:
            chunks.append(current)
            current = ""

        if len(block) <= max_length:
            current = block
        else:
            fence_match = re.match(
                r"^\s*(`{3,}|~{3,})\s*([a-zA-Z0-9_+-]*)\s*\n([\s\S]*?)\n\s*(?:`{3,}|~{3,})\s*$",
                block,
            )
            if fence_match:
                fence, lang, body = fence_match.group(1), fence_match.group(2), fence_match.group(3)
                header = f"{fence}{lang}\n"
                footer = f"\n{fence}"
                acc: list[str] = []
                for line in body.split("\n"):
                    candidate_fence = header + "\n".join([*acc, line]) + footer
                    if len(candidate_fence) <= max_length:
                        acc.append(line)
                    else:
                        if acc:
                            chunks.append(header + "\n".join(acc) + footer)
                        acc = [line]
                if acc:
                    chunks.append(header + "\n".join(acc) + footer)
            else:
                for start in range(0, len(block), max_length):
                    chunks.append(block[start : start + max_length])

    if current:
        chunks.append(current)

    return chunks
