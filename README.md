# AID Research Panel

Live site: the GitHub Pages URL of the repository that hosts it (Settings → Pages),
or in public link https://gallon00920.github.io/Research-Portal/

Internal website that visualises AID quarterly research reports by sector.
Reports are uploaded as `.docx` or `.pdf`, parsed into structured content
(headings, paragraphs, lists, tables, figures) and displayed in a reader that
mirrors the AID Research Portal design. A portfolio fund's AID analysis tab
also takes pictures (`.png`, `.jpg`, `.webp`, `.gif`, `.bmp`), read like the
pages of a slide deck: Claude (vision) transcribes the text into headings,
paragraphs and lists, reads every table (and panel of key-figure tiles) into a
real table with its tinted and highlighted cells (the cropped picture stays as
its full-size view), and marks every chart and picture, which is cropped whole (`panel/backend/parsers/image_parser.py`). The crops
follow the picture's own blocks, found along its blank gutters (a framed panel
is opened up into its parts), so a rough box from Claude never cuts a figure
or takes a sliver of the next panel. Several pictures uploaded together (picked,
dropped or pasted with Ctrl+V, shown as numbered thumbnails) are one report,
one slide each in that order, kept as `source.zip`; the report's title is what
the slide titles share (e.g. "Progress 2Q26 更新"). It needs `ANTHROPIC_API_KEY`
on the server; without it (and on the static site's build) each picture is kept
whole as a slide.
A Macro / Market special topic takes the same pictures, and both it and the AID
analysis tab also take a PowerPoint deck (`.pptx`; `panel/backend/parsers/pptx_parser.py`).
The deck's own XML gives each slide's title, its text (as headings, paragraphs
and lists, read column by column on a card layout) and its tables (as real
tables). Charts, pictures and diagrams are cropped whole from the slide, which
is rendered to PDF by LibreOffice (`soffice`) or, on Windows, PowerPoint. Without
either, the deck's own pictures are used, and a chart becomes a table of its data.
An old `.ppt` needs one of the two converters (`PPTX_CONVERTER=none` turns
conversion off).
No database: every report lives as
files under `panel/data/reports/<id>/`. The same site also hosts the
**News tracker** and **Investment performance** (see below); the three features
live in `panel/`, `news/` and `factors/`, and only the shared page shell is in
`web/`.

## Run

```bash
panel\run.bat
```

or

```bash
python -m pip install -r panel/requirements.txt
python panel/backend/server.py
```

Then open <http://127.0.0.1:8765>. Python 3.10+ is required.

## Features

- Only **full reports in the current report language** are listed. The
  English / 简体中文 switch in the top bar changes the interface language
  only; the EN / 中文 switch next to **Upload report** on a report page
  changes the report language (remembered across pages). Summaries are
  never listed, but the Full / Summary switch beside it opens the summary of
  the same sector, quarter and language when one exists. All three are flip
  switches: a click always jumps to the other option.
- **Dashboard** (`#/`): a card per sector (code, latest quarter, coverage,
  quarters available) and a right-hand panel with the 6 most recently
  uploaded reports in the current language from any sector. **Upload
  report** sits beside the sector list (and in the crumb bar of every
  report page); the last card in the grid opens **Manage sectors**.
- **Sector** (`#/s/<sector>`): opens the most recently uploaded report of
  that sector in the current language straight away (no card grid). If none
  exists you get a notice with an upload button and, when available, a link
  to the other-language version.
- **One edition per sector, quarter, type and language.** Uploading a report
  for a combination that already exists replaces the old one (the upload
  toast says so). A sector's report count is the number of quarters it
  covers: the English and Chinese editions, and the full report and
  summary, of one quarter count once.
- **Report page** (`#/r/<id>`): breadcrumb, **year and quarter pickers** to
  jump to another edition of the same sector, title with period badge,
  keywords, a **sticky toolbar** (exhibits, copy link, download source,
  print, edit, delete, back to top) that stays visible while scrolling,
  contents rail with scroll-spy, article body, an exhibit index in the right
  panel, and the full **exhibit index** at the end of the article. The
  header bar hides while scrolling down and returns on scroll up. The page
  uses the full window width.
- The **Exhibits** button opens the first exhibit full-size in the lightbox;
  ← → or the on-screen arrows step through all of them. The lightbox zooms
  (wheel, +/−, double-click) and pans by dragging. Tables are rendered as
  HTML tables in the article and also as PNG images (`images/tbl_NNN.png`)
  so they open in the lightbox like figures.
- Theme (light / dark / system) and UI language (English / 简体中文) switches
  on every page; both are remembered in the browser.
- **Manage sectors** (dashboard, or the ✎ next to the sector name on a
  report page): add, edit (names, code, region, English and Chinese coverage
  keywords), reorder by dragging rows (this sets the order in the top bar
  and on the dashboard) or remove sectors. Sectors are stored in `data/sectors.json`
  and can also be edited by hand.
- **Portfolio management** (`#/portfolio`): the same dashboard, sector
  pages, reader, upload and manage dialog, for the portfolio funds (Dyal V,
  OTF, Oak Street, … HSBC RCF). The research sectors and the portfolio funds
  are "spaces" (the `SPACES` table in `panel/web/app.js`): every entry in
  `data/sectors.json` has a `space` field, `research` (the default when
  missing) or `portfolio`, and a report belongs to the space of its sector.
  Each dashboard lists and manages only its own space's sectors, and
  "Upload report" offers only them; the manage dialog adds new entries to
  the space it was opened from and leaves the other space's part of the
  file untouched. Reports are stored, parsed and built exactly as research
  reports. The dashboard lists every fund, grouped by strategy category,
  and each fund's page has two **sub-sector** tabs, AID analysis and
  Quarterly updates, above the reader: a tab opens the fund's newest report
  in that sub-sector (with the number of quarters it holds), or an empty
  reader with an upload button. A fund belongs to the space as a whole;
  it is the report that carries the sub-sector in its metadata
  (`section`, chosen in the upload dialog, which defaults to the tab on
  screen), and one edition per fund, sub-sector, quarter, type and
  language is kept. "Mark as exited" on a card moves the fund to the grey
  **Exited funds** section below the grid (`status: exited` in
  `data/sectors.json`); "Set active" on a grey card brings it back. A
  fund card opens the fund's AID analysis tab when it has a report there,
  else its Quarterly updates tab (`#/portfolio/s/<id>`); a tab is
  `#/portfolio/<section>/s/<id>`; report
  pages keep `#/r/<id>` in both spaces.
- **Macro / Market** (`#/macro`) works like Investment performance, for slide
  decks: see below.

## Fund Pitch

The "Fund Pitch" tab (基金推介), beside Macro / Market, opens the investor page of
the Fund Pitch site (https://gallon00920.github.io/fund-pitch/, repository
`Gallon00920/fund-pitch`) at `/fund-pitch/` on this server, behind the same
sign-in. Its "Research Portal" tab (AID 投研平台) leads back, and each side opens in
the language chosen on the other.

- **Always the same as github.io.** The server fetches the page, its scripts and
  its fund data (`data/funds.json`, where the Fund Pitch admins save new funds)
  live from that repository, keeping each file a minute
  (`FUNDPITCH_TTL`). So a fund saved on github.io appears here, on the VM too,
  within a few minutes, with nothing to pull or copy.
- **Investor page only.** `fundpitch/portal.html` is added to the page: no
  sign-in, no admin accounts, no Add Fund / edit / Mock Portfolio; admins keep
  working on github.io.
- **A copy in this repository.** `fundpitch/web/` holds the investor page's files.
  It is served only when GitHub cannot be reached (or with `FUNDPITCH_LIVE=0`).
  Refresh it with `python fundpitch/sync.py`. `FUNDPITCH_SOURCE` points
  elsewhere if the repository moves.
- The GitHub Pages copy of the portal links to github.io itself.

## Macro / Market

The "Macro / Market" tab (`#/macro/<topic>`) has three fixed topic tags under
the title: Macro Analysis (宏观分析), Weekly Updates (每周更新) and Special
Topics (专题研究). A click shows that topic's entries. Opening the Macro /
Market tab itself (`#/macro`) shows the latest macro analysis straight away
(a report in the reader, or a slide brief on its page), and its "Return"
leads to the Macro Analysis tiles. All three take documents: "Upload file" accepts a `.docx` or a
text-based `.pdf` with a date (Macro Analysis and Special Topics also take a
`.pptx` deck or pictures), and the file becomes an ordinary report of the
sector `macro_analysis`, `macro_weekly` or `macro_topics` (space `macro` in
`data/sectors.json`), parsed and stored exactly like a research report, with
the date in its metadata (`date`): one weekly update per date, while macro
analyses and special topics of one date are told apart by title (a re-upload
of the same one replaces it). Each tag lists its
reports latest first as boxed entries (date, title, source file), and each
opens in the report reader: contents on the left, the index of tables and
figures on the right; "Return" goes back to that tag. Weekly Updates also has
a week filter and "Generate with AI" (the weekly-market-update skill); the
other two have neither. On GitHub Pages the file goes through
`panel/incoming/` like any upload. Macro Analysis also lists the rate-hike
slide briefs (市场加息预期更新, `macro/data/rates/`, its date from the brief's
`date`, else its month); such an entry opens the brief's own page
(`#/macro/rates/<YYYY-MM>`, shown under the Macro Analysis tag) with its year
and month pickers and its "Upload slides" button. The rate-hike topic holds one
brief per month, rebuilt slide by slide from screenshots, with the same
logic as Investment performance.
You drop several slide images at once (PNG, JPEG or WebP; drag, choose or
paste), put them in reading order (arrows in the list), give the brief a
title and a month, and Claude reads each image in turn into one generic
shape: the slide title and subtitle, then blocks in reading order: charts
(a line or vertical-bar chart over categories with every printed value, or
horizontal bars with group headings and a coloured part per bar), tables
with the colour of each cell (positive, negative, warning, neutral),
bullet lists, call-outs, plain text and footnotes. The page draws them:
charts as SVG, tables with the toned cells, a slide index at the top, and
a link to the source image on every slide. An upload for a month that
already has a brief replaces it.

- `macro/scripts/extract_macro.py` holds the schema and prompt, parses the
  numbers (a part of a bar given as a percentage becomes its share), lists
  what did not add up as warnings, translates the labels and sentences into
  English like the factors script (`en` map in the brief; "Create English
  labels" on the local server for a brief that still shows Chinese), and
  writes `macro/data/<topic>/<YYYY-MM>.json` with the images in
  `macro/data/<topic>/<YYYY-MM>/<nn>.<ext>` and `macro/data/<topic>/index.json`
  (`topic` is `weekly` or `rates`; `macro/data/index.json` names the topics).
  `--topic` picks the topic on the command line (`rates` by default);
  `--from-raw pages.json` saves a hand-written transcription instead of
  calling Claude; `AI_MOCK=1` writes placeholder slides.
- **On GitHub Pages** the site commits the images to
  `macro/incoming/<topic>-<YYYY-MM>-<nn>.<ext>` plus `<topic>-<YYYY-MM>.meta.json`
  (the title; names without a topic prefix count as `rates`);
  `build-deploy.yml` runs the script with the `ANTHROPIC_API_KEY`
  secret and redeploys. **Locally** `POST /api/macro/upload` reads the
  slides at once (about a minute per slide). The data is served at
  `data/macro/…` in both modes and, like the factors data, is left out of
  an encrypted site.

The October 2026 brief in the repository (the rate-hike update: dot plot,
floating-rate share of the portfolio, the four impact groups and the
fund-by-fund table) was transcribed by hand from the four slides with
`--from-raw`; upload the slides again to have Claude read them.

## Every report in both languages

A report uploaded in one language gets a twin in the other (Chinese to English,
English to Chinese), translated by Claude in the background on the server
(`panel/backend/translate.py`) about 20 seconds after the upload. All its text is
sent in numbered batches: headings, paragraphs with their bold and italics,
list items, table cells, captions, the title and the keywords. Pictures and
charts stay as they are, and tables drawn as pictures are drawn again in the
new language. The twin is an ordinary report whose meta names its original
(`translated_from`). The reader says it is a translation and links to the
original, and the EN / 中文 switch flips between the two. Lists (dashboards, fund
pages, the Macro / Market tabs) show the edition in the interface language.

- An edition of the other language that is uploaded (or that a Skill writes)
  always wins: it replaces the translation, and a translation never replaces
  it. An AI generation job that writes both languages gets no translation.
- Deleting or re-uploading the original removes its translation; editing it
  (new title or keywords, a reparse, a change made in the chat) translates it
  again.
- A report from before this feature, or one whose translation failed, is
  translated when someone flips the EN / 中文 switch (about a minute), or from
  the shell: `python panel/backend/translate.py <report id> ...`.
- It needs `ANTHROPIC_API_KEY` on the server (`AI_MOCK=1` writes `[EN] …`
  placeholders). `AUTO_TRANSLATE=0` turns off the automatic step (the switch
  still works), and `TRANSLATE_DELAY` sets the wait in seconds. The GitHub
  Pages site does not translate.
- The rate-hike slide briefs carry their English in the brief itself (the `en`
  map that `extract_macro.py` writes); the October 2026 brief's was written by
  hand.

## AI: generating reports, and a chat that edits them

Both need the Python server (local or on a VM) with `ANTHROPIC_API_KEY`
set; the GitHub Pages site has no backend, so it shows neither. Code in
`panel/backend/ai_assist.py`; the model is `claude-opus-5-5` unless
`AI_MODEL` says otherwise. `AI_MOCK=1` runs both without the API
(placeholder documents, a chat that applies `replace N: …` commands) to try
the pipeline.

- **Generate with AI** is the second mode of the Research Panel's upload
  dialog, offered for sectors that have a Skill uploaded to the Claude API.
  `panel/data/ai_skills.json` maps a sector to its skill id (today
  `private_credit` → private-credit-quarterly-report, `software_otf` →
  otf-quarterly-report, `private_equity` → pe-quarterly-report, `aviation` →
  aircraft-quarterly-report and `macro_weekly` → weekly-market-update). The skills' sources are kept in
  `panel/skills/` (the four quarterly skills: OTF, private credit, PE,
  aircraft; plus the weekly update). Each skips a source that is missing
  and drops the exhibits and sections that depend on it from the report
  (renumbering the rest), and can run from attached files without the
  OneDrive research folder. `panel/backend/upload_skill.py <folder> --sector
  <id> [--update]` uploads one (with `--update` a registered sector's skill
  gets a new version under the same id; `--all` updates every quarterly
  skill for its sector), and the registered sector appears in "Generate
  with AI". A Skill run is one long request, so like the desktop app it uses
  server-side compaction (older context summarised past `AI_COMPACT_TRIGGER`,
  default 300,000 tokens) and clears old tool results (past `AI_CLEAR_TRIGGER`,
  default 150,000, keeping the last `AI_CLEAR_KEEP` = 6); the job log notes each
  compaction. The source files may come in compressed
  bundles (.zip, .7z, .rar, .tar / .tar.gz / .tgz / .tar.bz2 / .tar.xz, a
  single .gz / .bz2 / .xz), including bundles inside bundles: the server
  unpacks them (`panel/backend/archives.py`), keeps the source files and
  lists in the job log what it unpacked and left out. Nothing is written
  outside the job folder, the unpacked total is capped at 1 GB / 2,000 files,
  and a password-protected archive is reported. .7z and .rar are read with the
  7-Zip program (Program Files on Windows; `sudo apt install 7zip` on Ubuntu),
  or with `py7zr` / `rarfile` where those packages are installed (`py7zr` is
  in `panel/requirements.txt` for Python below 3.15, which it has no ready-built
  wheels for yet). The Macro / Market **Weekly Updates**
  tag uses this same dialog ("Upload file" opens it with its two modes): it
  asks for the date of the update instead of a quarter, and in "Generate
  with AI" Claude runs the weekly-market-update Skill on the week's broker
  reports and writes one English Word document, which is added under that
  date and saved to your folder. You choose the
  sector, quarter and the language of the full report, **drop the source
  files** (broker reports, fund materials, trackers) into the dialog or
  click to choose them, as for a manual upload, and pick the **folder on
  your computer** where the generated `.docx` files go ("Choose folder…"
  uses the browser's folder dialog, which Chrome and Edge offer on https or
  localhost; without it the files are downloaded instead). The server keeps
  the dropped files under `panel/data/ai_jobs/<job>/` (not committed),
  uploads them with the Files API, runs the Skill in Claude's
  code-execution container to write the full report (`full_en.docx` or
  `full_cn.docx`), then, in the same container, has Claude write the full
  report in the other language and an executive summary in both languages
  with Anthropic's docx Skill. The four documents are saved to your folder
  as `<sector>_<period>_<type>_<lang>.docx` and added to the panel exactly
  like hand uploads, replacing any earlier edition of that quarter. The
  Skills were written for an interactive session with a sign-off between
  their exhibit and writing phases; the prompt tells Claude to carry on
  through that gate and list its doubts in a "Notes for the reviewer"
  section at the end. A run takes several minutes; the dialog shows the
  progress log and can be closed meanwhile.
- **AI assistant** (the round AI button at the bottom right) is a chat
  about the report on screen. Claude gets the report's parsed content as
  numbered blocks and changes it through tools: replace a block, insert a
  paragraph / heading / list after a block, delete a block, change the title
  or keywords. Edits are written straight into the report's `content.json`
  and `meta.json` (contents rail, summary and `ai_edited_at` refreshed), so
  the page redraws at once; the source `.docx` is not rewritten, and
  figures cannot be redrawn (table cells and captions can be changed). Each
  report keeps its own conversation for the session.

## Parsing

- `panel/backend/parsers/docx_parser.py` walks the Word body in order: heading
  styles (English or Chinese style names) become headings, and so do
  manually formatted headings (bold, short, larger font) because the AID
  reports use the Normal style throughout. The masthead lines at the top
  ("JUNSON Capital Research", the title, "Coverage: …\tdate") are lifted
  into metadata, and the coverage line supplies the default keywords.
  Numbered or bulleted paragraphs (including literal "•" bullets) become
  lists, inline images are extracted to `images/`, data tables become row
  arrays, 1×2 tables holding figures become side-by-side layout blocks,
  and 1×1 tables become callouts. Paragraphs that look like captions
  ("Exhibit 3:", "图 3：", "Table 1", "表 2") are attached to the adjacent
  figure or table, and "Source:/Note:/资料来源：/注：" lines become notes.
  Exhibits keep the document's own labels ("Exhibit 12", "图3"); those
  without a caption borrow the nearest heading in the index.
- `panel/backend/parsers/pdf_parser.py` (PyMuPDF) handles the layouts fund
  quarterly updates come in: investor letters, portrait reports and slide
  decks. It drops running headers, footers, watermarks and page numbers (a
  line that recurs on at least half of the pages), reads text line by line
  so that large, bold, underlined and letter-style section titles become
  headings and wrapped headings are joined, keeps bullets together, takes
  tables from the ruled-line detection and reads each cell from the words
  inside it (a coloured band above a table becomes its caption, as does a
  short title line right above it), finds vector charts by clustering the
  drawings itself (donuts, stacked bars) and renders them with their labels
  to PNG, as it does for pasted images, and takes the title from the largest
  text on the first page. A page's structure is kept rather than reduced
  to text: a slide deck (landscape pages, such as an earnings presentation
  or a fund's quarterly slides) is kept as slides, where each slide's
  title becomes a heading and a slide that carries tables, charts, tiles of
  figures or a layout in columns is kept as one picture of its body between
  the title and the footer, so nothing drawn is lost or rewritten as text,
  while a slide of prose (a review, endnotes, disclosures) is read as text
  and the cover gives the title only; on any page, a boxed panel of figures
  (a strip of key-figure tiles, a sidebar of metrics) is kept as a picture
  too. A chart is never rewritten as a table: the
  ruled-line detection also returns bar charts (bar edges read as cell
  borders) and line charts (gridlines read as rules), so every candidate is
  tested first and a chart is cropped to a picture instead. Banded tables
  (shaded rows, no ruling lines) are read from their shading, with a dark
  title band as the caption; a table that cannot be read is shown as a
  picture. Slide panels and side bands (large filled rectangles) never join
  a chart, so a sidebar of key figures stays text. A figure comes out whole:
  chart regions that overlap or sit stacked are joined, the bitmaps that
  make up one picture (a donut drawn slice by slice, a wall of logos) are
  merged, and a chart's box never takes in the bold title of the next
  figure. Icons, logos, a banner repeated on most pages, text drawn as
  bitmaps and the decoration of a cover page (the first page, with hardly
  any text) are not exhibits. PDFs that place every
  word, or part of a word, on its own (Basepoint, Pretium decks) get their
  lines and paragraphs rebuilt from the fragment positions; a font whose
  advance widths differ from the glyphs drawn is corrected by a scale fitted
  across each row. The optional `pymupdf_layout` model is switched off: it
  costs seconds per page and reads pages differently from machines without
  it.
- **Claude reviews every PDF the rules read** (`panel/backend/parsers/pdf_review.py`,
  the hybrid reading). The PDF itself goes to Claude, which sees each page as
  text and as a picture, together with the numbered blocks PyMuPDF found.
  Claude answers with corrections only: which lines are headings (and their
  level) or not, a paragraph broken by a column or page break, bullets
  without bullet glyphs, a caption that belongs to a figure, page furniture
  to drop, the reading order of a two-column page, a table whose cells came
  out in the wrong rows (its rows as printed), and a "table" that is really a
  chart (cropped as a picture). The words and figures stay PyMuPDF's: Claude
  writes no new text, a corrected table is taken only when every figure in
  it is printed on that page and it keeps nearly all the cells, and a chart
  is never turned into a table. The report's stats say how it was read
  (`reviewed_by`). Without `ANTHROPIC_API_KEY`, with `AI_MOCK=1` or
  `PDF_REVIEW=0`, for a PDF over 22 MB or 100 pages (`PDF_REVIEW_MAX_PAGES`),
  or when the call fails, the rule-based reading is kept unchanged.
  `PDF_REVIEW_MODEL` (default `AI_MODEL`, then Claude Opus 5.5) and
  `PDF_REVIEW_EFFORT` (default `medium`) tune it. A reparse runs the review
  again.
- Every figure/table is numbered in document order; the list is returned as
  `exhibits` and drives the gallery, the side index and the index at the
  end of the article.
- Keywords come from the upload form, else from the document properties,
  else a simple frequency extraction.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/sectors` | sectors with report counts and periods |
| POST / PUT / DELETE | `/api/sectors[/{id}]` | manage sectors |
| PUT | `/api/sectors-order` | `{"order": [ids]}` sets the sector order |
| GET | `/api/reports?sector=&year=&quarter=&period_from=&period_to=&nature=&language=&q=` | report cards |
| GET | `/api/reports/recent?limit=6` | latest uploads |
| GET | `/api/reports/{id}` | metadata + parsed content |
| PUT / DELETE | `/api/reports/{id}` | edit metadata / remove |
| POST | `/api/reports/{id}/reparse` | re-run the parser on the stored source |
| GET | `/api/reports/{id}/images/{name}` | extracted figure |
| GET | `/api/reports/{id}/source` | original upload |
| POST | `/api/upload` | multipart: file, sector, year, quarter, nature, language, title, keywords |

## Hosting on GitHub (GitHub Pages + Actions)

GitHub is the host: the site is served by GitHub Pages and the Python
parser runs inside a GitHub Actions workflow
(`.github/workflows/build-deploy.yml`). The site is open: no password,
and every parsed report (metadata, content, images and the original file)
is committed to the repository in plain form under `panel/data/reports/`.

### One-time setup

1. Push the repository and let the workflow run once. The URL appears under
   **Settings → Pages** (`https://<owner>.github.io/<repository>/`).
   A private repository can use Pages only on GitHub Pro / Team /
   Enterprise; on a free account make the repository public.
2. Everyone who will **upload or edit** from the site needs a GitHub
   fine-grained personal access token limited to this repository with
   *Contents: Read and write* (GitHub → Settings → Developer settings →
   Personal access tokens → Fine-grained). The site asks for it the first
   time and keeps it in that browser only (top bar → **GitHub token**).
   Reading needs nothing.

### How changes flow

- **Upload** on the site commits the file to `panel/incoming/<id>.<ext>` plus
  a small sidecar with sector, quarter, language, title and keywords.
- **Edit / delete report** and **sector changes** commit small files to
  `panel/ops/` or `panel/data/sectors.json`.
- Every push runs the workflow: it parses new uploads, applies the ops,
  writes `panel/data/reports/<id>/` (meta, content, images, original),
  rebuilds `panel/data/index.json`, commits the result back with
  `[skip ci]`, and deploys the `site/` folder to Pages. Allow about two
  minutes, then refresh.
- `.\panel\publish.ps1` pushes reports that were parsed on a laptop with
  the local server.

### Password

The local server (`panel/backend/server.py`) asks for a shared password
on every visit: the built-in one is `JunsonAID!`, the `PANEL_PASSWORD`
environment variable replaces it, and `PANEL_PASSWORD=open` turns the
sign-in off for a laptop. The session cookie lasts 30 days.

**Sign-in history.** Every successful sign-in on the server adds a line to
`panel/data/logins/login_history.csv`: the time (server local time), the user
the company portal reports after the Microsoft sign-in (`user`), the email and
name when the portal's token carries them, and the method (`microsoft`, or
`password` for the shared password). The file is in `.gitignore`: it stays on
the machine that runs the server, is never committed or published, and
`git pull` leaves it alone. `LOGIN_LOG_DIR` puts it in another folder. A
session lasts 30 days, so a line is a sign-in, not a visit. The GitHub Pages
site has no sign-in and keeps no history.

For the GitHub Pages site, setting a `PANEL_PASSWORD` repository secret
switches the whole pipeline to encrypted files (AES-256-GCM, PBKDF2 key):
the site then asks for the password and decrypts in the browser, and
nothing readable is committed. Run `.\panel\publish.ps1` with the same
password afterwards.

### Local use

`python panel/backend/server.py` still works as before with the files in
`panel/data/reports/`.

## News tracker

The "News tracker" tab (`#/news`) is the AID Credit News Radar, merged into
this repository from `Credit_bearing_news_updater`. Everything it needs is
under `news/`:

- `news/scripts/update_news.py` fetches Google News / publisher feeds for the
  monitored institutions, classifies and scores each item with Claude (and
  optionally a ColBERT model), translates it, and appends it to
  `news/data/news.json`. `news/README.md` and `news/docs/news_methodology.md`
  describe the method; `news/config/news_sources.json` holds the sources,
  aliases and weights.
- `.github/workflows/update-news.yml` runs that script every two hours (or on
  demand with the "Refresh news" button in the tab), commits the new data and
  dispatches `build-deploy.yml` so GitHub Pages serves it. It needs two
  repository secrets: `ANTHROPIC_API_KEY` (required) and `HF_TOKEN`
  (optional, for the ColBERT model download).
- The page reads `data/news.json`: locally `panel/backend/server.py` serves
  `news/data/news.json` at that path, and `build_static.py` copies it into
  `site/data/` for the static site. Scores are fixed at retrieval; filters,
  weights and the summary run in the browser (`news/web/news.js`,
  `news/web/news.css`).

Run it locally with `python news/scripts/update_news.py --recent-days 3`
(`--dry-run` to preview). The "Refresh news" button behaves differently by
site: served by `panel/backend/server.py` it runs the updater on that
server (`POST /api/news/refresh`, today's news, one run at a time, status
at `GET /api/news/refresh`) and reloads the data when it finishes; on the
static site it dispatches the workflow and asks for a fine-grained token
with *Actions: read and write* on this repository, kept in the browser only.
On a server, a cron line such as
`7 */2 * * * cd /path/to/Research-Portal && .venv/bin/python news/scripts/update_news.py --recent-days 3`
gives the two-hourly refresh that the workflow provides on GitHub.

A server that makes its own news should keep it outside the git checkout:
set `NEWS_DATA_DIR` (for example `/home/aidroot/research-portal-data/news`)
for both the service and the cron job. The updater then writes `news.json`,
its semantic query cache, run lock and batch state there, and the server
serves that `news.json`; the first run seeds the folder from the repository's
copy. The repository's `news/data/news.json` is then never modified on the
server, so `git pull` never conflicts on it and GitHub's copy never replaces
the server's news. Unset, everything stays in `news/data/` as before (the
GitHub workflow and local runs).

The updater's Claude calls (classification, the relevance judge when ColBERT
is unavailable, translation) run in batch mode when `claude.batch` is true in
`news/config/news_sources.json`: every question about the fetched candidates
goes to the Message Batches API in one batch per stage, at half the price of
single requests. A batch usually finishes within the hour (24 hours at most),
so a run takes longer than in synchronous mode; `batchPollSeconds` and
`batchTimeoutMinutes` set the polling and the wait. A batch that is still
running when the wait ends is remembered in `news/data/.claude_batches.json`
and resumed by the next run with the same questions, and
`news/data/.update_news.lock` keeps two runs from overlapping (a cron tick
during a long run exits with "Another update_news.py run is in progress").
`CLAUDE_BATCH=0` or `1` in the environment overrides the setting for one run;
the GitHub workflow sets 0 so a runner never waits on a batch. The HyDE query
generation stays a single request (cached in `semantic_queries.json`).

## Investment performance

The "Investment performance" tab (`#/factors`, folder `factors/`, formerly "Fund key factors") is the home page: opening the
site shows the latest month, in Chinese unless the visitor switched the language (the Research Panel dashboard lives at
`#/research`). It shows three monthly sub-tabs, one month on screen at a time:

- **Fund performance**: the cash income table (现金收息, kind
  `performance`), drawn as a real table (sticky header, completion shading).
- **Annual budget** (年度预算, kind `yearplan`), right after Fund performance:
  one sheet per **year**, not per month (`#/factors/yearplan/<YYYY>`, stored
  as `factors/data/yearplan/<YYYY>.json`; the pickers and the upload ask for a
  year only). Claude reads every table of the uploaded sheet: the main budget
  table with its column groups (新增) and notes column, and the smaller tables
  beside or under it (项目退出, 预算, Equity / Asset). Each is drawn as a real
  table, and the cells filled with a colour on the sheet keep that colour. Each
  table is checked against its first total row, counting only the rows above
  it, or against the rows' average for an Average row. The summary rows under
  a total (考虑OTF退出) are left out of the check.
- **Budget completion**: the budget completion slide, drawn as real charts
  (budget against actual, stacked monthly parts, the slide's commentary).
- **Annual performance** (全年表现): the year's two tables for the month, one
  under the other: *Total return* (总体收益率, kind `returns`: years invested,
  cost, NAV, IRR, DPI) above *Calls & distributions* (Call款与派息, kind
  `calls`: amounts called, distributions, yields, with the slide's yield
  highlights). Each is its own monthly upload; a month shows the tables it
  has and an upload box for the other.

The address names the sub-tab: `#/factors/<tab>/<YYYY-MM>`.

Nothing is typed in by hand. You upload an **image** of the month's slide or
table (PNG, JPEG or WebP; drop, choose or paste a screenshot), pick the
sub-tab, the table (for Annual performance: total return or calls &
distributions), year and month it belongs to, and Claude reads the image
into data. The page then draws it. The year and month
pickers at the top choose which month of the table on screen is shown; an
upload for a month that already has that table replaces it. Each table keeps its own notes, source
image and date, stored under `factors/data/<kind>/<YYYY-MM>.json`.

- `factors/scripts/extract_factors.py` sends the image to the Claude API
  (`claude-opus-5-5` by default, `FACTORS_MODEL` to change it) with a fixed
  JSON shape, parses the numbers and checks the arithmetic: every amount
  column against the total row, every stacked bar against its parts. Anything
  that does not add up is saved as a warning and shown above the chart or
  table, together with a link to the uploaded image, so a misread figure is
  easy to spot. It writes `factors/data/<tab>/<YYYY-MM>.json`, keeps the
  image beside it, and rebuilds `factors/data/index.json`.
- **On GitHub Pages** the site commits the image to
  `factors/incoming/<tab>-<YYYY>-<MM>.<ext>`; `build-deploy.yml` runs the
  script, commits the data and redeploys (about three minutes). It needs the
  `ANTHROPIC_API_KEY` repository secret, the same one the news job uses.
  Without it the upload waits in `factors/incoming/`. An image Claude cannot
  read is moved to `factors/failed/` with the reason.
- **Locally** `POST /api/factors/upload` runs the same script at once; start
  the server with `ANTHROPIC_API_KEY` set and
  `pip install -r factors/requirements.txt`.
- The data is served at `data/factors/…` in both modes. It has no encrypted
  form: a site built with `PANEL_PASSWORD` leaves it out.

**Parts without a number.** A stacked bar can show a part that is labelled by
month and source but has no figure of its own, for example "同4月收息" (the
same as April). Claude is told to list such a part with an empty value, and
the script keeps it: its size is what is left of the bar after the numbered
parts, and it is marked `derived`. The stack then adds up, so no warning is
raised. On the page the part is drawn and labelled as on the slide, without
a number beside the bar; the tooltip and the numbers table give the derived
amount, marked "derived". If several parts of one bar lack a number, the
remainder is split equally and a warning says so. Parts are coloured by
month ("6月收息" and "6月流入" share June's colour). The colours are assigned
once for the whole month's report, so the same colour is the same month in
every chart of every panel, and one legend at the top of the page lists the
months. Beside a bar each part therefore shows only its figure, plus the
source word when the slide has one ("收息 78万"; "同4月收息" keeps its
wording); the month is told by the colour. The tooltip and the numbers table
keep the full labels. `extract_factors.py --recheck` re-runs these checks on
saved months.

**English version.** The slides are usually Chinese. Right after an image is
read, a second Claude call translates its labels and commentary (titles,
column headers, bar labels, legend entries, notes, footnotes) into English.
The translations are stored in the month's file as `en`, a map from the
original text to its English; the original is never changed. With the
interface in English the page shows the English, with it in Chinese the
original. Amounts printed in 万 are shown in millions in English (731万
becomes 7.31M), matching the translated unit in the panel title, and the
translator converts amounts inside sentences the same way. A translated
sentence is only accepted if its figures match the original: every
percentage must reappear, and every 万 amount must reappear divided by 100;
otherwise the original sentence is kept. If an answer leaves items out, they
are asked for once more. If the translation call fails, the
month is still saved in its original language and is translated on a later
run. `extract_factors.py --translate` translates every saved month that
still shows Chinese (the workflow does this on each run); on the local
server, a month without English shows a "Create English labels" link at the
bottom when the interface is in English.

**Wrong date.** If an image was uploaded under the wrong year or month, use
"Change date" at the bottom of that month's page: the data, its notes and
the image move to the date you pick. A month that already has data is only
overwritten if you tick "Replace". Locally it is applied at once
(`POST /api/factors/<tab>/<YYYY-MM>/move`); on GitHub Pages the page commits
`factors/incoming/<tab>-<YYYY>-<MM>.move.json` and the workflow applies it,
before reading any new image. From a terminal:
`extract_factors.py --move-to 2026-09 --tab performance --year 2026 --month 8`.

**Hidden projects in the budget total.** The fund performance table's total row
includes new projects that the table itself does not list, so the budget
column never adds up. `factors/config.json` names those projects and their
budgets (currently New - Fund1 120,000 and New - Fund2 200,000). On every
upload, when the budget total exceeds the sum of the rows by exactly the sum
of those budgets, the script writes a note naming them (`auto_notes`) instead
of a warning. Any other gap, in this or another column, is still a warning.
When the projects or amounts change, edit the list and run
`extract_factors.py --recheck` to apply it to the months already saved; an
empty list turns the rule off.

**Notes.** A month can carry a note, shown in a blue "Note" box above the chart
or table: use it to explain a figure, for example a total that includes rows
the source table hides. Write it on the page: "Explain with a note" in the
warning box, or "Add a note" / "Edit note" at the bottom. In the dialog you
also tick the warnings the note explains; those are then hidden on the page
but stay in the data file (`warnings`, with the explained ones repeated in
`dismissed`), so the record of what the checks found is kept. A new upload
for the same month keeps the note, and keeps a warning hidden only if the new
reading raises exactly the same warning. Locally the note is saved at once
(`PUT /api/factors/<tab>/<YYYY-MM>/notes`); on GitHub Pages the page commits
the month's data file and the site rebuilds. From a terminal:
`extract_factors.py --note "…" --explains-warnings --tab … --year … --month …`.

To enter a month without Claude, write the JSON by hand in the shape Claude
returns and run `extract_factors.py --from-raw file.json --tab … --year …
--month …`; the same checks apply.

## Layout

One folder per feature; the frontend files of all four folders are served
(and built into `site/`) as one flat tree, so `index.html` references
`app.js`, `news.js`, `factors.js` etc. without folder prefixes.

```
web/                         shared shell: index.html (every view's markup), app.css
                             (design system), config.js
panel/                       the research panel
  backend/server.py          FastAPI app + static hosting (+ /data/news.json, /data/factors/)
  backend/build_static.py    parses uploads, applies ops, builds site/ for Pages
  backend/parsers/           docx / pdf parsers and shared helpers
  web/app.js, i18n.js        routing, rendering, UI strings (en / cn)
  web/static_data.js         static-mode data layer (GitHub Pages + Contents API)
  data/sectors.json          sector registry (created on first run)
  data/reports/<id>/         meta.json, content.json, images/, source.<ext>
  incoming/, ops/            uploads and edits waiting for the build workflow
  requirements.txt, run.bat, publish.ps1
news/                        the News tracker
  web/news.js, news.css      the view (module + scoped styles)
  scripts/, config/, docs/   news updater pipeline, its sources / weights, method
  data/news.json             news data (committed every two hours by update-news.yml)
factors/                     Investment performance (fund key factors)
  web/factors.js, factors.css  the view: sub-tabs, month picker, charts, table, upload
  scripts/extract_factors.py   image -> Claude -> checked data
  data/<tab>/<YYYY-MM>.json    one month of data (+ the uploaded image); data/index.json
  incoming/, failed/           uploads waiting for, or rejected by, the build workflow
.github/workflows/           build-deploy.yml (panel + factors) and update-news.yml (news)
```

Design reference: the AID Research Portal pages (`AID_Portal_Demo_DT.html`
and `AID_Research_Portal_存档版_2026Q3.html`) in Xiyang Zhao's OneDrive.
