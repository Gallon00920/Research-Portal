---
name: "weekly-market-update"
description: "Produce the recurring Weekly Market Update Word doc (中文分析版) from the week's broker PDFs in the 05 Market Update Week N folder plus the AID 信用新闻雷达 news tracker — thesis-organized Chinese analysis with bold topic sentences, a key-highlight line per section, inline citations and Things We Should Know up front, built with build_docx.py."
---

# Weekly Market Update（中文分析版 · Week 4 template）

Produce the recurring weekly research update as a Word document in the **analysis format**
locked to `Weekly_Market_Update_202611_Week4.docx`: a synthesized **"Things We Should Know"**
block first, then **Macro / Credit / Private Credit** written as thesis-organized analysis.
Brokers appear only as cited sources — **never restate a report broker-by-broker**.
Everything is written in **Chinese，中英夹杂** (see Language).

> **Retired version note.** The per-broker excerpt version (broker bullet → excerpt
> sub-bullets, no citations, plain section names, fixed dashboard images) is retired — the
> team did not like it. Do not produce it unless the user explicitly asks for "摘录版".

The four things the team checks first:

1. **Every point opens with a bold topic sentence** — every body paragraph and every TWSK
   bullet.
2. **Every section heading carries a one-sentence key highlight** after a full-width colon
   (`2. Macro：数据越强、加息越稳，隐忧是 Q4 已在降速`). Keep it short enough to fit one line
   at 20 pt (about 22 Chinese characters after the section name).
3. **Every figure carries its source** as an inline gray-italic citation.

4. **Every report carries the USD credit spread table** as the first exhibit of the Credit
   section — see "Credit spread table (mandatory)" below.

`references/output_format.md` is the full spec of this format — read it before writing.

## Core design: full registry, partial upload

- **Registry (the full set).** Every broker ever configured lives in the per-section
  reference files under `references/`. It does not change week to week.
- **Runtime (the weekly subset).** Process only the files actually present this week. A
  configured-but-absent broker is simply omitted — no placeholder, no error.

The registry says **where to harvest facts** in each report. Its output-side wording
("English bullets", bullet counts, "sit under the broker") describes the retired excerpt
format — ignore that wording and write per `references/output_format.md`. For the analysis
version, **read beyond the page-1 summary**: go into the body of each report for the
numbers and arguments that support the week's theses.

## Weekly workflow

1. **Get the week's materials.** They normally live on the user's computer in
   `…\Alternative Investment Division - General\05 Market Update\<year>\<yyyymm>\Week N`.
   Request access to the `<yyyymm>` folder, list it, and stage the Week N PDFs into the
   workspace. (If the user uploads files or a `.zip` instead, inventory
   `/mnt/user-data/uploads/`; extract archives first.)
2. **Read last week's report** (`Weekly_Market_Update_<yyyymm>_Week{N-1}.docx`, in the
   `<yyyymm>` folder or attached). It is the template reference, and its figures are fair
   game for week-on-week comparisons ("上周 Barclays 的预测是…"), cited to the original
   broker report and date.
3. **Read the registry**: `references/macro.md`, `references/credit.md`,
   `references/private_credit.md`.
4. **Match each PDF to a registry entry** — by filename pattern, confirmed by the page-1
   title/logo. A report with **no registry entry** (annual outlooks, one-off specials, a new
   broker) is still used: place it by content, cite it by a short report name, and tell the
   user afterwards so it can be added to the registry. Check each report's **publication
   date** on page 1 — if one is not from this week (an older special sitting in the folder),
   still use it but say so in the text (`注：该报告发布于 10/27…`) and in the reply.
5. **Build a fact sheet.** Read each report (`pdftotext`; skip disclosures) and harvest
   facts with source + date. Ignore per-recipient watermarks / "for the exclusive use of …"
   footers everywhere.
6. **Fetch the Private Credit news** from the AID 信用新闻雷达 per
   `references/private_credit.md` (internal address, reached through the browser on the
   user's computer; window = the coverage week).
7. **Write the analysis** per `references/output_format.md`: 3–5 thesis subsections per
   section; each paragraph = **bold topic sentence** + facts with citations + `——` +
   interpretation. Cross-broker disagreements are first-class content.
8. **Add the credit spread table** (mandatory — see the section below), then
   **pick 3–5 charts** that evidence the week's theses (registry `image` targets are
   candidates, not a fixed list). Crop with `pdftoppm -r 200` + pdfplumber bounds; keep the
   left crop edge right of any watermark. Look at the crops before embedding.
9. **Write "Things We Should Know" LAST, place it FIRST.** 5–6 numbered bullets, each: bold
   topic sentence, key numbers with citations, `——` so-what, and a pointer `（详见 2.1、3.2）`.
   No number may appear in TWSK that is not also in the body.
10. **Build the .docx** with `scripts/build_docx.py`, render it once (e.g. `soffice
    --headless --convert-to pdf`) and look at the pages, then **save it into the Week N
    folder** on the user's computer and send it in the chat. Do not overwrite a report a
    colleague produced elsewhere.
11. **Report back** briefly: what was produced, plus anything the user should check —
    reports not from this week, unregistered reports, news items resting on headlines only,
    figures carried from last week.

## Running from attached files (Claude API, the AID research panel)

When the skill runs without the user's computer (the week's files are attached to the request
or uploaded into the container, as the research panel's "Generate with AI" does; there is no
Week N folder, no browser and nobody to ask), the workflow above changes as follows:

- **Materials (step 1).** The attached files are the week's set; do not ask for folder access.
  File names may be shortened and archives arrive unpacked: match by content (page-1 title,
  logo, date) when the name does not settle it. The week (`YYYYMM WeekN`) is the one the run's
  instructions give.
- **Last week's report (step 2).** It is attached as `last_week_*.docx` when the panel has
  one. Use it for week-on-week comparisons and continuing monitoring items. When it is not
  attached, write without "上周…" comparisons; never invent last week's figures.
- **News (step 6).** The tracker cannot be reached from here. Its items for the coverage week
  are attached as `aid_news_radar_<from>_<to>.json`:
  `{"window": {"from", "to"}, "updatedAt", "lastDate", "items": [{"date", "gp", "title",
  "titleZh", "summary", "summaryZh", "source", "url"}]}`. Triage, de-duplicate and use them
  exactly as `references/private_credit.md` says (citations `（{source} via AID Portal, M/D）`).
  If `lastDate` is earlier than the window's end, the feed stops short: say so in the notes.
  If the file is missing or has no items, write the Private Credit section from the uploaded
  reports alone (omit it if there are none) and say so in the notes; do not make up news.
- **Tools.** If `pdftotext` / `pdftoppm` are not installed, read text and crop charts with
  whichever of pdfplumber or PyMuPDF imports (`page.to_image(resolution=200)`,
  `page.get_pixmap(dpi=200, clip=...)`). If `soffice` is missing, check the built file by
  reading it back with python-docx (heading order, every paragraph opening bold, every image
  followed by its caption) instead of rendering it.
- **Output (step 10).** Build with `scripts/build_docx.py` as always, and save the document
  where the run's instructions say (for example `/tmp/outputs/full_cn.docx`) under the name
  they give. Nothing is written to the Week N folder.
- **Reporting back (step 11).** Nobody reads a chat reply. Put the points the user should
  check (reports not from this week, unregistered reports, news resting on headlines only,
  figures carried from last week, which spread-table source was used, a feed that stops
  short) where the run's instructions ask for them.

The language rule does not change: the document is in Chinese，中英夹杂.

## Credit spread table (mandatory, every week)

The Credit section must always show a table of current USD credit spreads, placed right
after the first paragraph of subsection 3.1. It does **not** count toward the 3–5 thesis
charts. Work down this list and stop at the first source that exists this week:

1. **GS Global Credit Trader — performance table (preferred).** Section "Performance
   dashboard: Cash and synthetic markets", first figure ("Performance of USD and EUR
   markets"; the exhibit number drifts — Exhibit 6, 16, 17 …). It is there in normal issues
   and in "Data-only update" issues. Crop the **USD part only**: from the dark-blue header
   row down through the last `USD Macro indices` row (CDX HY); drop the exhibit title line
   and everything from `EUR Corporate bonds` down. On a 612×792 page this is roughly
   x 66–544, y 97–415 pt — confirm with pdfplumber (the header band sits just above the
   "Current* / Total return" text; the bottom edge is just above the "EUR Corporate bonds"
   line). Embed full width.
2. **Another broker's spread/performance table.** If there is no GS Credit Trader, crop the
   closest equivalent table from another report — e.g. the JPM Credit Strategy Weekly Update
   (HY / leveraged-loan spread, yield and return tables by rating), the MS US Credit
   Strategy Chartbook ("Performance Recap Across Asset Classes" / spreads-by-rating
   tables), a Barclays US Credit Alpha index table. Prefer the table that covers the most of
   IG, HY by rating, and leveraged loans; crop two and stack them if one covers IG and
   another HY/loans.
3. **Build the table from text (last resort).** Only if no report has a usable table:
   collect the spread / yield / return figures quoted in the week's reports and build a
   native table with `d.spread_table(...)` in the same layout as the GS one (groups: USD
   Corporate bonds → IG, AA, A, BBB, HY, BB, B, CCC; USD Leveraged Loans; USD Macro
   indices; columns: Spread, Yield, MTD, QTD, YTD, Spread change YTD). Leave a cell blank
   when no report gives the number — never estimate or carry a stale figure — and put the
   source of each row in the note line under the table.

**Caption** (same gray-italic style as chart captions): the headline levels, then the source —
`USD 现券与合成市场表现：IG 92bp / 6.01%、HY 340bp / 8.51%、LL 指数 451bp / 8.74%，CDX IG
59bp、CDX HY 361bp。资料来源：GS Global Credit Trader, 2026/12/3, Exhibit 16（USD 部分）`.
If the body text quotes spreads from a different index (e.g. JPM's HY index), say so in the
caption (`正文中 JPM 指数的 HY 利差为 374bp，指数不同`) so the two do not look inconsistent.
In the reply to the user, say which of the three sources was used.

## Document structure

```
Weekly Market Update        <tab>  {29 Nov, 2026}                    ← title line
{YYYYMM} Week {N} — Macro · Credit · Private Credit，中文分析版       ← subtitle
                                                                      (no meta line)
1. Things We Should Know
   {5–6 numbered bullets, bold topic sentence first}

2. Macro：{一句话 key highlight}
   2.1 {thesis title} … 2.4

3. Credit：{一句话 key highlight}
   3.1 … 3.4      (USD credit spread table after the first paragraph of 3.1)

4. Private Credit：{一句话 key highlight}
   4.1 … 4.2  + 监控名单事件 subsection
```

- **No meta line** under the subtitle (the gray `输入：…` line is retired). Call
  `Doc(..., meta="")` — the builder then adds nothing there.
- Subsection titles are thesis statements, not topic labels.
- Omit a whole section only if it has nothing this week; renumber accordingly.

## Title, date and filename

- Title line: `Weekly Market Update` + tab + coverage date (`29 Nov, 2026` style — the
  latest report's publication date).
- Subtitle: `{YYYYMM} Week {N} — Macro · Credit · Private Credit，中文分析版`.
- Week numbering: follow the user's Week N folder. (Natural Monday–Sunday weeks; Week 1 is
  the week containing the 1st of the month.)
- Filename: `Weekly_Market_Update_{YYYYMM}_Week{N}.docx` (underscores).

## Styling (navy house style)

All encoded in `scripts/build_docx.py` — do not freestyle. `d.h1`, `d.h2`, `d.body`,
`d.twsk`, `d.chart`; fonts Calibri Light + DengXian. Write paragraphs with the `seg()`
helper markup: `**bold topic sentence**`, `{{（Broker short name, M/D）}}` for citations.
Full-width charts are 7.0"; a single narrow chart looks better at ~5.4"
(`d.chart(path, caption, width_in=5.4)`).

## Language

The deliverable is in **Chinese，中英夹杂** throughout. Keep broker names, report names,
tickers, market terms and trade shorthand in English (e.g. "three-speed 市场",
"OW HY bonds vs loans"); figures keep compact notation (m/m, y/y, q/q, bp, pp, +/−). This
holds regardless of the chat language.

## Copyright

Paraphrase; at most one short quote (<15 words) per source; never reproduce report or
article paragraphs.
