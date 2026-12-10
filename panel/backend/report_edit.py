"""A report's content as edited by a person on the page (the reader's editing mode).

The page sends the whole list of blocks after the edit: text typed over, blocks added, moved and
deleted, table rows and columns added or removed, pictures inserted. This module checks every
block against the shapes the parsers write (parsers/*.py), keeps only plain formatting in the
paragraph HTML, numbers the exhibits again, redraws the zoom picture of every generated table, and
refreshes what meta.json derives from the content (contents, summary, counts).

Used by the server (PUT /api/reports/{id}/content) and by the GitHub Pages build
(build_static.py, op "update_content"), so both give the same result.
"""
from __future__ import annotations

import copy
import html
import json
import re
from html.parser import HTMLParser
from pathlib import Path
from typing import Any, Callable

from parsers.common import build_exhibits

MAX_BLOCKS = 5000
MAX_TEXT = 20000
MAX_CELL = 2000
MAX_ROWS, MAX_COLS = 400, 40
IMAGE_NAME_RE = re.compile(r"^[A-Za-z0-9_.\-]+$")
PARAGRAPH_STYLES = {None, "note", "caption", "lede"}

# the formatting a paragraph or list item may keep; every other tag is dropped (its text stays)
ALLOWED_TAGS = {"b", "strong", "i", "em", "u", "s", "sup", "sub", "br", "a", "mark", "span", "small", "code"}
VOID_TAGS = {"br"}


class EditError(ValueError):
    """The edit cannot be saved as sent (the page shows the message)."""


class _Sanitizer(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []
        self.open: list[str] = []

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if tag in ("div", "p") and self.out:  # a new line typed in the editor arrives as a div or p
            self.out.append("<br>")
            return
        if tag not in ALLOWED_TAGS:
            return
        if tag in VOID_TAGS:
            self.out.append(f"<{tag}>")
            return
        extra = ""
        if tag == "a":
            href = dict(attrs).get("href") or ""
            if re.match(r"^(https?:|mailto:|#)", href.strip(), re.I):
                extra = f' href="{html.escape(href.strip(), quote=True)}" target="_blank" rel="noopener"'
        self.out.append(f"<{tag}{extra}>")
        self.open.append(tag)

    def handle_startendtag(self, tag, attrs):
        if tag.lower() == "br":
            self.out.append("<br>")

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag in self.open:
            while self.open:
                t = self.open.pop()
                self.out.append(f"</{t}>")
                if t == tag:
                    break

    def handle_data(self, data):
        self.out.append(html.escape(data, quote=False))

    def result(self) -> str:
        while self.open:
            self.out.append(f"</{self.open.pop()}>")
        s = "".join(self.out)
        s = re.sub(r"^(?:\s*<br>)+|(?:<br>\s*)+$", "", s)
        return s.strip()


def clean_html(value: Any) -> str:
    p = _Sanitizer()
    p.feed(str(value or "")[:MAX_TEXT * 2])
    p.close()
    return p.result()


def html_text(value: str) -> str:
    """The plain text of cleaned HTML (what search, the contents and translation read)."""
    s = re.sub(r"<br\s*/?>", "\n", value or "")
    s = re.sub(r"<[^>]+>", "", s)
    return html.unescape(s).strip()


def _text(value: Any, limit: int = MAX_TEXT, lines: bool = False) -> str:
    s = str(value if value is not None else "")
    s = s.replace("\r\n", "\n").replace("\r", "\n")
    s = "\n".join(re.sub(r"[ \t ]+", " ", ln).strip() for ln in s.split("\n")) if lines else re.sub(r"\s+", " ", s).strip()
    return s.strip()[:limit]


def _num(value: Any) -> float | None:
    try:
        v = float(value)
    except (TypeError, ValueError):
        return None
    return v if v == v and 0 < v < 100000 else None


def _same_numbers(v: Any) -> Any:
    """322.0 and 322 alike: a browser sends whole numbers back without the .0."""
    if isinstance(v, float) and v.is_integer():
        return int(v)
    if isinstance(v, dict):
        return {k: _same_numbers(x) for k, x in v.items()}
    if isinstance(v, list):
        return [_same_numbers(x) for x in v]
    return v


def _key(b: dict[str, Any]) -> str:
    """A block without what is numbered again on every save (exhibit number, anchor, generated table picture)."""
    x = {k: v for k, v in b.items() if k not in ("exhibit", "anchor")}
    if str(x.get("src") or "").startswith("tbl_"):
        x.pop("src")
    return json.dumps(_same_numbers(x), sort_keys=True, ensure_ascii=False)


def saved_blocks(blocks: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Every block of the saved report (layouts' blocks included) by its _key."""
    flat: list[dict[str, Any]] = []
    _flat(blocks, flat)
    out = {}
    for b in flat:
        if b.get("type") != "layout":
            x = dict(b)  # exhibit and anchor keep their place; build_exhibits numbers them again
            if str(x.get("src") or "").startswith("tbl_"):
                x["src"] = None  # drawn again under the table's new number (the key's place stays)
            out.setdefault(_key(b), x)
    return out


def clean_blocks(blocks: Any, images: set[str], depth: int = 0, counter: list[int] | None = None,
                 known: dict[str, dict[str, Any]] | None = None) -> list[dict[str, Any]]:
    """The blocks as the parsers write them; anything empty or unknown is left out. A block that
    arrives exactly as it was saved (known) is kept as it was: an edit elsewhere never alters it."""
    if not isinstance(blocks, list):
        raise EditError("the report content is not a list of blocks")
    counter = counter if counter is not None else [0]
    known = known or {}
    out: list[dict[str, Any]] = []
    for b in blocks:
        counter[0] += 1
        if counter[0] > MAX_BLOCKS:
            raise EditError(f"a report can hold at most {MAX_BLOCKS} blocks")
        if not isinstance(b, dict):
            continue
        kind = b.get("type")
        if kind != "layout" and kind in ("heading", "paragraph", "list", "callout", "pagebreak", "image", "table"):
            try:
                k = _key(b)
            except (TypeError, ValueError):
                k = ""
            if k in known:
                keep = copy.deepcopy(known[k])
                if keep.get("type") != "image" or keep.get("unsupported") or keep.get("src") in images:
                    out.append(keep)
                    continue
        if kind == "heading":
            text = _text(b.get("text"), 500)
            if text:
                level = b.get("level") if b.get("level") in (1, 2, 3) else 2
                out.append({"type": "heading", "level": level, "text": text})
        elif kind == "paragraph":
            body = clean_html(b.get("html") if b.get("html") is not None else html.escape(str(b.get("text") or "")))
            text = html_text(body)
            if text:
                style = b.get("style") if b.get("style") in PARAGRAPH_STYLES else None
                out.append({"type": "paragraph", "html": body, "text": text, "style": style})
        elif kind == "list":
            items = [clean_html(it) for it in (b.get("items") or []) if isinstance(it, str)]
            items = [it for it in items if html_text(it)]
            if items:
                out.append({"type": "list", "items": items[:500], "ordered": bool(b.get("ordered"))})
        elif kind == "callout":
            text = _text(b.get("text"), MAX_TEXT, lines=True)
            if text:
                out.append({"type": "callout", "text": text})
        elif kind == "pagebreak":
            out.append({"type": "pagebreak"})
        elif kind == "image":
            src = str(b.get("src") or "")
            if not (IMAGE_NAME_RE.match(src) and src in images) and not b.get("unsupported"):
                continue  # a picture whose file is not in the report cannot be shown
            blk: dict[str, Any] = {"type": "image", "src": src, "caption": _text(b.get("caption"), 600), "note": _text(b.get("note"), 2000)}
            for k in ("width", "height"):
                v = _num(b.get(k))
                if v:
                    blk[k] = v
            for k in ("figure_kind",):
                if isinstance(b.get(k), str):
                    blk[k] = b[k]
            for k in ("slide", "unsupported"):
                if b.get(k):
                    blk[k] = True
            out.append(blk)
        elif kind == "table":
            rows_in = b.get("rows") or []
            if not isinstance(rows_in, list):
                continue
            rows = [[_text(c, MAX_CELL, lines=True) for c in (r if isinstance(r, list) else [])][:MAX_COLS] for r in rows_in[:MAX_ROWS]]
            rows = [r for r in rows if r]
            if not rows:
                continue
            width = max(len(r) for r in rows)
            rows = [r + [""] * (width - len(r)) for r in rows]
            blk = {"type": "table", "rows": rows, "header": b.get("header") is not False,
                   "caption": _text(b.get("caption"), 600), "note": _text(b.get("note"), 2000)}
            marks = []
            for m in b.get("marks") or []:
                if isinstance(m, list) and len(m) == 3 and all(isinstance(x, int) for x in m[:2]) and 0 <= m[0] < len(rows) and 0 <= m[1] < width and isinstance(m[2], str):
                    marks.append([m[0], m[1], m[2][:20]])
            if marks:
                blk["marks"] = marks
            src = str(b.get("src") or "")
            if src and IMAGE_NAME_RE.match(src) and src in images and not src.startswith("tbl_"):
                blk["src"] = src  # a table read from a picture keeps its crop
            out.append(blk)
        elif kind == "layout":
            if depth >= 2:
                continue
            cells = [clean_blocks(c, images, depth + 1, counter, known) for c in (b.get("cells") or []) if isinstance(c, list)]
            cells = [c for c in cells if c]
            if cells:  # the parsers' column count stays (a grid of 4 pictures in 2 columns)
                cols = b.get("cols") if isinstance(b.get("cols"), int) and 1 <= b.get("cols") <= 4 else min(len(cells), 4)
                out.append({"type": "layout", "cols": cols, "cells": cells})
    return out


def _flat(blocks: list[dict[str, Any]], out: list[dict[str, Any]]):
    for b in blocks:
        out.append(b)
        if b["type"] == "layout":
            for c in b["cells"]:
                _flat(c, out)


def apply(meta: dict[str, Any], old_content: dict[str, Any], blocks_in: Any, title: Any, images: set[str],
          render_table: Callable[[list[list[str]], str, bool, str], bool] | None, now: str) -> tuple[dict[str, Any], dict[str, Any]]:
    """The new meta and content of a report after an edit on the page.

    images        the file names in the report's images/ folder
    render_table  draws a table's zoom picture: (rows, caption, header, file name) -> drawn?
    """
    blocks = clean_blocks(blocks_in, images, known=saved_blocks(old_content.get("blocks") or []))
    if not blocks:
        raise EditError("the report would be empty; delete the report instead")
    exhibits = build_exhibits(blocks)
    flat: list[dict[str, Any]] = []
    _flat(blocks, flat)
    if render_table:
        by_n = {e["n"]: e for e in exhibits}
        for b in flat:
            if b["type"] == "table" and b.get("exhibit") and not b.get("src"):
                name = f"tbl_{b['exhibit']:03d}.png"
                try:
                    ok = render_table(b["rows"], b.get("caption") or "", b.get("header", True), name)
                except Exception:
                    ok = False
                if ok:
                    b["src"] = name
                    by_n[b["exhibit"]]["src"] = name
    for b in flat:
        if b["type"] == "table" and b.get("src", "") is None:
            b.pop("src")  # no picture could be drawn
    # the counts move by what the edit changed (the parsers count in their own way)
    old_flat: list[dict[str, Any]] = []
    _flat(old_content.get("blocks") or [], old_flat)
    before, after = _counts(old_content.get("blocks") or [], old_flat), _counts(blocks, flat)
    stats = dict(old_content.get("stats") or meta.get("stats") or {})
    for k in after:
        stats[k] = max(0, int(stats.get(k, before[k])) + after[k] - before[k]) if isinstance(stats.get(k, 0), (int, float)) else after[k]
    content = {"blocks": blocks, "exhibits": exhibits, "stats": stats}
    meta = dict(meta)
    t = _text(title, 300)
    if t:
        meta["title"] = t
    meta["stats"] = stats
    meta["exhibit_count"] = len(exhibits)
    meta["toc"] = [{"level": b["level"], "text": b["text"]} for b in blocks if b["type"] == "heading"][:60]  # as an upload writes them
    first = next((b["text"] for b in blocks if b["type"] == "paragraph" and len(b.get("text", "")) > 60), "")
    meta["summary"] = first[:220]
    meta["updated_at"] = now
    meta["edited_at"] = now
    return meta, content


def _counts(blocks: list[dict[str, Any]], flat: list[dict[str, Any]]) -> dict[str, int]:
    texts = [b.get("text", "") for b in flat if b["type"] in ("paragraph", "heading", "callout")]
    texts += [html_text(it) for b in flat if b["type"] == "list" for it in b["items"]]
    texts += [c for b in flat if b["type"] == "table" for r in b["rows"] for c in r]
    return {"blocks": len(blocks), "images": sum(1 for b in flat if b["type"] == "image"),
            "tables": sum(1 for b in flat if b["type"] == "table"), "chars": sum(len(x) for x in texts)}


def table_renderer(image_dir: Path) -> Callable[[list[list[str]], str, bool, str], bool]:
    from parsers.table_image import render_table_png

    def draw(rows, caption, header, name):
        image_dir.mkdir(parents=True, exist_ok=True)
        return bool(render_table_png(rows, image_dir / name, caption=caption, header=header))
    return draw
