"""Claude's review of a parsed PDF: the hybrid reading of fund reports.

PyMuPDF (pdf_parser.py) reads the PDF exactly: every word and figure, the tables from their
ruled lines and bands, and the charts cropped from the page. What rules get wrong is the
structure: a bold line that is not a heading, a paragraph broken in two at a column or page
break, bullets drawn without bullet glyphs, a running header the repeat test missed, the
reading order of a two-column page, a table whose cells came out in the wrong rows, a chart
whose gridlines were taken for a table.

So the PDF itself (Claude sees each page as text and as a picture) goes to Claude together
with a numbered list of the blocks PyMuPDF found, and Claude answers with corrections only:

    heading     a paragraph that is a section title (level 1-3)
    paragraph   a "heading" that is ordinary text
    list_item   a paragraph that is a bullet point
    join        a block that continues the text block before it
    caption     a paragraph that is the title of figure / table `of`
    drop        page furniture: running headers and footers, page and slide numbers,
                watermarks, logos and decorative pictures
    table       a table whose rows came out wrong: `rows` holds the table as printed
    figure      a "table" that is really a chart or diagram: it is cropped as a picture

plus, for a page whose reading order is wrong, the block ids in the right order.

Claude never adds text: headings, joins and list items reuse PyMuPDF's words, and a corrected
table is taken only when every figure in it is printed on that page and it keeps (nearly) all
the cells. A chart is never turned into a table. When the API key is missing, AI_MOCK is set,
PDF_REVIEW=0, the file is too large, or the call fails, the PyMuPDF reading is kept as it is.
"""
from __future__ import annotations

import base64
import html
import json
import os
import re
import sys
from pathlib import Path
from typing import Any, Callable

DEFAULT_MODEL = "claude-opus-5-5"
FALLBACK_BETA = "server-side-fallback-2026-07-01"
MAX_PAGES = int(os.environ.get("PDF_REVIEW_MAX_PAGES", "100") or 100)
MAX_BYTES = 22 * 1024 * 1024  # base64 makes it a third larger; a request may be 32 MB
CJK = re.compile(r"[㐀-鿿豈-﫿　-〿＀-￯]")

ACTIONS = ["heading", "paragraph", "list_item", "join", "caption", "drop", "table", "figure"]
SCHEMA = {
    "type": "object",
    "properties": {
        "changes": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "integer"},
                    "action": {"type": "string", "enum": ACTIONS},
                    "level": {"type": "integer"},
                    "of": {"type": "integer"},
                    "rows": {"type": "array", "items": {"type": "array", "items": {"type": "string"}}},
                },
                "required": ["id", "action", "level", "of", "rows"],
                "additionalProperties": False,
            },
        },
        "order": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"page": {"type": "integer"}, "ids": {"type": "array", "items": {"type": "integer"}}},
                "required": ["page", "ids"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["changes", "order"],
    "additionalProperties": False,
}

PROMPT = """The attached PDF is a fund or market report. A rule-based reader has already split it into the numbered blocks listed below, page by page, in the order it found them. Its words and figures are exact; its judgement of structure is not always right. Look at the pages and correct the structure only.

Answer with "changes", one entry for each block that needs one (leave every correct block out), each with an action:
- "heading": the block is a section or sub-section title. Set "level": 1 for a main section, 2 for a sub-section, 3 below that.
- "paragraph": the block was read as a heading but is ordinary body text (a bold sentence, a label inside a paragraph).
- "list_item": the block is one bullet or numbered point of a list.
- "join": the block continues the text block just before it (a sentence or bullet broken by a line, column or page break). Use it only when the two are really one paragraph or one bullet.
- "caption": the block is the title or label of a figure or table; set "of" to that figure's or table's id.
- "drop": the block is page furniture, not content: a running header or footer, a page or slide number, a watermark, a confidentiality line repeated on pages, a logo or a decorative picture. Never drop anything else: not real text, disclaimers, notes or sources, figures, tables or charts, and not the loose lines of a statement or table that the reader failed to put into a table (labels and figures read one per block must stay).
- "table": the block is a table whose cells came out in the wrong rows or columns. Give "rows": the whole table as printed, row by row, the header row first, every cell's text exactly as on the page (empty string for an empty cell). Never use it for a chart.
- "figure": the block was read as a table but on the page it is a chart or diagram (bars, lines, pie or donut, a timeline drawing); it will be kept as a picture.
Fields an action does not use: "level" 0, "of" -1, "rows" [].

In "order", give the block ids of a page in reading order only for a page whose order below is wrong (for example a two-column page read across the columns); list every id of that page exactly once. Leave pages in the right order out.

Do not write any new text. Change as little as needed: when in doubt, leave a block as it is."""


def enabled() -> str:
    """Empty when Claude can review PDFs here, else why not."""
    if os.environ.get("PDF_REVIEW", "1").strip().lower() in {"0", "false", "no", "off"}:
        return "PDF_REVIEW is off"
    if os.environ.get("AI_MOCK", "").strip().lower() in {"1", "true", "yes"}:
        return "AI_MOCK is set"
    if not (os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN")):
        return "no ANTHROPIC_API_KEY"
    return ""


def model_name() -> str:
    return os.environ.get("PDF_REVIEW_MODEL", "").strip() or os.environ.get("AI_MODEL", "").strip() or DEFAULT_MODEL


# ------------------------------------------------------------------ what Claude is shown
def _plain(s: str) -> str:
    return " ".join(html.unescape(re.sub(r"<[^>]+>", "", s or "")).split())


def _cut(s: str, n: int) -> str:
    return s if len(s) <= n else s[: n - 1] + "…"


def listing(blocks: list[dict[str, Any]], page_sizes: list[tuple[float, float]]) -> str:
    """The blocks as numbered lines, page by page (ids are positions in `blocks`)."""
    out: list[str] = []
    page = None
    for i, b in enumerate(blocks):
        t = b.get("type")
        if t == "pagebreak":
            continue
        if b.get("_page") != page:
            page = b.get("_page")
            out.append(f"\nPage {page + 1}" if isinstance(page, int) else "\nPage ?")
        if t == "heading":
            out.append(f"[{i}] heading (level {b.get('level', 1)}): {_cut(b.get('text', ''), 300)}")
        elif t == "paragraph":
            style = f" ({b['style']})" if b.get("style") else ""
            out.append(f"[{i}] paragraph{style}: {_cut(b.get('text') or _plain(b.get('html', '')), 400)}")
        elif t == "list":
            items = [_cut(_plain(x), 160) for x in b.get("items", [])]
            out.append(f"[{i}] list ({len(items)} items): " + " | ".join("• " + x for x in items[:12]) + (" | …" if len(items) > 12 else ""))
        elif t == "table":
            rows = b.get("rows") or []
            shown = " / ".join(" | ".join(_cut(" ".join(str(c).split()), 40) for c in r) for r in rows[:4])
            cap = f' "{_cut(b.get("caption", ""), 120)}"' if b.get("caption") else ""
            out.append(f"[{i}] table{cap} {len(rows)} rows x {max((len(r) for r in rows), default=0)} cols: {shown}" + (" / …" if len(rows) > 4 else ""))
        elif t == "image":
            where = ""
            r = b.get("_rect")
            if r and isinstance(page, int) and page < len(page_sizes):
                w, h = page_sizes[page]
                where = f" at {round(100 * r[0] / w)}%-{round(100 * r[2] / w)}% across, {round(100 * r[1] / h)}%-{round(100 * r[3] / h)}% down the page"
            cap = f' "{_cut(b.get("caption", ""), 120)}"' if b.get("caption") else ""
            out.append(f"[{i}] figure (picture){cap}{where}")
        else:
            out.append(f"[{i}] {t}")
    return "\n".join(out).strip()


# ------------------------------------------------------------------ Claude
def ask(path: Path, text: str) -> dict[str, Any]:
    import anthropic

    try:
        import truststore  # type: ignore  (TLS-inspecting corporate proxies)

        truststore.inject_into_ssl()
    except Exception:
        pass
    data = base64.standard_b64encode(Path(path).read_bytes()).decode("ascii")
    client = anthropic.Anthropic(timeout=900, max_retries=2)
    with client.beta.messages.stream(
        model=model_name(),
        max_tokens=32000,
        betas=[FALLBACK_BETA],
        fallbacks="default",  # a safety decline is retried on a fallback model
        output_config={"effort": os.environ.get("PDF_REVIEW_EFFORT", "medium").strip() or "medium",
                       "format": {"type": "json_schema", "schema": SCHEMA}},
        messages=[{"role": "user", "content": [
            {"type": "document", "source": {"type": "base64", "media_type": "application/pdf", "data": data}},
            {"type": "text", "text": PROMPT + "\n\nBlocks:\n" + text},
        ]}],
    ) as stream:
        msg = stream.get_final_message()
    if msg.stop_reason == "refusal":
        raise RuntimeError("Claude declined to review the PDF")
    if msg.stop_reason == "max_tokens":
        raise RuntimeError("the review did not fit in one answer")
    raw = next((b.text for b in msg.content if getattr(b, "type", "") == "text"), "")
    out = json.loads(raw)
    if not isinstance(out, dict):
        raise RuntimeError("the review is not a JSON object")
    return out


# ------------------------------------------------------------------ applying the corrections
NUM = re.compile(r"\d[\d,.]*\d|\d")
WORD = re.compile(r"[A-Za-z]{3,}")


def _squash(s: str) -> str:
    return re.sub(r"[\s,]", "", s or "").lower()


def table_ok(rows: list[list[str]], old_rows: list[list[str]], page_text: str) -> bool:
    """A corrected table is taken only when it is printed on the page: every figure in it (and
    nearly every word) appears in the page's text, and it keeps nearly all the old cells."""
    if not rows or len(rows) < 2 or max(len(r) for r in rows) < 2:
        return False
    flat = _squash(page_text)
    for cell in (c for r in rows for c in r):
        for n in NUM.findall(cell):
            if _squash(n).rstrip(".") not in flat:
                return False
    words = [w.lower() for r in rows for c in r for w in WORD.findall(c)]
    lower = page_text.lower()
    if words and sum(1 for w in words if w in lower) < 0.9 * len(words):
        return False
    if CJK.search("".join(c for r in rows for c in r)):
        cjk = [ch for r in rows for c in r for ch in c if CJK.match(ch)]
        if sum(1 for ch in cjk if ch in page_text) < 0.95 * len(cjk):
            return False
    old = sum(1 for r in old_rows for c in r if str(c).strip())
    new = sum(1 for r in rows for c in r if str(c).strip())
    return new >= 0.8 * old


FURNITURE_RE = re.compile(r"^(page\s*)?\d{1,3}(\s*(/|of)\s*\d{1,3})?$|confidential|for (existing )?investors? use only|not for (use|distribution)|"
                          r"all rights reserved|©|copyright|仅供|保密", re.I)


def _block_text(b: dict[str, Any]) -> str:
    if b.get("type") == "list":
        return " ".join(_plain(x) for x in b.get("items", []))
    return b.get("text") or _plain(b.get("html", ""))


def _furniture_guard(blocks: list[dict[str, Any]], page_sizes: list[tuple[float, float]]) -> Callable[[dict[str, Any]], bool]:
    """Whether Claude may drop a block. Only page furniture goes, never content: text that recurs
    on another page at the top or bottom edge (a running header the repeat test missed), a page number or confidentiality
    line, text already shown in a table of the same page, or a small picture (a logo). A chart or
    a figure, a statement read as loose lines, a key figure: all stay."""
    shape = lambda t: re.sub(r"\d+", "#", " ".join(t.lower().split()))  # noqa: E731
    pages_of: dict[str, set] = {}
    cells: dict[Any, str] = {}
    for b in blocks:
        if b.get("type") == "table":
            cells[b.get("_page")] = cells.get(b.get("_page"), "") + " " + " ".join(" ".join(str(c).split()) for r in b.get("rows") or [] for c in r)
        elif b.get("type") in ("paragraph", "heading", "list"):
            pages_of.setdefault(shape(_block_text(b)), set()).add(b.get("_page"))

    def ok(b: dict[str, Any]) -> bool:
        if b.get("type") == "image":
            r, p = b.get("_rect"), b.get("_page")
            if not r or not isinstance(p, int) or p >= len(page_sizes):
                return False
            w, h = page_sizes[p]
            return (r[2] - r[0]) * (r[3] - r[1]) < 0.04 * w * h
        text = " ".join(_block_text(b).split())
        if not text:
            return True
        if len(text) <= 300 and FURNITURE_RE.search(text):
            return True
        y = b.get("_y")
        edge = bool(y) and (y[0] < 0.07 * y[1] or y[0] > 0.93 * y[1])  # a running header or footer sits at the edge
        if edge and len(text) <= 160 and len(pages_of.get(shape(text), ())) >= 2:
            return True
        return len(text) >= 2 and text in cells.get(b.get("_page"), "")
    return ok


def _joiner(a: str, b: str) -> str:
    return "" if (a and b and (CJK.match(a[-1]) or CJK.match(b[0]))) else " "


def apply(blocks: list[dict[str, Any]], review: dict[str, Any], page_text: Callable[[int], str],
          to_picture: Callable[[int, list[float]], str | None],
          page_sizes: list[tuple[float, float]] | None = None) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """The blocks with Claude's corrections applied (pagebreaks stay where they were)."""
    n = len(blocks)
    may_drop = _furniture_guard(blocks, page_sizes or [])
    counts: dict[str, int] = {}
    changes: dict[int, dict[str, Any]] = {}
    for c in review.get("changes") or []:
        if isinstance(c, dict) and isinstance(c.get("id"), int) and 0 <= c["id"] < n and c.get("action") in ACTIONS:
            changes[c["id"]] = c

    # reading order, page by page: only a complete permutation of the page's blocks is taken
    pages: dict[int, list[int]] = {}
    for i, b in enumerate(blocks):
        if b.get("type") != "pagebreak" and isinstance(b.get("_page"), int):
            pages.setdefault(b["_page"], []).append(i)
    order: dict[int, list[int]] = {}
    for o in review.get("order") or []:
        if not isinstance(o, dict) or not isinstance(o.get("page"), int):
            continue
        p = o["page"] - 1
        ids = [x for x in o.get("ids") or [] if isinstance(x, int)]
        if p in pages and sorted(ids) == sorted(pages[p]) and ids != pages[p]:
            order[p] = ids
            counts["reordered pages"] = counts.get("reordered pages", 0) + 1
    seq: list[int] = []
    done_pages: set[int] = set()
    for i, b in enumerate(blocks):
        p = b.get("_page")
        if b.get("type") != "pagebreak" and p in order:
            if p not in done_pages:
                seq.extend(order[p])
                done_pages.add(p)
            continue
        seq.append(i)

    # captions first: the paragraph moves into its figure or table
    gone: set[int] = set()
    for i, c in changes.items():
        if c["action"] != "caption":
            continue
        b, of = blocks[i], c.get("of")
        if b.get("type") != "paragraph" or not isinstance(of, int) or not (0 <= of < n):
            continue
        target = blocks[of]
        if target.get("type") not in ("image", "table") or target.get("_page") != b.get("_page"):
            continue
        if not target.get("caption"):
            target["caption"] = b.get("text") or _plain(b.get("html", ""))
        gone.add(i)
        counts["captions"] = counts.get("captions", 0) + 1

    out: list[dict[str, Any]] = []
    for i in seq:
        b = blocks[i]
        if i in gone:
            continue
        c = changes.get(i)
        act = c["action"] if c else ""
        t = b.get("type")
        if act == "drop" and t in ("paragraph", "heading", "list", "image"):
            if may_drop(b):
                counts["dropped"] = counts.get("dropped", 0) + 1
                continue
            counts["drops refused"] = counts.get("drops refused", 0) + 1
        if act == "heading" and t in ("paragraph", "list", "heading"):
            if t == "paragraph":
                text = b.get("text") or _plain(b.get("html", ""))
            elif t == "list":
                text = _plain(b["items"][0]) if len(b.get("items", [])) == 1 else ""
            else:
                text = b.get("text", "")
            if text and len(text) <= 250:
                level = min(3, max(1, int(c.get("level") or 2)))
                if t != "heading" or b.get("level") != level:
                    counts["headings"] = counts.get("headings", 0) + 1
                b = {"type": "heading", "level": level, "text": text, "_page": b.get("_page")}
        elif act == "paragraph" and t == "heading":
            text = b.get("text", "")
            b = {"type": "paragraph", "html": html.escape(text), "text": text, "style": None, "_page": b.get("_page")}
            counts["headings undone"] = counts.get("headings undone", 0) + 1
        elif act == "list_item" and t == "paragraph":
            item = b.get("html") or html.escape(b.get("text", ""))
            prev = out[-1] if out else None
            if prev and prev.get("type") == "list" and not prev.get("ordered") and prev.get("_page") == b.get("_page"):
                prev["items"].append(item)
            else:
                out.append({"type": "list", "ordered": False, "items": [item], "_page": b.get("_page")})
            counts["list items"] = counts.get("list items", 0) + 1
            continue
        elif act == "join" and t in ("paragraph", "heading", "list") and any(x.get("type") != "pagebreak" for x in out):
            # the text block before it, across a page break (the break stays where it is); a
            # "heading" joined to a paragraph is a label read as a title (a key figure's caption)
            prev = next(x for x in reversed(out) if x.get("type") != "pagebreak")
            if t == "heading":
                b = {"type": "paragraph", "html": html.escape(b.get("text", "")), "text": b.get("text", ""), "style": None, "_page": b.get("_page")}
                t = "paragraph"
            text = (b.get("text") or _plain(b.get("html", ""))) if t == "paragraph" else ""
            part = (b.get("html") or html.escape(text)) if t == "paragraph" else ""
            if prev.get("type") == "paragraph" and t == "paragraph" and prev.get("style") == b.get("style"):
                j = _joiner(prev.get("text", ""), text)
                prev["text"] = (prev.get("text", "") + j + text).strip()
                prev["html"] = (prev.get("html", "") + j + part).strip()
                counts["joined"] = counts.get("joined", 0) + 1
                continue
            if prev.get("type") == "list" and t == "paragraph" and prev.get("items"):
                prev["items"][-1] = prev["items"][-1] + _joiner(_plain(prev["items"][-1]), text) + part
                counts["joined"] = counts.get("joined", 0) + 1
                continue
            if prev.get("type") == "list" and t == "list" and prev.get("ordered") == b.get("ordered"):
                prev["items"].extend(b.get("items", []))
                counts["joined"] = counts.get("joined", 0) + 1
                continue
        elif act == "table" and t == "table":
            rows = [[str(x) for x in r] for r in (c.get("rows") or []) if isinstance(r, list)]
            width = max((len(r) for r in rows), default=0)
            rows = [r + [""] * (width - len(r)) for r in rows]
            if table_ok(rows, b.get("rows") or [], page_text(b.get("_page", 0))):
                b = dict(b, rows=rows)
                b.pop("src", None)
                counts["tables fixed"] = counts.get("tables fixed", 0) + 1
            else:
                counts["tables not taken"] = counts.get("tables not taken", 0) + 1
        elif act == "figure" and t == "table" and b.get("_rect"):
            name = to_picture(b.get("_page", 0), b["_rect"])
            if name:
                r = b["_rect"]
                b = {"type": "image", "src": name, "caption": b.get("caption", ""), "exhibit": None, "note": "",
                     "width": r[2] - r[0], "height": r[3] - r[1], "_page": b.get("_page"), "_rect": r}
                counts["tables to pictures"] = counts.get("tables to pictures", 0) + 1
        out.append(b)
    return out, counts


def review(path: Path, blocks: list[dict[str, Any]], page_sizes: list[tuple[float, float]], page_text: Callable[[int], str],
           to_picture: Callable[[int, list[float]], str | None]) -> tuple[list[dict[str, Any]], str]:
    """(blocks, how they were reviewed). Any failure keeps PyMuPDF's blocks."""
    why = enabled()
    if why:
        return blocks, "rules only (" + why + ")"
    if len(page_sizes) > MAX_PAGES:
        return blocks, f"rules only ({len(page_sizes)} pages; Claude reviews up to {MAX_PAGES})"
    if Path(path).stat().st_size > MAX_BYTES:
        return blocks, "rules only (file over 22 MB)"
    if not any(b.get("type") != "pagebreak" for b in blocks):
        return blocks, "rules only (nothing read)"
    try:
        answer = ask(path, listing(blocks, page_sizes))
        out, counts = apply(blocks, answer, page_text, to_picture, page_sizes)
    except Exception as exc:
        print(f"pdf review: kept the rule-based reading: {exc}", file=sys.stderr)
        return blocks, f"rules only (review failed: {str(exc)[:200]})"
    done = ", ".join(f"{v} {k}" for k, v in counts.items()) or "no changes"
    return out, f"{model_name()} ({done})"
