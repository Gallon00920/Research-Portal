# Output format — 中文分析版 (the Chinese analysis version)

Complete spec of the deliverable. Modeled on the user's OTF Chinese quarterly report design
system and locked to the `Weekly_Market_Update_202611_Week4.docx` reference output. Read this
in full before writing; build the file with `scripts/build_docx.py`, which encodes every
style below.

## Document skeleton

```
Weekly Market Update        <tab>  {29 Nov, 2026}          ← title line
{YYYYMM} Week {N} — Macro · Credit · Private Credit，中文分析版   ← subtitle
                                                            (no meta line)
1. Things We Should Know
   {5–6 numbered takeaway bullets, each opening with a bold topic sentence}

2. Macro：{本周 key highlight 一句话}
   2.1 {thesis title} … 2.5 {thesis title}

3. Credit：{本周 key highlight 一句话}
   3.1 … 3.5

4. Private Credit：{本周 key highlight 一句话}
   4.1 … 4.4
```

- **No meta line.** The gray `输入：…` line that older outputs carried under the subtitle is
  retired (the Week 4 template has none). Pass `meta=""` to the builder.
- H1 sections are numbered `1.`–`4.`; H2 subsections `2.1`, `3.4`, etc.
- **Each sector H1 carries a one-sentence key highlight** after the full-width colon
  (e.g. "2. Macro：数据越强、加息越稳，隐忧是 Q4 已在降速"). It is **editorial and changes
  weekly** — the section's through-line in one line. Keep it to about 22 Chinese characters
  so the heading does not wrap. Subsection titles are likewise thesis statements, not topic
  labels ("就业的"统计重估"，比 CPI 更重要", not "US employment data").
- Subsection count flexes with the week's material (typically 3–5 per section). Omit a
  whole section only if there is genuinely nothing for it this week; renumber accordingly.

## Section content rules

**1. Things We Should Know** — written LAST, placed FIRST. 5–6 numbered bullets, each opening
with a **bold topic sentence** and forming a self-contained thesis a PM could act on
without reading the body: the claim, the key
number(s) with source, the "so what", and a pointer `（详见 2.4、3.2）` to the body
subsections that develop it. One bullet may span two sections' content. No bullet may
introduce a number that is not sourced somewhere.

**2. Macro / 3. Credit / 4. Private Credit** — thesis-organized analysis:
- Each H2 subsection = one thesis, developed in 1–3 justified paragraphs.
- **Never restate a report broker-by-broker.** Brokers enter only as cited sources:
  "Barclays 与 MS 的分歧在节奏不在方向（12月+1月 vs 12月+3月）".
- Cross-broker **disagreements are first-class content** — name who disagrees with whom,
  on what number, and what each side's being right would imply (cf. "3.3 GS 与 MS 的供给
  节奏分歧，是本周最有交易含义的分歧" in the reference output).
- Private Credit additionally covers: how the week's news feed items (from the AID
  信用新闻雷达 — see `private_credit.md`) bear on the AID portfolio, including a
  monitoring-events subsection when portfolio-relevant events occurred (lawsuits,
  settlements, manager news touching held funds), with the implication spelled out
  (e.g. "真正的风险不是赔付是 discovery").

## The sentence pattern (the house style)

Every analytical paragraph follows **fact + source + "——" + interpretation**:

- **Bold topic sentence (mandatory).** Every paragraph opens with a bold sentence (or
  clause) stating the conclusion: "**10 月 payrolls +165k 本身不算爆表，关键在修正：**".
- **Evidence with inline citations.** Facts and figures follow in regular text; **every
  number is immediately followed by its source** as a small gray-italic run:
  `9 月上修 +31k、8 月上修 +53k，3 个月均值从 51k 跳到 137k（GS Wrap-Up, 11/6）`.
  Citation form: `（{Broker short report name}, {M/D}）` — e.g. `（GS Wrap-Up, 11/6）`,
  `（Barclays US Outlook, 11/6）`, `（MS, 11/10）`, `（11/12 公布）` for public data dates; news items read
  `（Bloomberg via AID Portal, 11/24）`; figures carried from last week's report keep the
  original broker citation with "上周" in the sentence.
  Short report names, no full titles, no page numbers in body citations.
- **"——" interpretation.** The analysis follows a "——" dash: what the fact means, why it
  matters, what it changes. This is the author's voice — NOT paraphrased broker text.
- Interpretations/claims that merely restate a broker's view also carry that broker's
  citation; uncited sentences are by definition the author's own synthesis.

**Number sourcing is a hard rule: no figure appears anywhere in the document (including
Things We Should Know and chart captions) without an identifiable source.** If a fact's
source got lost during drafting, go back to the fact sheet; never leave it bare and never
guess.

## Credit spread table (mandatory)

Every report shows a table of current USD credit spreads right after the first paragraph of
subsection 3.1 — preferably the USD part of the GS Global Credit Trader performance table,
otherwise another broker's spread table, and only as a last resort a table built from
figures quoted in text. Source order, crop bounds and caption format are in `SKILL.md`
("Credit spread table"). It is in addition to the 3–5 thesis charts below.

## Charts

- 3–5 charts across the document, **chosen to evidence the week's theses** (not a fixed
  list). Registry `image` targets are candidates; override them if another exhibit better
  supports this week's argument.
- Crop from the broker PDF via `pdftoppm -r 200` + crop (vector charts; `pdfimages` won't
  work). Strip broker page furniture; keep the chart and its own axis labels/legend.
- Place the chart directly after the paragraph it evidences.
- **Caption** (below the image, gray italic): `{一句话描述}——{一句话解读}。资料来源：
  {Broker report full-ish name}, {YYYY/M/D}, {Exhibit/Figure ref}` — e.g.
  `指数几乎没动、concession 在陡升——供给压力显示在一级而非二级。资料来源：Barclays US
  Credit Alpha, 2026/11/6, Figures 1–2`. Captions DO carry the exhibit reference (body
  citations don't).

## Styling (encoded in scripts/build_docx.py — do not freestyle)

| Element | Spec |
|---|---|
| Page | US Letter; margins L/R 0.75", T/B 0.69" |
| Fonts | Latin **Calibri Light**, East Asian **DengXian (等线)** throughout |
| Title line | "Weekly Market Update" 26 pt bold #1C3660 + tab + date 11 pt #1C3660 |
| Subtitle | 12 pt #1C3660 |
| H1 | `{n}. {title}` 20 pt bold #1C3660, space before 28 pt / after 8 pt |
| H2 | `{n.n} {title}` 16 pt regular #001F5F, before 18 pt / after 6.5 pt |
| Body | 9 pt, justified, space after 6 pt; bold lead runs |
| Inline citation | 8.5 pt italic #5A6B7B |
| TWSK bullets | numbered list, justified, 9 pt, space after 5 pt |
| Chart caption | 8 pt italic #5A6B7B |

No decorative borders, no tables of contents, no headers/footers, no source/page tags
beyond the citation forms above.
