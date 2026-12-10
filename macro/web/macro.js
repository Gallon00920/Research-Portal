/* Macro / Market — a view of the AID Research Panel (#/macro/<topic>).
   Three fixed topics (tags): macro analysis (宏观分析), the weekly updates (每周更新) and special
   topics (专题研究). Each lists dated reports of a panel sector (macro_analysis, macro_weekly,
   macro_topics), newest first, each opening in the report reader; uploads go through the panel's
   upload dialog (a file with its date). Macro analysis also lists the rate-hike slide briefs
   (市场加息预期更新, #/macro/rates/<YYYY-MM>), which open in their own page drawn by the code below.
   Each slide brief has one brief per month: a title and the slides of a deck, in upload order. Each slide was read by
   Claude (macro/scripts/extract_macro.py) into blocks: charts (line, vertical bars, horizontal
   bars with parts), tables with coloured cells, bullet lists, call-outs, text and footnotes; this
   file draws them. The data comes from data/macro/<YYYY-MM>.json. Uploading several screenshots
   at once:
     local server   POST /api/macro/upload, read at once (one Claude call per slide)
     GitHub Pages   the images are committed to macro/incoming/ and the build workflow reads them
   Exposes window.MacroMarket = { mount(lang, month), setLanguage(lang) }; lang is "en" | "cn".
   Every label that comes from the data is inserted with textContent. */
(function () {
'use strict';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SERIES_COLORS = ['#1d4e89', '#9a9a9a', '#2a78d6', '#c58b1a', '#5b9a6b', '#8a5bb0'];
const C_PART = '#1d4e89', C_REST = '#bdbdbd';
const MIME_EXT = {'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif'};
const MAX_BYTES = 5 * 1024 * 1024;

const STR = {
  en: {
    year: 'Year', month: 'Month', upload: 'Upload slides', empty_title: 'No brief yet',
    empty_text: 'Upload the screenshots of a deck: Claude reads each slide into charts and tables, in order.',
    load_error: 'The brief could not be loaded', slide: 'Slide {n}', warn_title: 'Check against the slides',
    extracted: 'Read from the uploaded slides on {date}', by_model: 'by {model}', manual: 'transcribed by hand',
    source: 'View slide image', en_make: 'Create English labels', en_working: 'Creating the English labels…', en_done: 'English labels created',
    up_title: 'Upload slides', up_brief: 'Brief title (optional)', up_brief_ph: 'Defaults to the first slide title',
    up_drop: 'Drop the slide screenshots here or click to choose', up_types: 'PNG, JPEG or WebP · several at once · read in the order listed',
    up_order: 'Slides in reading order', up_hint: 'A month that already has a brief is replaced by the new upload.',
    up_replace: 'This month already has a brief: uploading replaces it.', up_need_file: 'Drop at least one slide image',
    up_bad_type: 'Only PNG, JPEG, WebP or GIF images', up_too_big: 'An image is larger than 5 MB', up_year: 'Year must be between 2000 and 2100',
    up_working: 'Reading {n} slide(s) with Claude… about a minute per slide', up_saving: 'Saving the images to GitHub…',
    up_pending: 'Saved to GitHub. The site reads the slides and rebuilds in a few minutes; refresh after that.', view_actions: 'View build progress',
    up_done: '{n} slides read for {month}', cancel: 'Cancel', submit: 'Read the slides', close: 'Close ✕', remove: 'Remove', up: 'Up', down: 'Down',
    // the weekly updates: a document per date, not slides
    date: 'Date', upload_file: 'Upload file', empty_file_title: 'No weekly update yet',
    empty_file_text: 'Upload the weekly update as a Word or PDF file, or have Claude write it from the week\'s broker reports.', open: 'Open', tables: 'tables', figures: 'figures',
    week: 'Week', week_n: 'Week {n}', all: 'All', no_match: 'No update in that week',
    topics_empty_title: 'No special topic yet', topics_empty_text: 'Upload a special topic report as a text-based PDF (or Word) file, with its date.',
    topics_no_match: 'No special topic in that month',
    analysis_empty_title: 'No macro analysis yet', analysis_empty_text: 'Upload a macro analysis report (Word, PDF, PowerPoint or pictures), with its date.',
    analysis_no_match: 'No macro analysis in that month', slides: 'slides', back: 'Return',
    ed_edit: 'Edit content', ed_exit: 'Exit editing', ed_mode: 'Editing the brief', ed_changed: 'unsaved changes', ed_unchanged: 'no changes', ed_undo: 'Undo', ed_save: 'Save',
    ed_add_slide: 'Add a slide', ed_slide_after: 'Slide', ed_delete_slide: 'Delete the slide', ed_last_slide: 'A brief keeps at least one slide', ed_up: 'Move up', ed_down: 'Move down', ed_delete: 'Delete',
    ed_add_block: 'Add a block', ed_insert: 'Insert', ed_discard: 'Discard the changes to this brief?', ed_saved: 'Brief saved',
    ed_pending: 'Saved to GitHub. The site applies the edit and rebuilds in a few minutes; refresh after that.',
    ed_k_text: 'Text', ed_k_callout: 'Call-out', ed_k_bullets: 'Bullet points', ed_k_table: 'Table', ed_k_line: 'Line chart', ed_k_bar: 'Bar chart', ed_k_hbar: 'Horizontal bars', ed_k_footnotes: 'Footnotes',
    ed_ph_title: 'Brief title', ed_ph_slide: 'Slide title', ed_ph_subtitle: 'Subtitle (optional)', ed_ph_block_title: 'Title (optional)', ed_ph_text: 'Type here', ed_ph_item: 'Item', ed_ph_notes: 'Notes, one per line (optional)',
    ed_row: 'Row', ed_col: 'Column', ed_header_row: 'Header row', ed_tone: 'Colour of the selected cell', ed_tone_none: 'No colour', ed_tone_positive: 'Green', ed_tone_negative: 'Red', ed_tone_warning: 'Amber', ed_tone_neutral: 'Grey',
    ed_cat: 'Category', ed_series: 'Series', ed_unit: 'Unit', ed_bar: 'Bar', ed_group: 'Group', ed_label: 'Label', ed_value: 'Value', ed_part_name: 'Part', ed_part_value: 'Part value',
  },
  cn: {
    year: '年份', month: '月份', upload: '上传幻灯片', empty_title: '暂无简报',
    empty_text: '上传一组幻灯片截图：Claude 按顺序把每一页读成图表和表格。',
    load_error: '无法加载简报', slide: '第 {n} 页', warn_title: '请对照原图核对',
    extracted: '{date} 从上传的幻灯片读取', by_model: '由 {model}', manual: '人工录入',
    source: '查看原图', en_make: '生成英文标签', en_working: '正在生成英文标签…', en_done: '英文标签已生成',
    up_title: '上传幻灯片', up_brief: '简报标题（可选）', up_brief_ph: '默认使用第一页标题',
    up_drop: '拖入幻灯片截图或点击选择', up_types: 'PNG、JPEG 或 WebP · 可多张 · 按列表顺序读取',
    up_order: '阅读顺序', up_hint: '该月已有简报时，新上传会替换它。',
    up_replace: '该月已有简报：上传将替换它。', up_need_file: '至少拖入一张幻灯片图片',
    up_bad_type: '只支持 PNG、JPEG、WebP 或 GIF 图片', up_too_big: '有图片超过 5 MB', up_year: '年份须在 2000 到 2100 之间',
    up_working: '正在用 Claude 读取 {n} 页… 每页约一分钟', up_saving: '正在保存图片到 GitHub…',
    up_pending: '已保存到 GitHub。网站将在几分钟内读取幻灯片并重新构建，之后请刷新。', view_actions: '查看构建进度',
    up_done: '{month} 已读取 {n} 页', cancel: '取消', submit: '读取幻灯片', close: '关闭 ✕', remove: '移除', up: '上移', down: '下移',
    date: '日期', upload_file: '上传文件', empty_file_title: '暂无每周更新',
    empty_file_text: '上传每周更新的 Word 或 PDF 文件，或让 Claude 根据本周券商研报生成。', open: '打开', tables: '张表', figures: '张图',
    week: '周', week_n: '第 {n} 周', all: '全部', no_match: '该周没有更新',
    topics_empty_title: '暂无专题研究', topics_empty_text: '上传专题研究报告：文字版 PDF（或 Word）文件，并填写日期。',
    topics_no_match: '该月没有专题研究',
    analysis_empty_title: '暂无宏观分析', analysis_empty_text: '上传宏观分析报告（Word、PDF、PowerPoint 或图片），并填写日期。',
    analysis_no_match: '该月没有宏观分析', slides: '页', back: '返回',
    ed_edit: '编辑内容', ed_exit: '退出编辑', ed_mode: '正在编辑简报', ed_changed: '有未保存的修改', ed_unchanged: '未修改', ed_undo: '撤销', ed_save: '保存',
    ed_add_slide: '添加一页', ed_slide_after: '页', ed_delete_slide: '删除此页', ed_last_slide: '简报至少保留一页', ed_up: '上移', ed_down: '下移', ed_delete: '删除',
    ed_add_block: '添加内容块', ed_insert: '插入', ed_discard: '放弃对这份简报的修改？', ed_saved: '简报已保存',
    ed_pending: '已保存到 GitHub。网站将在几分钟内应用修改并重新构建，之后请刷新。',
    ed_k_text: '正文', ed_k_callout: '提示框', ed_k_bullets: '要点列表', ed_k_table: '表格', ed_k_line: '折线图', ed_k_bar: '柱状图', ed_k_hbar: '横向条形图', ed_k_footnotes: '脚注',
    ed_ph_title: '简报标题', ed_ph_slide: '页标题', ed_ph_subtitle: '副标题（可选）', ed_ph_block_title: '标题（可选）', ed_ph_text: '在此输入', ed_ph_item: '条目', ed_ph_notes: '注释，每行一条（可选）',
    ed_row: '行', ed_col: '列', ed_header_row: '表头行', ed_tone: '所选单元格的颜色', ed_tone_none: '无颜色', ed_tone_positive: '绿色', ed_tone_negative: '红色', ed_tone_warning: '黄色', ed_tone_neutral: '灰色',
    ed_cat: '类别', ed_series: '系列', ed_unit: '单位', ed_bar: '条形', ed_group: '分组', ed_label: '标签', ed_value: '数值', ed_part_name: '部分', ed_part_value: '部分数值',
  },
};

/* the fixed topics (tags) of the view, in display order: dated reports of a panel sector each.
   Macro analysis also lists the slide briefs of the rate-hike topic, which has no tag of its own:
   a brief opens in its own page (the slides drawn as charts and tables) under the Macro analysis tag */
const TOPICS = [
  {id: 'analysis', en: 'Macro Analysis', cn: '宏观分析', kind: 'file', sector: 'macro_analysis', weeks: false, briefs: 'rates'},
  {id: 'weekly', en: 'Weekly Updates', cn: '每周更新', kind: 'file', sector: 'macro_weekly', weeks: true},
  {id: 'topics', en: 'Special Topics', cn: '专题研究', kind: 'file', sector: 'macro_topics', weeks: false},
  {id: 'rates', en: 'Rate Hike Expectations', cn: '市场加息预期', kind: 'slides', parent: 'analysis'},  // a deck per month
];
const DEFAULT_TOPIC = 'analysis';
function topicById(id) { return TOPICS.find((x) => x.id === id) || null; }
function topicSector() { const tp = topicById(state.topic); return tp ? tp.sector : TOPICS[0].sector; }
function topicWeeks() { const tp = topicById(state.topic); return !!(tp && tp.weeks); }
/* a topic's own wording of a message (analysis_no_match), else the general one */
function topicText(key, fallback) {
  const k = state.topic + '_' + key;
  return ((STR[state.lang] || {})[k] !== undefined || STR.en[k] !== undefined) ? t(k) : t(fallback || key);
}
function fileTopic() { const tp = topicById(state.topic); return !!(tp && tp.kind === 'file'); }
function keyLabel(key) { return /^\d{4}-\d{2}-\d{2}$/.test(key || '') ? dateLabel(key) : monthLabel(key); }
function dateLabel(d) { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString(locale(), {year: 'numeric', month: 'long', day: 'numeric'}); }
function topicLabel(tp) { const x = typeof tp === 'string' ? topicById(tp) : tp; return x ? (state.lang === 'cn' ? x.cn : x.en) : ''; }

const state = {lang: 'en', topic: DEFAULT_TOPIC, ym: null, index: null, indexTopic: null, doc: null, built: false, seq: 0, files: [],
               yearFilter: '', monthFilter: '', weekFilter: ''};  // the weekly list's filters
const $ = (id) => document.getElementById(id);
function t(key, vars) {
  let s = (STR[state.lang] || STR.en)[key];
  if (s === undefined) s = STR.en[key] !== undefined ? STR.en[key] : key;
  if (vars) Object.keys(vars).forEach((k) => { s = s.split('{' + k + '}').join(vars[k]); });
  return s;
}
function h(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = text;
  return n;
}
function s(tag, attrs, text) {
  const n = document.createElementNS(SVG_NS, tag);
  if (attrs) Object.keys(attrs).forEach((k) => n.setAttribute(k, attrs[k]));
  if (text !== undefined) n.textContent = text;
  return n;
}
function locale() { return state.lang === 'cn' ? 'zh-CN' : 'en-US'; }
function monthLabel(ym) { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString(locale(), {year: 'numeric', month: 'long'}); }
function monthName(m) { return new Date(2000, m - 1, 1).toLocaleDateString(locale(), {month: 'long'}); }
function toast(msg, link) {
  const n = $('toast'); if (!n) return;
  n.textContent = msg;
  if (link) { const a = h('a', null, ' ' + link.text); a.href = link.href; a.target = '_blank'; a.rel = 'noopener'; a.style.color = '#9FC4F0'; n.appendChild(a); }
  n.classList.add('show'); clearTimeout(n._tm); n._tm = setTimeout(() => n.classList.remove('show'), link ? 9000 : 2600);
}
/* English version: the brief carries "en": {original: English}; shown when the interface is English */
const CJK = /[㐀-䶿一-鿿]/;
function english() { return state.lang === 'en' && !ED.on ? ((state.doc && state.doc.en) || {}) : null; }  // editing shows the words as saved
function L(text) { const en = english(); return (en && text && en[text]) || text; }
function brief(doc, text) { const en = state.lang === 'en' ? (doc.en || {}) : null; return (en && text && en[text]) || text; }
function lacksEnglish(doc) {
  if (!doc) return false;
  const en = doc.en || {};
  let missing = false;
  const look = (x) => { if (typeof x === 'string' && CJK.test(x) && !en[x]) missing = true; };
  look(doc.title);
  (doc.pages || []).forEach((p) => {
    look(p.title); look(p.subtitle);
    (p.blocks || []).forEach((b) => {
      look(b.title); look(b.text);
      (b.items || []).forEach(look); (b.notes || []).forEach(look); (b.categories || []).forEach(look); (b.columns || []).forEach(look);
      (b.series || []).forEach((sr) => look(sr.name));
      (b.bars || []).forEach((bar) => { look(bar.group); look(bar.label); look(bar.text); (bar.parts || []).forEach((pt) => look(pt.name)); });
      (b.rows || []).forEach((row) => row.forEach((c) => look(c.text)));
    });
  });
  return missing;
}
async function makeEnglish() {
  const ym = state.ym;
  toast(t('en_working'));
  try {
    const r = await fetch('/api/macro/' + state.topic + '/' + ym + '/translate', {method: 'POST'});
    let data = null; try { data = await r.json(); } catch (e) {}
    if (r.status === 401) { location.href = '/login.html?next=' + encodeURIComponent(location.hash); return; }
    if (!r.ok) throw new Error((data && data.error) || (r.status + ' ' + r.statusText));
    toast(t('en_done'));
    if (state.ym === ym) show(state.topic, ym);
  } catch (e) { toast(e.message || String(e)); }
}

/* ---------------------------------------------------------------- data */
async function getJson(path) {
  const r = await fetch(path, {cache: 'no-cache'});
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(r.status + ' ' + path);
  return r.json();
}
async function loadIndex(force) {
  if (state.index && state.indexTopic === state.topic && !force) return state.index;
  if (fileTopic()) {
    // the topic's reports (a panel sector, one report per date), shown by the report reader;
    // the list here comes from the panel's data layer
    const data = await window.DataLayer.load();
    const sector = topicSector();
    const reps = (data.reports || []).filter((r) => r.sector === sector && r.date);
    const tp = topicById(state.topic);
    const shown = oneEditionEach(reps);
    if (tp && tp.briefs) shown.push(...await loadBriefs(tp.briefs));
    reps.length = 0; reps.push(...shown);
    reps.sort((a, b) => (b.date + (b.uploaded_at || '')).localeCompare(a.date + (a.uploaded_at || '')));
    state.weekly = reps;
    state.index = reps.map((r) => r.date);
  } else {
    const idx = await getJson('data/macro/' + state.topic + '/index.json');
    state.index = (idx && idx.months) || [];
  }
  state.indexTopic = state.topic;
  return state.index;
}
/* a report and its translation are one entry: the edition in the interface language, else the
   original (the reader's EN / 中文 switch flips between the two) */
function oneEditionEach(reps) {
  const ids = new Set(reps.map((r) => r.id));
  const pick = {};
  const score = (r) => (r.language === state.lang ? 2 : 0) + (r.translated_from ? 0 : 1);
  reps.forEach((r) => {
    const g = r.translated_from && ids.has(r.translated_from) ? r.translated_from : r.id;
    if (!pick[g] || score(r) > score(pick[g])) pick[g] = r;
  });
  return Object.values(pick);
}
/* the slide briefs of a topic as rows of the list: one per month, opening the brief's own page */
async function loadBriefs(topic) {
  const idx = await getJson('data/macro/' + topic + '/index.json').catch(() => null);
  const out = [];
  for (const ym of ((idx && idx.months) || [])) {
    const doc = await getJson('data/macro/' + topic + '/' + ym + '.json').catch(() => null);
    if (!doc) continue;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(doc.date || '') ? doc.date : ym + '-01';
    out.push({href: '#/macro/' + topic + '/' + ym, ym, date, dated: date !== ym + '-01', title: doc.title, doc,
              pages: (doc.pages || []).length, uploaded_at: doc.extracted_at || ''});
  }
  return out;
}
function weeklyByDate(date) { return (state.weekly || []).find((r) => r.date === date) || null; }
function months() { return (state.index || []).slice().sort(); }
function go(ym, topic) { location.hash = '#/macro/' + (topic || state.topic) + (ym ? '/' + ym : ''); }

/* ---------------------------------------------------------------- shell */
function build() {
  if (state.built) return;
  const card = $('macroCard');
  card.textContent = '';
  // the topic tags: fixed, one click switches the view to that topic's months
  const tags = h('nav', 'sub-tabs mk-tags'); tags.id = 'mkTags'; tags.setAttribute('aria-label', 'topics');
  TOPICS.filter((tp) => !tp.parent).forEach((tp) => {
    const b = h('button'); b.type = 'button'; b.dataset.topic = tp.id;
    b.addEventListener('click', () => { if (state.topic !== tp.id) go(null, tp.id); });
    tags.appendChild(b);
  });
  card.appendChild(tags);
  const bar = h('div', 'mk-bar');
  // a slide brief's page (shown under the Macro analysis tag): back to that tag's list of reports
  const back = h('button', 'btn primary small mk-back'); back.type = 'button'; back.id = 'mkBack';
  back.addEventListener('click', () => { const tp = topicById(state.topic); go(null, (tp && tp.parent) || DEFAULT_TOPIC); });
  bar.appendChild(back);
  const left = h('div', 'mk-bar-title'); left.id = 'mkBarTitle';
  bar.appendChild(left);
  const ctl = h('div', 'mk-controls');
  const ly = h('label'); ly.appendChild(h('span')).id = 'mkYearLbl'; const ys = h('select'); ys.id = 'mkYear'; ly.appendChild(ys);
  const lm = h('label'); lm.appendChild(h('span')).id = 'mkMonthLbl'; const ms = h('select'); ms.id = 'mkMonth'; lm.appendChild(ms);
  const lw = h('label'); lw.id = 'mkWeekRow'; lw.appendChild(h('span')).id = 'mkWeekLbl'; const ws = h('select'); ws.id = 'mkWeek'; lw.appendChild(ws);
  const up = h('button', 'btn primary small'); up.type = 'button'; up.id = 'mkUpload';
  const ed = h('button', 'btn small mk-edit'); ed.type = 'button'; ed.id = 'mkEdit'; ed.hidden = true;
  ed.addEventListener('click', () => { if (ED.on) { if (leaveEdit()) show(state.topic, state.ym); } else enterEdit(); });
  ctl.appendChild(ly); ctl.appendChild(lm); ctl.appendChild(lw); ctl.appendChild(ed); ctl.appendChild(up);
  ws.addEventListener('change', () => { state.weekFilter = ws.value; renderWeeklyList($('mkBody')); });
  bar.appendChild(ctl);
  card.appendChild(bar);
  const body = h('div', 'mk-body'); body.id = 'mkBody';
  card.appendChild(body);
  ys.addEventListener('change', () => {
    if (fileTopic()) { state.yearFilter = ys.value; state.monthFilter = ''; state.weekFilter = ''; paintShell(); renderWeeklyList($('mkBody')); return; }
    const inYear = months().filter((m) => m.startsWith(ys.value + '-')); go(inYear[inYear.length - 1] || null);
  });
  ms.addEventListener('change', () => {
    if (fileTopic()) { state.monthFilter = ms.value; state.weekFilter = ''; paintShell(); renderWeeklyList($('mkBody')); return; }
    go(ms.value);
  });
  up.addEventListener('click', () => openUpload());
  buildUploadDialog();
  state.built = true;
}
function paintShell() {
  const cur = topicById(state.topic), on = (cur && cur.parent) || state.topic;
  Array.from($('mkTags').children).forEach((b) => { b.textContent = topicLabel(b.dataset.topic); b.className = b.dataset.topic === on ? 'on' : ''; });
  $('mkBack').hidden = !(cur && cur.parent);
  $('mkBack').textContent = '‹ ' + t('back');
  $('mkYearLbl').textContent = t('year');
  $('mkMonthLbl').textContent = t('month');
  $('mkWeekLbl').textContent = t('week');
  $('mkWeekRow').hidden = !topicWeeks();
  $('mkUpload').textContent = '⬆ ' + (fileTopic() ? t('upload_file') : t('upload'));
  paintEditBtn();
  const all = months();
  const years = Array.from(new Set(all.map((m) => m.slice(0, 4)))).sort().reverse();
  const ys = $('mkYear'), ms = $('mkMonth'), ws = $('mkWeek');
  ys.textContent = ''; ms.textContent = ''; ws.textContent = '';
  years.forEach((y) => { const o = h('option', null, y); o.value = y; ys.appendChild(o); });
  if (fileTopic()) {
    // the weekly updates: year, then month and week of the month to narrow the list ("All" keeps it whole)
    if (!years.includes(state.yearFilter)) state.yearFilter = years[0] || '';
    ys.value = state.yearFilter;
    const inYear = all.filter((d) => d.startsWith(state.yearFilter + '-'));
    const monthsIn = Array.from(new Set(inYear.map((d) => d.slice(0, 7)))).sort().reverse();
    const oAll = h('option', null, t('all')); oAll.value = ''; ms.appendChild(oAll);
    monthsIn.forEach((m) => { const o = h('option', null, monthName(Number(m.slice(5, 7)))); o.value = m; ms.appendChild(o); });
    if (!monthsIn.includes(state.monthFilter)) state.monthFilter = '';
    ms.value = state.monthFilter;
    const wAll = h('option', null, t('all')); wAll.value = ''; ws.appendChild(wAll);
    if (state.monthFilter && topicWeeks()) {
      const weeks = Array.from(new Set(inYear.filter((d) => d.startsWith(state.monthFilter)).map(weekOfMonth))).sort((a, b) => b - a);
      weeks.forEach((w) => { const o = h('option', null, t('week_n', {n: w})); o.value = String(w); ws.appendChild(o); });
      if (!weeks.map(String).includes(state.weekFilter)) state.weekFilter = '';
    } else state.weekFilter = '';
    ws.value = state.weekFilter;
    ys.disabled = years.length === 0; ms.disabled = inYear.length === 0; ws.disabled = !state.monthFilter;
    paintUploadDialog();
    return;
  }
  const year = state.ym ? state.ym.slice(0, 4) : years[0];
  if (year) ys.value = year;
  all.filter((m) => m.startsWith(year + '-')).forEach((m) => { const o = h('option', null, monthName(Number(m.slice(5)))); o.value = m; ms.appendChild(o); });
  if (state.ym) ms.value = state.ym;
  ys.disabled = years.length === 0; ms.disabled = all.length === 0;
  paintUploadDialog();
}

/* ---------------------------------------------------------------- render */
async function show(topic, ym) {
  if (ED.on && !leaveEdit()) { if (location.hash !== ED.hash) history.replaceState(null, '', ED.hash); return; }
  const seq = ++state.seq;
  build();
  // an address from before the topics (#/macro/2026-10) is a rate-hike brief
  if (topic && /^\d{4}-\d{2}$/.test(topic)) { ym = topic; topic = 'rates'; }
  state.topic = topicById(topic) ? topic : DEFAULT_TOPIC;
  const body = $('mkBody');
  body.classList.add('is-loading');
  try { await loadIndex(false); } catch (e) { state.index = []; state.indexTopic = state.topic; }
  if (seq !== state.seq) return;
  const all = months();
  if (fileTopic()) {
    // the weekly updates: a list of the dated reports, each opening in the report reader
    state.ym = all[all.length - 1] || null;
    const want = '#/macro/' + state.topic;
    if (location.hash !== want && location.hash.indexOf('#/macro') === 0) history.replaceState(null, '', want);
    paintShell();
    state.doc = null; $('mkBarTitle').textContent = '';
    body.classList.remove('is-loading');
    if (!state.ym) renderEmpty(body); else renderWeeklyList(body);
    return;
  }
  state.ym = all.includes(ym) ? ym : (all[all.length - 1] || null);
  const want = '#/macro/' + state.topic + (state.ym ? '/' + state.ym : '');
  if (location.hash !== want && location.hash.indexOf('#/macro') === 0) history.replaceState(null, '', want);
  paintShell();
  if (!state.ym) { state.doc = null; $('mkBarTitle').textContent = ''; body.classList.remove('is-loading'); renderEmpty(body); return; }
  let doc = null, err = null;
  try { doc = await getJson('data/macro/' + state.topic + '/' + state.ym + '.json'); } catch (e) { err = e; }
  if (seq !== state.seq) return;
  body.classList.remove('is-loading');
  state.doc = doc;
  if (!doc) { renderEmpty(body, err ? (t('load_error') + ': ' + err.message) : t('load_error')); return; }
  renderDoc(body, doc);
}
/* the weekly updates, latest first; each row opens the report reader (contents on the left, the
   index of tables and figures on the right) */
function weekOfMonth(date) { return Math.ceil(Number(date.slice(8, 10)) / 7); }  // days 1-7 are week 1
function renderWeeklyList(body) {
  body.textContent = '';
  const list = h('div', 'mk-weekly');
  const shown = (state.weekly || []).filter((r) => (!state.yearFilter || r.date.startsWith(state.yearFilter + '-'))
    && (!state.monthFilter || r.date.startsWith(state.monthFilter)) && (!state.weekFilter || String(weekOfMonth(r.date)) === state.weekFilter));
  if (!shown.length) { body.appendChild(h('div', 'mk-empty', topicText('no_match'))); return; }
  shown.forEach((r) => {
    const row = h('a', 'mk-week'); row.href = r.href || '#/r/' + r.id;
    row.appendChild(h('span', 'mk-week-date', r.ym && !r.dated ? monthLabel(r.ym) : dateLabel(r.date)));
    const main = h('span', 'mk-week-main');
    main.appendChild(h('b', null, (r.doc ? brief(r.doc, r.title) : r.title) || r.source_name || r.date));
    const bits = [];
    if (r.pages) bits.push(r.pages + ' ' + t('slides'));
    if (r.stats && r.stats.tables) bits.push(r.stats.tables + ' ' + t('tables'));
    if (r.stats && r.stats.images) bits.push(r.stats.images + ' ' + t('figures'));
    if (r.source_name) bits.push(r.source_name);
    main.appendChild(h('span', 'mk-week-sub', bits.join(' · ')));
    row.appendChild(main);
    row.appendChild(h('span', 'mk-week-open', t('open') + ' ›'));
    list.appendChild(row);
  });
  body.appendChild(list);
}
function renderEmpty(body, message) {
  body.textContent = '';
  const box = h('div', 'mk-empty');
  box.appendChild(h('b', null, message || (fileTopic() ? topicText('empty_title', 'empty_file_title') : t('empty_title'))));
  if (!message) box.appendChild(document.createTextNode(fileTopic() ? topicText('empty_text', 'empty_file_text') : t('empty_text')));
  box.appendChild(document.createElement('br'));
  const b = h('button', 'btn primary', '⬆ ' + (fileTopic() ? t('upload_file') : t('upload'))); b.type = 'button';
  b.addEventListener('click', () => openUpload());
  box.appendChild(b);
  body.appendChild(box);
}
function renderDoc(body, doc) {
  body.textContent = '';
  $('mkBarTitle').textContent = L(doc.title) || '';
  const head = h('div', 'mk-head');
  head.appendChild(h('h2', null, L(doc.title) || monthLabel(state.ym)));
  head.appendChild(h('span', 'mk-period', monthLabel(state.ym)));
  body.appendChild(head);
  if ((doc.warnings || []).length) {
    const w = h('div', 'mk-warn');
    w.appendChild(h('b', null, t('warn_title')));
    const ul = h('ul'); doc.warnings.forEach((x) => ul.appendChild(h('li', null, x)));
    w.appendChild(ul); body.appendChild(w);
  }
  // the slide index: one link per slide, like a deck's contents
  if ((doc.pages || []).length > 1) {
    const nav = h('nav', 'mk-toc');
    doc.pages.forEach((p) => {
      const a = h('a', null, (p.n) + '. ' + (L(p.title) || t('slide', {n: p.n})));
      a.href = '#mk-slide-' + p.n;
      a.addEventListener('click', (ev) => { ev.preventDefault(); const n = $('mk-slide-' + p.n); if (n) n.scrollIntoView({block: 'start', behavior: 'smooth'}); });
      nav.appendChild(a);
    });
    body.appendChild(nav);
  }
  (doc.pages || []).forEach((p) => body.appendChild(renderPage(p)));
  const meta = h('div', 'mk-meta');
  let when = doc.extracted_at || '';
  try { when = new Date(doc.extracted_at).toLocaleDateString(locale(), {year: 'numeric', month: 'short', day: 'numeric'}); } catch (e) {}
  const model = doc.model === 'manual transcription' ? t('manual') : t('by_model', {model: doc.model || ''});
  meta.appendChild(h('span', null, t('extracted', {date: when}) + ' · ' + model));
  paintEditBtn();
  if (state.lang === 'en' && lacksEnglish(doc) && !(window.DataLayer && window.DataLayer.mode === 'static')) {
    const enLink = h('a', null, t('en_make')); enLink.href = '#'; enLink.setAttribute('role', 'button');
    enLink.addEventListener('click', (ev) => { ev.preventDefault(); makeEnglish(); });
    meta.appendChild(enLink);
  }
  body.appendChild(meta);
}
function renderPage(p) {
  const sec = h('section', 'mk-slide'); sec.id = 'mk-slide-' + p.n;
  const head = h('header');
  head.appendChild(h('span', 'mk-no', String(p.n)));
  head.appendChild(h('h3', null, L(p.title) || t('slide', {n: p.n})));
  if (p.source_image) {
    const a = h('a', 'mk-src', t('source')); a.target = '_blank'; a.rel = 'noopener';
    a.href = 'data/macro/' + state.topic + '/' + state.ym + '/' + encodeURIComponent(p.source_image);
    a.addEventListener('click', (ev) => {
      if (!window.AIDLightbox || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button !== 0) return;
      ev.preventDefault(); window.AIDLightbox.open(a.href, (L(p.title) || '') + ' · ' + monthLabel(state.ym));
    });
    head.appendChild(a);
  }
  sec.appendChild(head);
  if (p.subtitle) sec.appendChild(h('p', 'mk-sub', L(p.subtitle)));
  const grid = h('div', 'mk-blocks');
  (p.blocks || []).forEach((b) => { const el = renderBlock(b); if (el) grid.appendChild(el); });
  sec.appendChild(grid);
  return sec;
}
function renderBlock(b) {
  if (b.type === 'chart') return b.kind === 'hbar' ? renderHBars(b) : renderXYChart(b);
  if (b.type === 'table') return renderTable(b);
  if (b.type === 'bullets') {
    const box = h('div', 'mk-block mk-bullets');
    if (b.title) box.appendChild(h('h4', null, L(b.title)));
    const ul = h('ul'); b.items.forEach((x) => ul.appendChild(h('li', null, L(x)))); box.appendChild(ul);
    return box;
  }
  if (b.type === 'callout') { const box = h('div', 'mk-block mk-callout wide'); if (b.title) box.appendChild(h('h4', null, L(b.title))); box.appendChild(h('p', null, L(b.text))); return box; }
  if (b.type === 'text') { const box = h('div', 'mk-block mk-text wide'); if (b.title) box.appendChild(h('h4', null, L(b.title))); box.appendChild(h('p', null, L(b.text))); return box; }
  if (b.type === 'footnotes') { const box = h('div', 'mk-block mk-foot wide'); b.items.forEach((x) => box.appendChild(h('p', null, L(x)))); return box; }
  return null;
}
function blockHead(box, b) {
  if (b.title) { const hd = h('div', 'mk-bhead'); hd.appendChild(h('h4', null, L(b.title))); box.appendChild(hd); }
}
function notes(box, list) {
  if (!(list || []).length) return;
  const n = h('div', 'mk-notes'); list.forEach((x) => n.appendChild(h('span', null, L(x)))); box.appendChild(n);
}

/* ---------------------------------------------------------------- charts */
function fmtTick(v, unit) {
  const digits = Math.abs(v) >= 100 ? 0 : (Math.abs(v) >= 10 ? 1 : 2);
  return v.toLocaleString('en-US', {maximumFractionDigits: digits}) + (unit === '%' ? '%' : '');
}
/* line or vertical bars over categories, drawn as a responsive SVG */
function renderXYChart(b) {
  const box = h('div', 'mk-block mk-chart');
  blockHead(box, b);
  const cats = b.categories || [], series = b.series || [];
  const vals = [];
  series.forEach((sr) => sr.points.forEach((pt) => { if (pt.value !== null && pt.value !== undefined) vals.push(pt.value); }));
  if (!vals.length) return box;
  const W = 640, H = 320, PL = 56, PR = series.length > 1 && b.kind === 'line' ? 84 : 24, PT = 26, PB = 42;
  let lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
  if (b.kind === 'bar') lo = Math.min(0, lo);
  const span = (hi - lo) || Math.abs(hi) || 1;
  lo -= span * (b.kind === 'bar' && lo === 0 ? 0 : 0.18); hi += span * 0.18;
  const step = niceStep((hi - lo) / 4);
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  const sx = (i) => PL + (cats.length === 1 ? (W - PL - PR) / 2 : (W - PL - PR) * i / (cats.length - 1));
  const sy = (v) => PT + (H - PT - PB) * (1 - (v - lo) / (hi - lo));
  const svg = s('svg', {viewBox: '0 0 ' + W + ' ' + H, class: 'mk-svg', role: 'img'});
  for (let v = lo; v <= hi + 1e-9; v += step) {
    svg.appendChild(s('line', {x1: PL, x2: W - PR, y1: sy(v), y2: sy(v), class: 'grid'}));
    svg.appendChild(s('text', {x: PL - 8, y: sy(v) + 4, 'text-anchor': 'end', class: 'tick'}, fmtTick(v, b.unit)));
  }
  if (b.kind === 'bar') {
    const slot = (W - PL - PR) / Math.max(1, cats.length), bw = Math.min(46, slot * 0.7 / Math.max(1, series.length));
    series.forEach((sr, si) => sr.points.forEach((pt, i) => {
      if (pt.value === null || pt.value === undefined) return;
      const x = PL + slot * i + slot / 2 - (series.length * bw) / 2 + si * bw;
      const y0 = sy(Math.max(0, lo)), y1 = sy(pt.value);
      svg.appendChild(s('rect', {x, y: Math.min(y0, y1), width: bw - 3, height: Math.max(1, Math.abs(y0 - y1)), fill: SERIES_COLORS[si % SERIES_COLORS.length], rx: 2}));
      svg.appendChild(s('text', {x: x + (bw - 3) / 2, y: Math.min(y0, y1) - 6, 'text-anchor': 'middle', class: 'val', fill: SERIES_COLORS[si % SERIES_COLORS.length]}, pt.text));
    }));
    cats.forEach((c, i) => svg.appendChild(s('text', {x: PL + slot * i + slot / 2, y: H - PB + 20, 'text-anchor': 'middle', class: 'cat'}, L(c))));
  } else {
    cats.forEach((c, i) => svg.appendChild(s('text', {x: sx(i), y: H - PB + 20, 'text-anchor': i === 0 ? 'start' : (i === cats.length - 1 ? 'end' : 'middle'), class: 'cat'}, L(c))));
    series.forEach((sr, si) => {
      const color = SERIES_COLORS[si % SERIES_COLORS.length], pts = [];
      sr.points.forEach((pt, i) => { if (pt.value !== null && pt.value !== undefined) pts.push([sx(i), sy(pt.value), pt, i]); });
      svg.appendChild(s('polyline', {points: pts.map((q) => q[0] + ',' + q[1]).join(' '), fill: 'none', stroke: color, 'stroke-width': si === 0 ? 3 : 2.2, 'stroke-linejoin': 'round'}));
      pts.forEach((q, k) => {
        svg.appendChild(s('circle', {cx: q[0], cy: q[1], r: 4.2, fill: color}));
        // the first series keeps its labels above the line, the others below, so they do not
        // collide; the first and last points' labels sit beside the point, clear of the axes
        const above = si === 0, first = k === 0 && pts.length > 1, last = k === pts.length - 1 && pts.length > 1;
        const anchor = first || last ? 'start' : 'middle', x = first || last ? q[0] + 9 : q[0];
        svg.appendChild(s('text', {x, y: above ? q[1] - 11 : q[1] + 20, 'text-anchor': anchor, class: 'val', fill: color, 'font-weight': si === 0 ? 700 : 500}, q[2].text + (last && series.length > 1 ? '  ' + L(sr.name) : '')));
      });
    });
  }
  box.appendChild(svg);
  if (series.length > 1) {
    const lg = h('div', 'mk-legend');
    series.forEach((sr, si) => { const sp = h('span'); const i = h('i'); i.style.background = SERIES_COLORS[si % SERIES_COLORS.length]; sp.appendChild(i); sp.appendChild(document.createTextNode(L(sr.name))); lg.appendChild(sp); });
    box.appendChild(lg);
  }
  notes(box, b.notes);
  return box;
}
function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}
/* horizontal bars, with optional group headings and a coloured part of each bar */
function renderHBars(b) {
  const box = h('div', 'mk-block mk-chart mk-hbars wide');
  blockHead(box, b);
  const bars = b.bars || [];
  const max = Math.max.apply(null, bars.map((x) => Math.abs(x.value)).concat([1]));
  const list = h('div', 'mk-hlist');
  let group = null;
  bars.forEach((bar) => {
    if (bar.group && bar.group !== group) { group = bar.group; list.appendChild(h('div', 'mk-hgroup', L(group))); }
    const row = h('div', 'mk-hrow');
    row.appendChild(h('span', 'mk-hlabel', L(bar.label)));
    const track = h('div', 'mk-htrack');
    const fill = h('div', 'mk-hfill'); fill.style.width = (100 * Math.abs(bar.value) / max) + '%';
    const part = (bar.parts || []).find((pt) => pt.share !== null && pt.share !== undefined);
    if (part) {
      const seg = h('span', 'mk-hpart'); seg.style.width = (100 * part.share) + '%'; seg.style.background = C_PART; seg.title = L(part.name) + (part.text ? ' ' + part.text : '');
      fill.appendChild(seg); fill.style.background = C_REST;
    } else fill.style.background = C_PART;
    track.appendChild(fill);
    track.appendChild(h('span', 'mk-hval', L(bar.text) || String(bar.value)));
    row.appendChild(track);
    list.appendChild(row);
  });
  box.appendChild(list);
  if ((b.notes || []).length) {
    const lg = h('div', 'mk-legend');
    b.notes.forEach((x, i) => { const sp = h('span'); const dot = h('i'); dot.style.background = i === 0 ? C_PART : C_REST; sp.appendChild(dot); sp.appendChild(document.createTextNode(L(x))); lg.appendChild(sp); });
    box.appendChild(lg);
  }
  return box;
}
/* figures in a table cell ($1.1bn · −0.5pp · 3.2x · 117亿美元 · n/a) are centred in their column;
   the same test as the reader's report tables (panel/web/app.js isNumCell) */
function isNumCell(s) {
  s = String(s == null ? '' : s).trim();
  if (/^(?:[-–—]|n\/?a|nm|n\.m\.)$/i.test(s)) return true;
  if (s.length > 30 || !/\d/.test(s)) return false;
  return !s.replace(/\d/g, ' ')
    .replace(/[\s$€£¥%+\-−–—~≈<>≤≥()[\],.:/'‘’*→↑↓×#@†‡]+/g, ' ')
    .replace(/\b(?:us|usd|eur|gbp|rmb|cny|hkd?|bn|tn|mm|mn|m|k|b|x|bps?|pp|pts?|yrs?|years?|mos?|months?|qoq|yoy|ytd|ltm|sofr?|s|e|f|q|h|fy|cy|nav|jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)\b/gi, ' ')
    .replace(/[亿万千百美元倍年月日个约分点]/g, ' ').trim();
}
function renderTable(b) {
  const box = h('div', 'mk-block mk-tablewrap wide');
  const yes = [], all = [];
  (b.rows || []).forEach((row) => row.forEach((c, i) => { const x = (c.text || '').trim(); if (!x) return; all[i] = (all[i] || 0) + 1; if (isNumCell(x)) yes[i] = (yes[i] || 0) + 1; }));
  const numCol = all.map((n, i) => i > 0 && (yes[i] || 0) * 2 >= n);
  blockHead(box, b);
  const tb = h('table', 'mk-table');
  if ((b.columns || []).some((c) => c)) {
    const thead = h('thead'), tr = h('tr');
    b.columns.forEach((c, i) => tr.appendChild(h('th', numCol[i] ? 'num' : null, L(c))));
    thead.appendChild(tr); tb.appendChild(thead);
  }
  const tbody = h('tbody');
  (b.rows || []).forEach((row) => {
    const tr = h('tr');
    row.forEach((c, i) => { const td = h(i === 0 ? 'th' : 'td', 'tone-' + (c.tone || 'none') + (i > 0 && isNumCell(c.text) ? ' num' : ''), L(c.text)); if (i === 0) td.scope = 'row'; tr.appendChild(td); });
    tbody.appendChild(tr);
  });
  tb.appendChild(tbody);
  const wrap = h('div', 'mk-scroll'); wrap.appendChild(tb); box.appendChild(wrap);
  notes(box, b.notes);
  return box;
}

/* ---------------------------------------------------------------- editing a brief in place
   The brief's editing mode (编辑内容): a working copy of its title, slides and warnings (ED.doc) is
   drawn with every word editable where it stands, a data grid under each chart (the chart redraws
   as the numbers change), and controls to move, add and delete slides and blocks. Saving sends the
   copy: PUT /api/macro/<topic>/<YYYY-MM> on the server, or macro/incoming/<topic>-<YYYY-MM>.edit.json
   on GitHub Pages; blocks sent back unchanged stay exactly as they were (extract_macro.set_doc). */
const ED = {on: false, doc: null, orig: '', hash: '', undo: [], cell: null};
function edSnap() { return JSON.stringify(ED.doc); }
function edChanged() { return ED.on && edSnap() !== ED.orig; }
function edNum(text) {
  const m = /-?\d+(?:\.\d+)?/.exec(String(text || '').replace(/,/g, '').replace(/[−–]/g, '-'));
  return m ? Number(m[0]) : null;
}
function enterEdit() {
  if (!state.doc || ED.on) return;
  ED.doc = JSON.parse(JSON.stringify({title: state.doc.title || '', pages: state.doc.pages || [], warnings: state.doc.warnings || []}));
  ED.orig = edSnap(); ED.hash = location.hash; ED.undo = []; ED.cell = null; ED.on = true;
  paintEditBtn();
  edRender();
}
function leaveEdit(force) {
  if (!ED.on) return true;
  if (!force && edChanged() && !confirm(t('ed_discard'))) return false;
  ED.on = false; ED.doc = null;
  paintEditBtn();
  return true;
}
function paintEditBtn() {
  const b = $('mkEdit'); if (!b) return;
  b.hidden = fileTopic() || !state.doc;
  b.textContent = ED.on ? t('ed_exit') : '✎ ' + t('ed_edit');
  b.classList.toggle('on', ED.on);
}
function edPush() { ED.undo.push(edSnap()); if (ED.undo.length > 60) ED.undo.shift(); }
function edPaint() {
  const bar = document.querySelector('#mkBody .re-bar'); if (!bar) return;
  const ch = edChanged();
  bar.querySelector('.re-state').textContent = t('ed_mode') + ' · ' + (ch ? t('ed_changed') : t('ed_unchanged'));
  bar.classList.toggle('dirty', ch);
  bar.querySelector('.re-save').disabled = !ch;
  bar.querySelector('.re-undo').disabled = !ED.undo.length;
}
let edTimer = 0;
function edTyped() { clearTimeout(edTimer); edTimer = setTimeout(edPaint, 150); }
/* an editable piece of text; onText(text, node) runs on every keystroke */
function edText(node, value, onText, ph, multi) {
  node.textContent = value || '';
  node.contentEditable = 'true';
  node.dataset.ph = ph || '';
  node.addEventListener('input', () => { onText(multi ? node.innerText.replace(/\n+$/, '') : node.innerText.replace(/\s+/g, ' ').trim(), node); edTyped(); });
  node.addEventListener('paste', (ev) => {
    const txt = ev.clipboardData && ev.clipboardData.getData('text/plain');
    if (txt == null) return;
    ev.preventDefault(); document.execCommand('insertText', false, multi ? txt : txt.replace(/\s*\n\s*/g, ' '));
  });
  if (!multi) node.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); node.blur(); } });
  return node;
}
function edBtn(box, txt, title, fn, dis) {
  const x = h('button', null, txt); x.type = 'button'; x.title = title || ''; x.disabled = !!dis;
  x.onmousedown = (ev) => ev.preventDefault();
  x.onclick = fn; box.appendChild(x); return x;
}
function edOpt(v, label) { const o = h('option', null, label); o.value = v; return o; }
function edRender() {
  const body = $('mkBody'), y = window.scrollY;
  body.textContent = '';
  const doc = ED.doc;
  const box = h('div', 'mk-ed');
  // the bar: state, undo, add a slide, exit, save
  const bar = h('div', 're-bar');
  bar.appendChild(h('span', 're-state'));
  edBtn(bar, '↶ ' + t('ed_undo'), '', () => { if (!ED.undo.length) return; ED.doc = JSON.parse(ED.undo.pop()); edRender(); }).className = 're-undo';
  edBtn(bar, '+ ' + t('ed_add_slide'), '', () => { edPush(); doc.pages.push({n: doc.pages.length + 1, title: '', subtitle: '', blocks: [], warnings: []}); edRender(); });
  edBtn(bar, t('ed_exit'), '', () => { if (leaveEdit()) show(state.topic, state.ym); });
  edBtn(bar, t('ed_save'), '', edSave).className = 'primary re-save';
  box.appendChild(bar);
  const head = h('div', 'mk-head');
  head.appendChild(edText(h('h2'), doc.title, (v) => { doc.title = v; }, t('ed_ph_title')));
  head.appendChild(h('span', 'mk-period', keyLabel(state.ym)));
  box.appendChild(head);
  if (doc.warnings.length) {
    const w = h('div', 'mk-warn');
    w.appendChild(h('b', null, t('warn_title')));
    const ul = h('ul');
    doc.warnings.forEach((x, i) => {
      const li = h('li', 're-li');
      li.appendChild(edText(h('span'), x, (v) => { doc.warnings[i] = v; }, '', false));
      edBtn(li, '✕', t('ed_delete'), () => { edPush(); doc.warnings.splice(i, 1); edRender(); });
      ul.appendChild(li);
    });
    w.appendChild(ul); box.appendChild(w);
  }
  doc.pages.forEach((p, i) => box.appendChild(edPage(p, i)));
  body.appendChild(box);
  window.scrollTo(0, y);
  edPaint();
  ED.keepCell = false;
  const f = body.querySelector('[data-ed-focus="new"]') || body.querySelector('[data-ed-focus]');  // a block just added first
  if (f) { f.focus(); const r = document.createRange(); r.selectNodeContents(f); r.collapse(false); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); }
}
function edPage(p, i) {
  const pages = ED.doc.pages;
  const sec = h('section', 'mk-slide re-blk'); sec.id = 'mk-slide-' + (i + 1);
  const ctl = h('div', 're-ctl');
  edBtn(ctl, '↑', t('ed_up'), () => { edPush(); [pages[i - 1], pages[i]] = [pages[i], pages[i - 1]]; edRender(); }, i === 0);
  edBtn(ctl, '↓', t('ed_down'), () => { edPush(); [pages[i + 1], pages[i]] = [pages[i], pages[i + 1]]; edRender(); }, i === pages.length - 1);
  edBtn(ctl, '+ ' + t('ed_slide_after'), '', () => { edPush(); pages.splice(i + 1, 0, {title: '', subtitle: '', blocks: [], warnings: []}); edRender(); });
  edBtn(ctl, '✕', t('ed_delete_slide'), () => { if (pages.length <= 1) { toast(t('ed_last_slide')); return; } edPush(); pages.splice(i, 1); edRender(); });
  sec.appendChild(ctl);
  const head = h('header');
  head.appendChild(h('span', 'mk-no', String(i + 1)));
  head.appendChild(edText(h('h3'), p.title, (v) => { p.title = v; }, t('ed_ph_slide')));
  if (p.source_image) {
    const a = h('a', 'mk-src', t('source')); a.target = '_blank'; a.rel = 'noopener';
    a.href = 'data/macro/' + state.topic + '/' + state.ym + '/' + encodeURIComponent(p.source_image);
    head.appendChild(a);
  }
  sec.appendChild(head);
  sec.appendChild(edText(h('p', 'mk-sub'), p.subtitle, (v) => { p.subtitle = v; }, t('ed_ph_subtitle')));
  const grid = h('div', 'mk-blocks');
  p.blocks.forEach((b, k) => grid.appendChild(edBlock(p.blocks, k)));
  sec.appendChild(grid);
  const add = h('div', 'mk-ed-add'); add.appendChild(edInsert(p.blocks, null)); sec.appendChild(add);
  return sec;
}
function edNew(kind) {
  if (kind === 'table') return {type: 'table', title: '', columns: ['', '', ''], rows: [[{text: '', tone: 'none'}, {text: '', tone: 'none'}, {text: '', tone: 'none'}]], notes: []};
  if (kind === 'line' || kind === 'bar') return {type: 'chart', kind, title: '', unit: '', notes: [], categories: ['', '', ''], series: [{name: '', points: [{text: '', value: null}, {text: '', value: null}, {text: '', value: null}]}]};
  if (kind === 'hbar') return {type: 'chart', kind: 'hbar', title: '', unit: '', notes: [], bars: [{group: '', label: '', value: 0, text: '', parts: []}]};
  if (kind === 'bullets' || kind === 'footnotes') return kind === 'bullets' ? {type: 'bullets', title: '', items: ['']} : {type: 'footnotes', items: ['']};
  return {type: kind, title: '', text: ''};
}
function edInsert(list, at) {
  const sel = h('select', 're-ins');
  sel.appendChild(edOpt('', '+ ' + t(at == null ? 'ed_add_block' : 'ed_insert')));
  ['text', 'callout', 'bullets', 'table', 'line', 'bar', 'hbar', 'footnotes'].forEach((k) => sel.appendChild(edOpt(k, t('ed_k_' + k))));
  sel.onchange = () => {
    const k = sel.value; sel.value = ''; if (!k) return;
    edPush(); const b = edNew(k); b._focus = 1;
    list.splice(at == null ? list.length : at, 0, b); edRender();
  };
  return sel;
}
function edBlock(list, k) {
  const b = list[k];
  const wide = b.type === 'table' || b.type === 'callout' || b.type === 'text' || b.type === 'footnotes' || (b.type === 'chart' && b.kind === 'hbar');
  const box = h('div', 'mk-block re-blk' + (wide ? ' wide' : '') + ' mk-' + (b.type === 'chart' ? 'chart' : b.type));
  const ctl = h('div', 're-ctl');
  edBtn(ctl, '↑', t('ed_up'), () => { edPush(); [list[k - 1], list[k]] = [list[k], list[k - 1]]; edRender(); }, k === 0);
  edBtn(ctl, '↓', t('ed_down'), () => { edPush(); [list[k + 1], list[k]] = [list[k], list[k + 1]]; edRender(); }, k === list.length - 1);
  ctl.appendChild(edInsert(list, k + 1));
  edBtn(ctl, '✕', t('ed_delete'), () => { edPush(); list.splice(k, 1); edRender(); });
  box.appendChild(ctl);
  const focus = b._focus; delete b._focus;
  if (b.type !== 'footnotes') {
    const ttl = edText(h('h4'), b.title, (v) => { b.title = v; }, t('ed_ph_block_title'));
    if (focus) ttl.dataset.edFocus = 'new';
    box.appendChild(ttl);
  }
  if (b.type === 'text' || b.type === 'callout') {
    box.appendChild(edText(h('p'), b.text, (v) => { b.text = v; }, t('ed_ph_text'), true));
  } else if (b.type === 'bullets' || b.type === 'footnotes') {
    const ul = h(b.type === 'bullets' ? 'ul' : 'div');
    b.items.forEach((x, i) => {
      const li = edText(h(b.type === 'bullets' ? 'li' : 'p'), x, (v) => { b.items[i] = v; }, t('ed_ph_item'), false);
      if (focus && b.type === 'footnotes' && i === 0) li.dataset.edFocus = 'new';
      li.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); edPush(); b.items.splice(i + 1, 0, ''); edRender(); edFocusItem(b, i + 1); }
        else if (ev.key === 'Backspace' && !li.innerText.trim() && b.items.length > 1) { ev.preventDefault(); edPush(); b.items.splice(i, 1); edRender(); edFocusItem(b, Math.max(0, i - 1)); }
      });
      ul.appendChild(li);
    });
    ul._block = b;
    box.appendChild(ul);
  } else if (b.type === 'table') {
    box.appendChild(edTable(b));
  } else if (b.type === 'chart') {
    box.appendChild(b.kind === 'hbar' ? edHBars(b) : edXY(b));
  }
  if (b.type === 'table' || b.type === 'chart') {
    box.appendChild(edText(h('div', 'mk-notes mk-ed-notes'), (b.notes || []).join('\n'), (v) => { b.notes = v.split('\n').map((x) => x.trim()).filter(Boolean); }, t('ed_ph_notes'), true));
  }
  return box;
}
function edFocusItem(b, i) {
  const holder = Array.from(document.querySelectorAll('#mkBody .mk-ed ul, #mkBody .mk-ed .mk-footnotes > div')).find((n) => n._block === b);
  const n = holder && holder.children[i];
  if (n) { n.focus(); const r = document.createRange(); r.selectNodeContents(n); r.collapse(false); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); }
}
/* table: header cells, body cells, a tone for the focused cell; rows and columns at the focused cell */
function edTable(b) {
  const wrap = h('div');
  const width = () => Math.max(b.columns.length, ...b.rows.map((r) => r.length), 1);
  const at = () => (ED.cell && ED.cell.b === b) ? ED.cell : {r: b.rows.length - 1, c: width() - 1};
  const tools = h('div', 're-tbltools');
  const op = (txt, fn) => edBtn(tools, txt, '', () => { edPush(); fn(); ED.keepCell = true; edRender(); });
  const blank = () => ({text: '', tone: 'none'});
  op('+ ' + t('ed_row'), () => { const p = at(); b.rows.splice(p.r + 1, 0, Array.from({length: width()}, blank)); ED.cell = {b, r: p.r + 1, c: p.c}; });
  op('− ' + t('ed_row'), () => { const p = at(); if (b.rows.length > 1) b.rows.splice(p.r, 1); });
  op('+ ' + t('ed_col'), () => { const p = at(); if (b.columns.length) b.columns.splice(p.c + 1, 0, ''); b.rows.forEach((r) => r.splice(p.c + 1, 0, blank())); });
  op('− ' + t('ed_col'), () => { const p = at(); if (width() <= 1) return; if (b.columns.length) b.columns.splice(p.c, 1); b.rows.forEach((r) => r.splice(p.c, 1)); });
  const tone = h('select', 're-tone');
  ['none', 'positive', 'negative', 'warning', 'neutral'].forEach((x) => tone.appendChild(edOpt(x, t('ed_tone_' + x))));
  tone.title = t('ed_tone');
  tone.onchange = () => { const p = ED.cell && ED.cell.b === b ? ED.cell : null; if (!p || p.r < 0) return; edPush(); b.rows[p.r][p.c].tone = tone.value; edRender(); };
  tools.appendChild(tone);
  const hd = h('label', 're-hdr'); const cb = h('input'); cb.type = 'checkbox'; cb.checked = b.columns.length > 0;
  cb.onchange = () => { edPush(); b.columns = cb.checked ? Array(width()).fill('') : []; edRender(); };
  hd.appendChild(cb); hd.appendChild(document.createTextNode(' ' + t('ed_header_row'))); tools.appendChild(hd);
  wrap.appendChild(tools);
  const tb = h('table', 'mk-table');
  const w = width();
  if (b.columns.length) {
    while (b.columns.length < w) b.columns.push('');
    const tr = h('tr');
    b.columns.forEach((c, j) => { const th = edText(h('th'), c, (v) => { b.columns[j] = v; }, ''); th.addEventListener('focus', () => { ED.cell = {b, r: -1, c: j}; }); tr.appendChild(th); });
    const thead = h('thead'); thead.appendChild(tr); tb.appendChild(thead);
  }
  const tbody = h('tbody');
  b.rows.forEach((row, r) => {
    while (row.length < w) row.push(blank());
    const tr = h('tr');
    row.forEach((c, j) => {
      const td = edText(h(j === 0 ? 'th' : 'td', 'tone-' + (c.tone || 'none')), c.text, (v) => { c.text = v; }, '');
      td.addEventListener('focus', () => { ED.cell = {b, r, c: j}; tone.value = c.tone || 'none'; });
      if (ED.keepCell && ED.cell && ED.cell.b === b && ED.cell.r === r && ED.cell.c === j) td.dataset.edFocus = '1';
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  tb.appendChild(tbody);
  const sc = h('div', 'mk-scroll'); sc.appendChild(tb); wrap.appendChild(sc);
  return wrap;
}
/* a line / bar chart: the drawing, and under it the grid of its data (categories across, a row per series) */
function edXY(b) {
  const wrap = h('div');
  const pic = h('div', 'mk-ed-pic');
  const draw = () => { pic.textContent = ''; const c = renderXYChart(Object.assign({}, b, {title: ''})); Array.from(c.children).forEach((n) => { if (n.tagName.toLowerCase() === 'svg' || n.classList.contains('mk-legend')) pic.appendChild(n); }); };
  draw();
  wrap.appendChild(pic);
  const tools = h('div', 're-tbltools');
  const kind = h('select'); [['line', 'ed_k_line'], ['bar', 'ed_k_bar']].forEach(([v, k]) => kind.appendChild(edOpt(v, t(k)))); kind.value = b.kind;
  kind.onchange = () => { edPush(); b.kind = kind.value; edRender(); };
  tools.appendChild(kind);
  const op = (txt, fn) => edBtn(tools, txt, '', () => { edPush(); fn(); edRender(); });
  op('+ ' + t('ed_cat'), () => { b.categories.push(''); b.series.forEach((sr) => sr.points.push({text: '', value: null})); });
  op('− ' + t('ed_cat'), () => { if (b.categories.length <= 1) return; b.categories.pop(); b.series.forEach((sr) => sr.points.pop()); });
  op('+ ' + t('ed_series'), () => { b.series.push({name: '', points: b.categories.map(() => ({text: '', value: null}))}); });
  op('− ' + t('ed_series'), () => { if (b.series.length > 1) b.series.pop(); });
  const unit = edText(h('span', 'mk-ed-unit'), b.unit, (v) => { b.unit = v; draw(); }, t('ed_unit'));
  tools.appendChild(unit);
  wrap.appendChild(tools);
  const tb = h('table', 'mk-table mk-ed-grid');
  const hr = h('tr'); hr.appendChild(h('th', null, ''));
  b.categories.forEach((c, i) => hr.appendChild(edText(h('th'), c, (v) => { b.categories[i] = v; draw(); }, t('ed_cat'))));
  const thead = h('thead'); thead.appendChild(hr); tb.appendChild(thead);
  const tbody = h('tbody');
  b.series.forEach((sr) => {
    const tr = h('tr');
    tr.appendChild(edText(h('th'), sr.name, (v) => { sr.name = v; draw(); }, t('ed_series')));
    sr.points.forEach((pt) => tr.appendChild(edText(h('td'), pt.text, (v, n) => { pt.text = v; pt.value = edNum(v); n.classList.toggle('bad', !!v && pt.value === null); draw(); }, '')));
    tbody.appendChild(tr);
  });
  tb.appendChild(tbody);
  const sc = h('div', 'mk-scroll'); sc.appendChild(tb); wrap.appendChild(sc);
  return wrap;
}
/* horizontal bars: the drawing, and a row per bar (group, label, value, highlighted part) */
function edHBars(b) {
  const wrap = h('div');
  const pic = h('div', 'mk-ed-pic');
  const draw = () => { pic.textContent = ''; const c = renderHBars(Object.assign({}, b, {title: ''})); Array.from(c.children).forEach((n) => pic.appendChild(n)); };
  draw();
  wrap.appendChild(pic);
  const tools = h('div', 're-tbltools');
  edBtn(tools, '+ ' + t('ed_bar'), '', () => { edPush(); const last = b.bars[b.bars.length - 1]; b.bars.push({group: last ? last.group : '', label: '', value: 0, text: '', parts: []}); edRender(); });
  wrap.appendChild(tools);
  const tb = h('table', 'mk-table mk-ed-grid');
  const hr = h('tr'); ['ed_group', 'ed_label', 'ed_value', 'ed_part_name', 'ed_part_value', ''].forEach((k) => hr.appendChild(h('th', null, k ? t(k) : '')));
  const thead = h('thead'); thead.appendChild(hr); tb.appendChild(thead);
  const tbody = h('tbody');
  const share = (bar) => { const pt = bar.parts[0]; if (!pt) return; const v = edNum(pt.text); pt.share = v === null ? null : Math.max(0, Math.min(1, /%/.test(pt.text) ? v / 100 : (bar.value ? v / bar.value : 0))); };
  b.bars.forEach((bar, i) => {
    const tr = h('tr');
    tr.appendChild(edText(h('td'), bar.group, (v) => { bar.group = v; draw(); }, ''));
    tr.appendChild(edText(h('td'), bar.label, (v) => { bar.label = v; draw(); }, ''));
    tr.appendChild(edText(h('td'), bar.text, (v, n) => { bar.text = v; const x = edNum(v); n.classList.toggle('bad', x === null); if (x !== null) bar.value = x; share(bar); draw(); }, ''));
    const part = () => { if (!bar.parts.length) bar.parts.push({name: '', text: '', share: null}); return bar.parts[0]; };
    tr.appendChild(edText(h('td'), (bar.parts[0] || {}).name, (v) => { part().name = v; draw(); }, ''));
    tr.appendChild(edText(h('td'), (bar.parts[0] || {}).text, (v) => { part().text = v; share(bar); draw(); }, ''));
    const x = h('td', 'mk-ed-x'); edBtn(x, '✕', t('ed_delete'), () => { if (b.bars.length <= 1) return; edPush(); b.bars.splice(i, 1); edRender(); });
    tr.appendChild(x);
    tbody.appendChild(tr);
  });
  tb.appendChild(tbody);
  const sc = h('div', 'mk-scroll'); sc.appendChild(tb); wrap.appendChild(sc);
  return wrap;
}
async function edSave() {
  if (!edChanged()) return;
  const btn = document.querySelector('#mkBody .re-save'); if (btn) btn.disabled = true;
  const DL = window.DataLayer, topic = state.topic, ym = state.ym;
  const payload = JSON.parse(edSnap());
  payload.pages.forEach((p, i) => { p.n = i + 1; });
  try {
    if (DL && DL.mode === 'static') {
      await DL.commitFile('macro/incoming/' + topic + '-' + ym + '.edit.json', new TextEncoder().encode(JSON.stringify(payload, null, 2) + '\n'), 'macro: edit ' + topic + ' ' + ym);
      leaveEdit(true);
      toast(t('ed_pending'), DL.actionsUrl ? {text: t('view_actions'), href: DL.actionsUrl()} : null);
      show(topic, ym);
      return;
    }
    const r = await fetch('/api/macro/' + topic + '/' + ym, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)});
    let data = null; try { data = await r.json(); } catch (e) {}
    if (r.status === 401) { location.href = '/login.html?next=' + encodeURIComponent(location.hash); return; }
    if (!r.ok) throw new Error((data && data.error) || (r.status + ' ' + r.statusText));
    leaveEdit(true);
    toast(t('ed_saved'));
    state.indexTopic = null;
    show(topic, ym);
  } catch (e) { toast(e.message || String(e)); edPaint(); }
}

/* ---------------------------------------------------------------- upload dialog */
function buildUploadDialog() {
  const ov = h('div', 'overlay'); ov.id = 'mkOverlay'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
  const panel = h('div', 'ov-panel narrow');
  const head = h('div', 'ov-head'); head.appendChild(h('b')).id = 'mkUpTitle';
  const close = h('button'); close.type = 'button'; close.id = 'mkUpClose'; head.appendChild(close);
  panel.appendChild(head);
  const form = h('form', 'form'); form.id = 'mkForm';
  const drop = h('div', 'drop'); drop.id = 'mkDrop';
  const file = h('input'); file.type = 'file'; file.id = 'mkFile'; file.multiple = true; file.accept = 'image/png,image/jpeg,image/webp,image/gif';
  const dt = h('div', 'drop-txt'); dt.appendChild(h('b')).id = 'mkDropTxt'; dt.appendChild(h('span')).id = 'mkDropTypes';
  drop.appendChild(file); drop.appendChild(dt);
  form.appendChild(drop);
  const listLbl = h('span', 'lbl'); listLbl.id = 'mkOrderLbl'; form.appendChild(listLbl);
  const list = h('div', 'file-list mk-files'); list.id = 'mkFiles'; list.hidden = true; form.appendChild(list);
  const grid = h('div', 'grid2');
  const mk = (id, lblId, control, span) => { const l = h('label', span ? 'span2' : null); l.appendChild(h('span')).id = lblId; control.id = id; l.appendChild(control); grid.appendChild(l); return control; };
  const inTitle = mk('mkUpBrief', 'mkUpBriefLbl', h('input'), true); inTitle.type = 'text';
  const inYear = mk('mkUpYear', 'mkUpYearLbl', h('input')); inYear.type = 'number'; inYear.min = 2000; inYear.max = 2100; inYear.required = true;
  const selMonth = mk('mkUpMonth', 'mkUpMonthLbl', h('select'));
  form.appendChild(grid);
  form.appendChild(h('p', 'hint')).id = 'mkUpHint';
  const foot = h('div', 'form-foot');
  foot.appendChild(h('span', 'form-msg')).id = 'mkUpMsg';
  const cancel = h('button', 'btn ghost'); cancel.type = 'button'; cancel.id = 'mkUpCancel';
  const submit = h('button', 'btn primary'); submit.type = 'submit'; submit.id = 'mkUpSubmit';
  foot.appendChild(cancel); foot.appendChild(submit);
  form.appendChild(foot);
  panel.appendChild(form); ov.appendChild(panel);
  $('view-macro').appendChild(ov);

  file.addEventListener('change', () => { addFiles(file.files); file.value = ''; });
  ['dragenter', 'dragover'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, () => drop.classList.remove('over')));
  drop.addEventListener('drop', (ev) => { ev.preventDefault(); addFiles(ev.dataTransfer.files); });
  document.addEventListener('paste', (ev) => {
    if (!ov.classList.contains('open')) return;
    const fs = Array.from((ev.clipboardData && ev.clipboardData.files) || []).filter((x) => MIME_EXT[x.type]);
    if (fs.length) { ev.preventDefault(); addFiles(fs); }
  });
  [inYear, selMonth].forEach((n) => n.addEventListener('change', paintReplaceHint));
  inYear.addEventListener('input', paintReplaceHint);
  close.addEventListener('click', closeUpload);
  cancel.addEventListener('click', closeUpload);
  ov.addEventListener('click', (ev) => { if (ev.target === ov) closeUpload(); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && ov.classList.contains('open')) closeUpload(); });
  form.addEventListener('submit', submitUpload);
}
/* the slides picked so far, in reading order; the list can be reordered and trimmed */
function addFiles(list) {
  Array.from(list || []).forEach((f) => { if (!state.files.some((x) => x.name === f.name && x.size === f.size)) state.files.push(f); });
  renderFiles();
}
function renderFiles() {
  const box = $('mkFiles'); box.textContent = '';
  box.hidden = !state.files.length; $('mkOrderLbl').hidden = !state.files.length;
  state.files.forEach((f, i) => {
    const row = h('label');
    row.appendChild(h('span', 'mk-fno', String(i + 1)));
    row.appendChild(h('span', 'mk-fname', f.name));
    row.appendChild(h('span', 'sz', Math.max(1, Math.round(f.size / 1024)) + ' KB'));
    const mkBtn = (txt, title, fn, disabled) => { const b = h('button', 'rm', txt); b.type = 'button'; b.title = title; b.disabled = !!disabled; b.addEventListener('click', fn); row.appendChild(b); };
    mkBtn('▲', t('up'), () => { state.files.splice(i - 1, 0, state.files.splice(i, 1)[0]); renderFiles(); }, i === 0);
    mkBtn('▼', t('down'), () => { state.files.splice(i + 1, 0, state.files.splice(i, 1)[0]); renderFiles(); }, i === state.files.length - 1);
    mkBtn('✕', t('remove'), () => { state.files.splice(i, 1); renderFiles(); });
    box.appendChild(row);
  });
}
function paintUploadDialog() {
  if (!$('mkOverlay')) return;
  $('mkUpTitle').textContent = t('up_title'); $('mkUpClose').textContent = t('close');
  $('mkDropTxt').textContent = t('up_drop'); $('mkDropTypes').textContent = t('up_types');
  $('mkOrderLbl').textContent = t('up_order');
  $('mkUpBriefLbl').textContent = t('up_brief'); $('mkUpBrief').placeholder = t('up_brief_ph');
  $('mkUpYearLbl').textContent = t('year'); $('mkUpMonthLbl').textContent = t('month');
  $('mkUpCancel').textContent = t('cancel'); $('mkUpSubmit').textContent = t('submit');
  const selMonth = $('mkUpMonth'), cur = selMonth.value;
  selMonth.textContent = '';
  for (let m = 1; m <= 12; m++) { const o = h('option', null, monthName(m)); o.value = String(m); selMonth.appendChild(o); }
  if (cur) selMonth.value = cur;
  renderFiles(); paintReplaceHint();
}
function uploadTarget() {
  const year = Number($('mkUpYear').value), month = Number($('mkUpMonth').value);
  return {year, month, ym: year + '-' + String(month).padStart(2, '0')};
}
function paintReplaceHint() {
  const hint = $('mkUpHint'); if (!hint) return;
  const exists = months().includes(uploadTarget().ym);
  hint.textContent = exists ? t('up_replace') : t('up_hint');
}
function setMsg(text, cls) { const m = $('mkUpMsg'); m.className = 'form-msg' + (cls ? ' ' + cls : ''); m.textContent = text || ''; }
function openUpload() {
  // the weekly updates are reports of the panel: its upload dialog (a file, or "Generate with AI"
  // on the week's broker reports) asks for the date of the update
  if (fileTopic()) { if (window.AIDPanel) window.AIDPanel.openUpload(topicSector()); return; }
  const now = new Date();
  $('mkUpYear').value = now.getFullYear(); $('mkUpMonth').value = String(now.getMonth() + 1);
  $('mkUpBrief').value = ''; state.files = []; renderFiles(); setMsg('');
  $('mkUpSubmit').disabled = false;
  paintReplaceHint();
  $('mkOverlay').classList.add('open');
  document.body.style.overflow = 'hidden';
}
function closeUpload() {
  $('mkOverlay').classList.remove('open');
  if (!document.querySelector('.overlay.open')) document.body.style.overflow = '';
}
async function submitUpload(ev) {
  ev.preventDefault();
  const files = state.files, tg = uploadTarget(), title = $('mkUpBrief').value.trim();
  if (!files.length) { setMsg(t('up_need_file'), 'err'); return; }
  if (files.some((f) => !MIME_EXT[f.type])) { setMsg(t('up_bad_type'), 'err'); return; }
  if (files.some((f) => f.size > MAX_BYTES)) { setMsg(t('up_too_big'), 'err'); return; }
  if (!(tg.year >= 2000 && tg.year <= 2100)) { setMsg(t('up_year'), 'err'); return; }
  const DL = window.DataLayer, btn = $('mkUpSubmit');
  btn.disabled = true;
  try {
    if (DL && DL.mode === 'static') {
      setMsg(t('up_saving'));
      for (let i = 0; i < files.length; i++) {
        const name = state.topic + '-' + tg.ym + '-' + String(i + 1).padStart(2, '0') + '.' + MIME_EXT[files[i].type];
        await DL.commitFile('macro/incoming/' + name, new Uint8Array(await files[i].arrayBuffer()), 'macro: upload ' + name);
      }
      await DL.commitFile('macro/incoming/' + state.topic + '-' + tg.ym + '.meta.json', new TextEncoder().encode(JSON.stringify({title}, null, 2) + '\n'), 'macro: upload ' + state.topic + ' ' + tg.ym);
      setMsg(t('up_pending'), 'ok');
      toast(t('up_pending'), DL.actionsUrl ? {text: t('view_actions'), href: DL.actionsUrl()} : null);
    } else {
      setMsg(t('up_working', {n: files.length}));
      const fd = new FormData();
      files.forEach((f) => fd.append('files', f, f.name));
      fd.append('year', String(tg.year)); fd.append('month', String(tg.month)); fd.append('title', title); fd.append('topic', state.topic);
      const r = await fetch('/api/macro/upload', {method: 'POST', body: fd});
      let data = null; try { data = await r.json(); } catch (e) {}
      if (r.status === 401) { location.href = '/login.html?next=' + encodeURIComponent(location.hash); return; }
      if (!r.ok) throw new Error((data && data.error) || (r.status + ' ' + r.statusText));
      await loadIndex(true);
      closeUpload();
      toast(t('up_done', {n: data.pages, month: monthLabel(tg.ym)}));
      if (location.hash === '#/macro/' + state.topic + '/' + tg.ym) show(state.topic, tg.ym); else go(tg.ym);
    }
  } catch (e) { setMsg(e.message || String(e), 'err'); }
  finally { btn.disabled = false; }
}

/* ---------------------------------------------------------------- panel integration */
async function openLatest() {
  const seq = ++state.seq;
  state.topic = DEFAULT_TOPIC;
  try { await loadIndex(true); } catch (e) { state.index = null; }
  if (seq !== state.seq || location.hash.replace(/\/$/, '') !== '#/macro') return;  // the reader moved on meanwhile
  const latest = (state.weekly || [])[0];  // newest first, as the tiles show them
  if (latest) { location.replace(latest.href || '#/r/' + latest.id); return; }  // replaces #/macro in the history
  return show(DEFAULT_TOPIC, null);
}
function toLang(lang) { return lang === 'cn' || lang === 'zh' ? 'cn' : 'en'; }
window.MacroMarket = {
  // every visit lists the reports as they are now (a report uploaded since the last visit appears)
  // the Macro / Market tab itself (#/macro, no topic) opens the latest macro analysis: a report in
  // the reader or a slide brief on its page; its Return leads to the Macro analysis tiles
  mount(lang, topic, ym) {
    state.lang = toLang(lang); state.indexTopic = null;
    return topic ? show(topic, ym || null) : openLatest();
  },
  invalidate() { state.indexTopic = null; },
  // a brief being edited: leaving the page asks first (false: stay, the address is put back)
  canLeave() { if (!ED.on || location.hash === ED.hash) return true; if (leaveEdit()) return true; history.replaceState(null, '', ED.hash); return false; },
  hasChanges() { return edChanged(); },  // the panel's reports changed: reload the list on the next showing
  setLanguage(lang) {
    const next = toLang(lang);
    if (next === state.lang) return;
    state.lang = next;
    state.indexTopic = null;  // the lists show the edition in the new language
    if (state.built && !$('view-macro').hidden) show(state.topic, state.ym);
  },
};
})();
