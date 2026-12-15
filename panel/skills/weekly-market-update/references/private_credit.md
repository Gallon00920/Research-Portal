# Private Credit — section rule

> **Analysis-version note.** This registry defines WHERE to harvest facts in each report. Output-side wording below ("English bullets", "sit under the broker", bullet counts) describes the retired excerpt format — treat every target as a fact-harvest with per-fact source tags, read into the report body where it supports the week's theses, and write the deliverable per `output_format.md`.

Unlike Macro and Credit (which use a per-broker registry with fixed filename patterns and
fixed sections to pull), the Private Credit section uses **one generic, source-agnostic rule**
that applies to ANY private-credit report uploaded this week. Few reports — sometimes none —
are uploaded here each week; process whatever shows up.

The Private Credit section has **two parts**, each independent:
1. **Uploaded reports** — summarized per the per-report procedure below (run only on what was uploaded).
2. **Weekly news feed** — from the AID 信用新闻雷达 internal news tracker (see "Weekly news feed" below); it runs **every week regardless of uploads**.
Include whichever parts have content this week. **Omit the whole Private Credit section only if
BOTH parts are empty** (no PC report uploaded AND no qualifying news in the window).

Render exactly like the other sections: each source is a **first-level bullet** (its display
name), with the extracted **key bullets** as sub-bullets beneath it. Follow all the global
formatting rules in `SKILL.md` (English; key figures preserved; compact notation m/m, y/y,
q/q, bp, pp, +/−; no section-name sub-heading bullets inside a source).

## Per-report procedure

For each uploaded private-credit report, in order:

1. **Identify the source by the page-1 logo.** Recognize the firm from its **logo / wordmark
   at the top of page 1** — this is the primary signal here, because private-credit reports
   come from many issuers and their filenames are not predictable. Examples of logo cues:
   the **Goldman Sachs** stacked serif logotype, the **Morgan Stanley** stacked wordmark, the
   **J.P.Morgan** wordmark, the **Barclays** spread-eagle wordmark, or a specialist provider's
   logo (e.g. a direct-lending index / BDC-tracker / ratings-agency house style). The
   **display name** is that firm's short name (e.g. `GS`, `MS`, `JPM`, `Barclays`, or the
   provider's name). If the logo is missing or ambiguous, fall back to the page-1 title /
   issuer line; if it is still unclear which firm it is, surface it to the user and ask rather
   than guessing.

2. **Decide what to summarize — executive summary vs. whole report.** Check whether the report
   has an **executive summary**: a clearly labelled summary up front — e.g. a section or box
   titled **"Executive Summary"**, **"Summary"**, **"Key Takeaways"**, **"Highlights"**, or a
   boxed abstract on page 1.
   - **If it HAS one** → summarize **only that executive summary** into key bullets. Do not
     mine the body.
   - **If it does NOT** → read the **whole report** and summarize it into key bullets
     (judgment-based: capture the main findings/views and the key data; skip data-dump tables,
     methodology, and disclosures).

3. **Write the key bullets in the same style as Macro.** Use the **`text-summary` style from
   `macro.md`** (the "GS-style" bullets): **atomic English bullets, one idea per bullet**,
   each **clear and self-contained** (spelled out, not chained together with dashes/semicolons),
   preserving key figures and compact notation (m/m, y/y, q/q, bp, pp, +/−). Rewrite in your
   own words. **Let the count scale to how much you're summarizing**, exactly as in `macro.md`:
   a short executive summary → roughly **3–5** bullets (cf. Barclays' page-1 summary); a whole
   report → roughly **5–10** bullets (cf. GS's full section / JPM's whole-report judgment).
   Bullets sit directly under the source's display name. **Write the bullets in English** even
   if the report or the chat is in another language (per the output-language rule in `SKILL.md`).

## Weekly news feed — AID 信用新闻雷达

In addition to any uploaded reports, pull the week's private-credit news **every week,
regardless of uploads**, from the division's internal news tracker:

    AID 信用新闻雷达 | Junson Capital — http://10.50.0.197:8765/#/news

This replaces the old GitHub Pages copy (`gallon00920.github.io/Research-Portal` and
`…/Credit_bearing_news_updater`), which is no longer updated — do not use it.

**How to fetch.** The address is on the office network, so `WebFetch` and the cloud shell
cannot reach it. Use the **browser on the user's computer** (built-in browser):
1. Navigate to `http://10.50.0.197:8765/#/news`. The site is approved one action at a
   time — request access when the browser tool says it is not allowed yet, then retry.
2. The page is a single-page app; its data is in `data/news.json` on the same host. Read it
   with ONE in-page script rather than scraping the rendered list, e.g.
   `const d = await fetch('data/news.json').then(r => r.json())`. Shape:
   `d.dates["YYYY-MM-DD"].byGp["<GP name>"] = [{title, titleZh, summary, summaryZh, url, …}]`
   (`d.updatedAt` = last refresh). Filter to the window, de-duplicate by title, and return
   date | GP | title | summary in the same call.
3. If the tracker cannot be reached (computer offline, off the office network, access
   declined), fall back to a brief public web search (private credit / direct lending / BDC
   news, mainstream outlets) so the section isn't silently empty — and tell the user.

**Time window = the coverage week** (the Monday–Sunday week of the Week N folder, e.g.
11/23–11/29 for 202611 Week 5), so a report rerun later still matches its week. Check
`d.updatedAt` / the last date key covers the window; if the data stops short, say so.

**Triage.** Most items are noise (stock-price pages, Form 4 filings, analyst-rating
tickers, law-firm solicitations, fund fact pages) — drop them. Keep: fund-level liquidity
events (tenders, redemptions, LP secondaries/CFOs), large financings, lawsuits and
regulatory actions, ratings actions on funds we hold, strategy statements from managers.
Many items carry a **headline only** — state them at headline level and do not embellish;
tell the user which items rest on headlines alone.

**De-duplicate**: one event, one item, however many outlets covered it.

**How it enters the output (analysis version).** News items are **inputs to the Private
Credit analysis**, not a rendered bullet list:
- Weave market-level items into the section's theses with inline citations
  `（{Outlet} via AID Portal, {M/D}）`.
- **Always include a "监控名单事件" subsection** for funds the AID portfolio holds or tracks
  (Blue Owl/OTF, Pretium, Guggenheim, KKR/FSK, Apollo, Bain/BCSF, Neuberger, CIFC, PAG,
  etc.): one paragraph per manager with real events (bold topic sentence, events with
  citations, `——` implication for the position), then one closing paragraph for the
  remaining managers' routine items, naming those with nothing to follow up.
- Link back to last week's monitoring items where a story continues
  ("上周我们把…列为最需要升级关注的一项；本周…").

**Copyright (strict).** Paraphrase in your own words; at most one short quote (<15 words)
per source; never reproduce article paragraphs.

## Ordering & notes

- If more than one private-credit report is uploaded in a week, list the sources in the order
  uploaded (or grouped sensibly by firm); there is no fixed registry order for this section.
- Always ignore the per-recipient **"for the exclusive use of …" watermark** and the page
  header/footer; never reproduce them.
- This generic rule is the default. If a particular private-credit source later needs special
  handling (e.g. a specific index table/chart that should always be embedded as an `image`,
  or a fixed must-keep section), add a per-source override entry below using the registry-entry
  schema from `SKILL.md`, and it takes precedence over the generic rule for that source.

<!-- Per-source overrides (optional) go below, following the SKILL.md registry-entry schema. -->
