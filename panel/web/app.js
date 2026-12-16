/* Junson Capital — AID Research Panel (frontend)
   Routes:  #/                 research dashboard
            #/s/<sector>       opens the latest report of that sector in the current language
            #/portfolio        portfolio management dashboard (the same page for the portfolio funds)
            #/portfolio/s/<id> opens the latest report of that fund
            #/macro[/<topic>]           Macro / Market: macro analysis, weekly updates and special topics, dated reports (macro/web/macro.js)
            #/r/<id>[/anchor]  report reader (any space; the space follows the report's sector)
   Only full reports in the current UI language are ever listed.
   Two "spaces" share this code (see SPACES): the research sectors (space "research", the
   default) and the portfolio funds ("portfolio"). A sector's `space` field says which dashboard
   lists it.
*/
(function(){
'use strict';

const $ = (id) => document.getElementById(id);
const state = {
  lang: 'cn', docLang: 'cn',  // Chinese unless the visitor switched (aid_lang2 in localStorage; the old aid_lang key is ignored so the default applies once)
  sectors: [], reports: [],
  meta: {current_year: new Date().getFullYear(), current_quarter: Math.floor(new Date().getMonth()/3)+1},
  view: 'dash', space: 'research', section: 'internal', sectorId: null, reportId: null, report: null,
  exhibits: [], lbIndex: -1, zoom: {s:1, tx:0, ty:0, fit:1},
  editing: null,
};

/* ---------------------------------------------------------------- helpers */
function el(tag, cls, text){
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = text;
  return n;
}
function t(key, vars){
  const dict = window.I18N[state.lang] || window.I18N.en;
  let s = dict[key] !== undefined ? dict[key] : (window.I18N.en[key] !== undefined ? window.I18N.en[key] : key);
  if (vars) Object.keys(vars).forEach(k => { s = s.split('{' + k + '}').join(vars[k]); });
  return s;
}
function toast(msg){
  const n = $('toast');
  n.textContent = msg; n.classList.add('show');
  clearTimeout(n._tm); n._tm = setTimeout(() => n.classList.remove('show'), 2000);
}
const DL = window.DataLayer;
/* AI (local server only): config from /api/ai/config, the upload dialog's mode, the running
   generation job, and one chat thread per report */
const AI = {config: null, mode: 'file', space: null, files: [], dir: null, job: null, timer: null, threads: {}};
function aiOn(){ return DL.mode === 'api' && !!(AI.config && AI.config.enabled); }
/* a write in static mode lands as a commit; the site shows it after the workflow rebuilds */
function afterWrite(res){
  if (res && res.pending){
    const n = $('toast'); n.innerHTML = '';
    n.appendChild(document.createTextNode(t('pending_saved') + ' '));
    const a = el('a', null, t('view_actions')); a.href = DL.actionsUrl(); a.target = '_blank'; a.style.color = '#9FC4F0';
    n.appendChild(a);
    n.classList.add('show'); clearTimeout(n._tm); n._tm = setTimeout(() => n.classList.remove('show'), 9000);
    return true;
  }
  return false;
}
function handleErr(e){
  if (e && e.needLogin){ if (e.redirect) location.href = e.redirect + '?next=' + encodeURIComponent(location.hash); else showLogin(); return; }
  toast(e.message || String(e));
}
function fmtDate(iso){
  if (!iso) return '—';
  try { return new Date(iso).toLocaleDateString(state.lang === 'cn' ? 'zh-CN' : 'en-US', {year:'numeric', month:'short', day:'numeric'}); }
  catch (e) { return iso; }
}
function sectorName(s){ return (state.lang === 'cn' ? (s.name_cn || s.name_en) : (s.name_en || s.name_cn)) || s.id; }
function sectorCoverage(s){ const c = state.lang === 'cn' ? (s.coverage_cn && s.coverage_cn.length ? s.coverage_cn : s.coverage_en) : (s.coverage_en && s.coverage_en.length ? s.coverage_en : s.coverage_cn); return (c || []).join(' / '); }
function sectorById(id){ return state.sectors.find(s => s.id === id) || null; }
function periodKey(p){ const m = /^(\d)Q(\d{4})$/.exec(p || ''); return m ? (+m[2])*10 + (+m[1]) : 0; }
function otherLang(){ return state.docLang === 'cn' ? 'en' : 'cn'; }
function nav(hash){ if (location.hash === hash) route(); else location.hash = hash; window.scrollTo({top:0}); }
function hashReport(id, anchor){ return '#/r/' + id + (anchor ? '/' + anchor : ''); }
/* spaces: which dashboard a sector belongs to. Each has its own routes and strings; the order
   here is the order of the parts of data/sectors.json (the tab order is set in buildNav) */
const SPACES = {
  research:  {hash: '#/research',  sectorHash: '#/s/',           title: 'dash_title', sub: 'dash_sub', sectors: 'sectors',    nav: 'nav_panel'},
  // the portfolio space has two sub-sectors (the tabs of every fund's page); every portfolio report carries one in meta.section
  portfolio: {hash: '#/portfolio', sectorHash: '#/portfolio/s/', title: 'pm_title',   sub: 'pm_sub',   sectors: 'pm_sectors', nav: 'nav_portfolio', sections: ['internal', 'quarterly']},
  // the Macro / Market weekly updates are reports of the sector "macro_weekly"; the macro view
  // lists them (#/macro/weekly) and the reader opens them like any report
  macro:     {hash: '#/macro/weekly', sectorHash: '#/macro/weekly', title: 'mk_title', sub: 'mk_sub', sectors: 'nav_macro', nav: 'nav_macro'},
};
const SPACE_IDS = Object.keys(SPACES);
function spaceOf(sectorId){ const s = sectorById(sectorId); return (s && SPACES[s.space]) ? s.space : 'research'; }
function spaceSectors(space){ const sp = space || state.space; return state.sectors.filter(s => ((SPACES[s.space] ? s.space : 'research') === sp)); }
function spaceTitle(space){ return t(SPACES[space || state.space].title); }
function sections(space){ return SPACES[space || state.space].sections || null; }
function sectionName(sec){ return t('sec_' + sec); }
function hashDash(space){ return SPACES[space || state.space].hash; }
/* a fund's page: #/portfolio[/<section>]/s/<id>. Without a section the fund opens on its first tab that has a report */
/* the Macro / Market sectors each have a tab of the macro view */
const MACRO_TOPIC_OF = {macro_analysis: 'analysis', macro_weekly: 'weekly', macro_topics: 'topics'};
function hashSector(id, section){
  const sp = spaceOf(id);
  if (sp === 'macro') return '#/macro/' + (MACRO_TOPIC_OF[id] || 'weekly');
  return SPACES[sp].hash.replace(/\/$/, '') + (sections(sp) && section ? '/' + section : '') + '/s/' + id;
}
/* in a space with sub-sectors (portfolio management) every report belongs to one: its `section`
   (AID analysis or quarterly updates; reports saved without one count as the first). The funds
   themselves belong to the space as a whole, and a fund's page has one tab per sub-sector. */
function sectionOfReport(r){ const secs = sections(spaceOf(r.sector)); return secs ? (secs.includes(r.section) ? r.section : secs[0]) : ''; }
function inSection(r){ return !sections() || sectionOfReport(r) === state.section; }
/* a fund's full reports in every sub-sector: the dashboard card, and which tab the fund opens on */
function fundReports(sectorId){ return state.reports.filter(r => r.sector === sectorId && r.nature === 'full'); }
function escapeHtml(s){ return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function byUploaded(a, b){ return (b.uploaded_at || '').localeCompare(a.uploaded_at || ''); }
/* a table cell that holds figures ($1,009.1 · −4.1pp · 3.2x · 117亿美元 · Jul-23 · n/a), drawn centred in
   its column; a cell with words in it (S+550 @ 95.0, 已收购资产 81 亿美元) stays on the left */
const NUM_SYM = /[\s$€£¥%+\-−–—~≈<>≤≥()[\],.:/'‘’*→↑↓×#@†‡]+/g;
const NUM_TOK = /\b(?:us|usd|eur|gbp|rmb|cny|hkd?|bn|tn|mm|mn|m|k|b|x|bps?|pp|pts?|yrs?|years?|mos?|months?|qoq|yoy|ytd|ltm|sofr?|s|e|f|q|h|fy|cy|nav|jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)\b/gi;
const NUM_CJK = /[亿万千百美元倍年月日个约分点]/g;
function isNumCell(s){
  s = String(s == null ? '' : s).trim();
  if (/^(?:[-–—]|n\/?a|nm|n\.m\.)$/i.test(s)) return true;
  if (s.length > 30 || !/\d/.test(s)) return false;
  return !s.replace(/\d/g, ' ').replace(NUM_SYM, ' ').replace(NUM_TOK, ' ').replace(NUM_CJK, ' ').trim();
}
/* the columns whose body cells are mostly figures: their heading is centred over them as well */
function numColumns(rows, first){
  const yes = [], all = [];
  rows.slice(first).forEach(r => r.forEach((c, j) => {
    if (!String(c == null ? '' : c).trim()) return;
    all[j] = (all[j] || 0) + 1;
    if (isNumCell(c)) yes[j] = (yes[j] || 0) + 1;
  }));
  return all.map((n, j) => (yes[j] || 0) * 2 >= n);
}
function nReports(n){ return n === 1 && state.lang === 'en' ? '1 report' : t('reports_in_lang', {n}); }

/* full reports in the current report language (state.docLang follows the UI language unless switched
   in the reader); in the current sub-sector, or, with all, in every sub-sector (the dashboard) */
function langReports(lang, all){ return state.reports.filter(r => (all || inSection(r)) && r.nature === 'full' && r.language === (lang || state.docLang)); }
function findReport(sector, period, lang, nature){ return state.reports.find(r => inSection(r) && r.sector === sector && r.period === period && r.language === lang && r.nature === nature) || null; }
/* a fund's reports come in one language (whatever the manager sends), so a portfolio fund whose
   reports are not in the current report language falls back to the language it has; research
   sectors keep the EN / 中文 editions apart */
function sectorReports(sectorId, lang, all){
  const mine = langReports(lang, all).filter(r => r.sector === sectorId);
  if (mine.length || lang || spaceOf(sectorId) !== 'portfolio') return mine;
  return state.reports.filter(r => (all || inSection(r)) && r.nature === 'full' && r.sector === sectorId);
}
function latestOf(list){ return list.slice().sort(byUploaded)[0] || null; }
/* the same report in the other language: its translation or the original it was translated from;
   else the edition uploaded in that language (the same quarter and type; for a weekly update,
   the same date; special topics and macro analyses are told apart only by the translation link) */
function twinOf(meta, lang){
  if (!meta) return null;
  const linked = state.reports.find(r => r.id !== meta.id && r.language === lang && (r.translated_from === meta.id
    || r.id === meta.translated_from || (meta.translated_from && r.translated_from === meta.translated_from)));
  if (linked) return linked;
  // an AID analysis is one of several in its quarter: only its own translation is its other language
  if (meta.section === 'internal') return null;
  if (meta.date){
    if (meta.sector !== 'macro_weekly') return null;
    return state.reports.find(r => r.sector === meta.sector && r.date === meta.date && r.language === lang && r.nature === meta.nature) || null;
  }
  return findReport(meta.sector, meta.period, lang, meta.nature) || findReport(meta.sector, meta.period, lang, 'full');
}
/* the switch asked for a language the report does not have yet: Claude translates it now */
let translating = false;
async function translateNow(meta){
  if (translating) return;
  translating = true;
  toast(t('translating'));
  try {
    const twin = await DL.translate(meta.id);
    await loadAll();
    state.docLang = twin.language;
    try { localStorage.setItem('aid_doclang', state.docLang); } catch (e) {}
    nav(hashReport(twin.id));
  } catch (e) { if (e.needLogin) handleErr(e); else toast(t('translate_failed') + ': ' + e.message); }
  finally { translating = false; }
}
function canTranslate(){ return DL.mode === 'api' && typeof DL.translate === 'function'; }
/* a sector's report count = number of quarters it covers; languages and full/summary editions of one quarter count once */
function sectorQuarters(sectorId, all){ return new Set(state.reports.filter(r => (all || inSection(r)) && r.sector === sectorId).map(r => r.year + '-' + r.quarter)).size; }
/* a fund marked as exited sits in the grey section below the grid */
function isExited(s){ return s.status === 'exited'; }

/* ---------------------------------------------------------------- i18n + theme */
function applyI18n(){
  document.documentElement.lang = state.lang === 'cn' ? 'zh-CN' : 'en';
  // the news tracker (news.js) translates its own labels; only its hero uses panel keys
  document.querySelectorAll('[data-i18n]').forEach(n => {
    const k = n.getAttribute('data-i18n');
    if (n.closest('#view-news') && !(k in window.I18N.en)) return;
    n.textContent = t(k);
  });
  document.querySelectorAll('[data-ph]').forEach(n => { n.placeholder = t(n.getAttribute('data-ph')); });
  document.querySelectorAll('[data-title]').forEach(n => { n.title = t(n.getAttribute('data-title')); });
  setToggle('langToggle', state.lang === 'cn', false);
}
/* a flip switch: `right` selects the second option; disabled when the other option is unavailable */
function setToggle(id, right, disabled){
  const tg = $(id);
  tg.classList.toggle('right', !!right);
  const spans = tg.querySelectorAll('span');
  spans[0].classList.toggle('on', !right);
  spans[1].classList.toggle('on', !!right);
  tg.disabled = !!disabled;
}
/* interface language only; the report language is switched inside the reader */
function setLang(l){
  if (l === state.lang) return;
  state.lang = l;
  try { localStorage.setItem('aid_lang2', l); } catch (e) {}
  applyI18n();
  if (window.NewsTracker) window.NewsTracker.setLanguage(l);
  if (window.FundFactors) window.FundFactors.setLanguage(l);
  if (window.MacroMarket) window.MacroMarket.setLanguage(l);
  route();
}
/* switch the report language only (the in-page EN / 中文 switch) */
function setDocLang(l){
  state.docLang = l;
  try { localStorage.setItem('aid_doclang', l); } catch (e) {}
  if (state.view === 'art' && state.sectorId){
    const cur = state.report && state.report.meta;
    const twin = twinOf(cur, l);
    if (twin) nav(hashReport(twin.id));
    else if (cur && canTranslate()) translateNow(cur);
    else nav(hashSector(state.sectorId, state.section));
    return;
  }
  route();
}

/* ---------------------------------------------------------------- data */
async function loadAll(){
  const {sectors, reports, meta} = await DL.load();
  state.sectors = sectors; state.reports = reports; state.meta = meta;
  state.loadedAt = Date.now();
  // the Macro / Market view keeps its own list of the dated reports: it reloads it on its next showing
  if (window.MacroMarket && window.MacroMarket.invalidate) window.MacroMarket.invalidate();
  $('logoutBtn').hidden = !meta.auth;
  $('tokenBtn').hidden = DL.mode !== 'static';
  $('dlBtn').hidden = !DL.canDownload();
  if (DL.aiConfig && !AI.config){ try { AI.config = await DL.aiConfig(); } catch (e) { AI.config = null; } }
  $('aiFab').hidden = !aiOn();
  buildNav();
}

/* ---------------------------------------------------------------- nav */
const FUNDPITCH_URL = 'https://gallon00920.github.io/fund-pitch/';
function buildNav(){
  const n = $('mainnav');
  n.innerHTML = '';
  // tab order: fund key factors, portfolio management, the news tracker, the research panel
  // (dashboard + sector reports), then macro / market (slide briefs); sectors are opened from
  // the cards on the dashboard
  const isPanel = state.view !== 'news' && state.view !== 'factors' && state.view !== 'macro';
  const tab = (label, active, hash) => {
    const b = el('button', active ? 'active' : '', label);
    b.type = 'button'; b.addEventListener('click', () => nav(hash));
    n.appendChild(b);
  };
  const spaceBtn = (sp) => tab(t(SPACES[sp].nav), isPanel && state.space === sp, SPACES[sp].hash);
  tab(t('nav_factors'), state.view === 'factors', '#/factors');
  spaceBtn('portfolio');
  tab(t('nav_news'), state.view === 'news', '#/news');
  spaceBtn('research');
  SPACE_IDS.filter(sp => sp !== 'research' && sp !== 'portfolio' && sp !== 'macro').forEach(spaceBtn);
  tab(t('nav_macro'), state.view === 'macro' || (isPanel && state.space === 'macro'), '#/macro');
  // the Fund Pitch site, beside Macro / Market: this server shows its investor page at /fund-pitch/
  // (kept the same as github.io, with a tab back here); the GitHub Pages copy links to github.io
  const fp = el('button', '', t('nav_fundpitch'));
  fp.type = 'button';
  fp.addEventListener('click', () => {
    try { localStorage.setItem('jc-lang', state.lang === 'cn' ? 'sc' : 'en'); } catch (e) {}  // it opens in this language
    location.href = DL.mode === 'static' ? FUNDPITCH_URL : '/fund-pitch/';
  });
  n.appendChild(fp);
  // "Upload report" sits on the dashboard beside the sector list and in a report page's crumb bar
}

/* ---------------------------------------------------------------- dashboard */
function renderDash(space){
  showView('dash');
  state.space = space || state.space || 'research';
  state.sectorId = null; state.reportId = null; state.report = null;
  buildNav();
  // the hero and the section title name the space (research sectors, portfolio funds, ...)
  const sp = SPACES[state.space];
  $('dashTitle').textContent = spaceTitle();
  $('dashSub').textContent = t(sp.sub);
  $('dashSectorsH').textContent = t(sp.sectors);
  // the sub-sectors (portfolio management) are the tabs of each fund's page, not of the dashboard
  const secs = sections();
  $('dashTabs').hidden = true;
  const grid = $('sectorCards');
  grid.innerHTML = '';
  const exitedBox = $('exitedFunds'), exitedGrid = $('exitedCards');
  exitedGrid.innerHTML = '';
  // every fund of the space (a new fund shows at once, with "Upload the first report"); exited funds go below
  const shown = spaceSectors();
  const active = shown.filter(s => !isExited(s));
  if (active.some(s => s.category)){
    // funds grouped by strategy category, all on one page: one labelled band of cards per category
    const groups = categoryGroups(active);
    groups.forEach(g => {
      const head = el('div', 'cat-head');
      head.style.setProperty('--cat', g.color);
      head.appendChild(el('b', null, g.label));
      head.appendChild(el('span', 'cat-n', nFunds(g.sectors.length)));
      grid.appendChild(head);
      g.sectors.forEach(s => { const c = sectorCard(s, false); c.classList.add('cat'); c.style.setProperty('--cat', g.color); grid.appendChild(c); });
    });
  } else {
    active.forEach(s => grid.appendChild(sectorCard(s, false)));
  }
  if (secs && !active.length) grid.appendChild(el('div', 'empty-note', t('no_funds_section')));
  const ph = el('button', 'scard ph'); ph.type = 'button';
  ph.appendChild(el('div', 'plus', '+'));
  ph.appendChild(el('b', null, t('manage_sectors')));
  ph.addEventListener('click', () => openSectorManager());
  grid.appendChild(ph);
  const exited = secs ? shown.filter(isExited) : [];
  exitedBox.hidden = !exited.length;
  exited.forEach(s => exitedGrid.appendChild(sectorCard(s, true)));
  renderRecent(langReports(null, true).filter(r => spaceOf(r.sector) === state.space).sort(byUploaded).slice(0, 6));
  document.title = spaceTitle() + ' | Junson Capital';
}
/* the strategy categories of portfolio funds, in display order (all bands in the site blue); a
   category not listed here still gets a band, a fund without one goes under "Other" */
const CATEGORIES = [
  ['Private Credit', 'cat_private_credit', '#0C2B4E'],
  ['ABF', 'cat_abf', '#0C2B4E'],
  ['Structure Credit', 'cat_structure_credit', '#0C2B4E'],
  ['Alternative Yield', 'cat_alt_yield', '#0C2B4E'],
  ['Real Asset', 'cat_real_asset', '#0C2B4E'],
  ['Real Estate', 'cat_real_estate', '#0C2B4E'],
];
function categoryLabel(name){ const c = CATEGORIES.find(x => x[0] === name); return c ? t(c[1]) : (name || t('cat_other')); }
function categoryGroups(sectors){
  const by = new Map();
  sectors.forEach(s => { const k = s.category || ''; if (!by.has(k)) by.set(k, []); by.get(k).push(s); });
  const order = CATEGORIES.map(c => c[0]).concat(Array.from(by.keys()).filter(k => k && !CATEGORIES.some(c => c[0] === k)), ['']);
  return order.filter(k => by.has(k)).map(k => {
    const c = CATEGORIES.find(x => x[0] === k);
    return {key: k, label: categoryLabel(k), color: '#0C2B4E', sectors: by.get(k)};
  });
}
function nFunds(n){ return n === 1 && state.lang === 'en' ? '1 fund' : t('n_funds', {n}); }
/* one sector / fund card. In the portfolio space it carries a small action: mark the fund as
   exited (it moves to the grey section below) or, on a grey card, set it active again */
function sectorCard(s, exited){
  const mine = sectorReports(s.id, null, true);
  const latest = mine.slice().sort((a, b) => b.period_key - a.period_key)[0];
  const periods = new Set(mine.map(r => r.period));
  const card = el('button', 'scard' + (exited ? ' exited' : '')); card.type = 'button';
  const top = el('div', 'sc-top');
  top.appendChild(el('span', 'sc-code', s.code || s.id.slice(0,3).toUpperCase()));
  top.appendChild(el('span', 'sc-q', latest ? (latest.period + ' ' + t('latest')) : t('no_reports_yet')));
  card.appendChild(top);
  card.appendChild(el('b', null, sectorName(s)));
  const cov = sectorCoverage(s);
  // the other-language name, unless it is the same (fund names stay as they are)
  const other = state.lang === 'cn' ? (s.name_en || '') : (s.name_cn || '');
  card.appendChild(el('span', 'sc-cov', [other !== sectorName(s) ? other : '', cov].filter(Boolean).join(' · ')));
  const bd = el('div', 'sc-badges');
  if (latest){
    Array.from(periods).sort((a, b) => periodKey(b) - periodKey(a)).slice(0, 4).forEach(p => bd.appendChild(el('span', 'bdg', p)));
  } else bd.appendChild(el('span', 'bdg', t('coming_soon')));
  card.appendChild(bd);
  const nq = sectorQuarters(s.id, true);
  const foot = el('div', 'sc-foot');
  foot.appendChild(el('span', 'sc-go', (nq ? (t('enter') + ' · ' + nReports(nq)) : t('upload_first')) + ' ›'));
  if (sections()){
    const act = el('span', 'sc-act', exited ? t('set_active') : t('mark_exited'));
    act.setAttribute('role', 'button'); act.tabIndex = 0;
    const go = ev => { ev.stopPropagation(); ev.preventDefault(); setFundStatus(s, exited ? 'active' : 'exited'); };
    act.addEventListener('click', go);
    act.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') go(ev); });
    foot.appendChild(act);
  }
  card.appendChild(foot);
  card.addEventListener('click', () => nav(hashSector(s.id)));
  return card;
}
async function setFundStatus(s, status){
  try {
    await commitSectors(spaceSectors().map(x => x.id === s.id ? Object.assign({}, x, {status}) : x));
    toast(t(status === 'exited' ? 'fund_exited' : 'fund_active'));
    if (state.view === 'dash') renderDash();
  } catch (e) { handleErr(e); }
}
function renderRecent(list){
  const box = $('dashRecent');
  box.innerHTML = '';
  if (!list.length){ box.appendChild(el('div', 'empty', t('no_reports_yet'))); return; }
  list.forEach(m => {
    const s = sectorById(m.sector);
    const c = el('button', 'more-item'); c.type = 'button';
    const k = el('span', 'mi-k');
    k.appendChild(el('span', 'bdg period', m.period));
    k.appendChild(document.createTextNode((s ? sectorName(s) : m.sector)));
    c.appendChild(k);
    c.appendChild(el('span', 'mi-t', m.title));
    c.appendChild(el('span', 'mi-d', fmtDate(m.uploaded_at) + ' · ' + (m.source_name || '')));
    c.addEventListener('click', () => nav(hashReport(m.id)));
    box.appendChild(c);
  });
}

/* ---------------------------------------------------------------- sector → latest report */
function openSector(id, section){
  const s = sectorById(id);
  if (!s){ nav(hashDash()); return; }
  state.space = spaceOf(id);
  const secs = sections();
  if (secs){
    // the tab asked for, else the first sub-sector the fund has a report in (AID analysis before
    // quarterly updates), or the first tab when it has none
    const has = secs.filter(sec => fundReports(id).some(r => sectionOfReport(r) === sec));
    state.section = secs.includes(section) ? section : (has[0] || secs[0]);
  }
  // a portfolio fund or a research sector opens on its quarters (one band per year)
  if (secs || state.space === 'research'){ renderFundHome(s); return; }
  const latest = latestOf(sectorReports(id));
  if (latest){ history.replaceState(null, '', hashReport(latest.id)); renderReport(latest.id, null); return; }
  renderEmpty(s, null);
}
/* the header's year / quarter pickers and switches belong to a report; the fund page hides them */
function readerChrome(on){
  $('pickers').hidden = !on; $('typeToggle').hidden = !on; $('docLangToggle').hidden = !on;
  $('fundHome').hidden = true;
}
/* a fund's page in portfolio management (or a research sector's): every quarter it has in this sub-sector as a card, newest
   first, grouped in one band per year (as the funds are grouped by strategy on the dashboard). A
   card opens that quarter's report, in the reader's language and the full edition when there is one. */
function renderFundHome(s){
  const list = state.reports.filter(r => r.sector === s.id && inSection(r));
  if (!list.length){ renderEmpty(s, null); return; }
  state.sectorId = s.id; state.reportId = null; state.report = null; state.exhibits = [];
  showView('art');
  buildNav();
  buildFundTabs(s);
  $('crumbPath').textContent = sectorName(s);
  readerChrome(false);
  $('titleRow').hidden = true; $('toolbar').hidden = true; $('docGrid').hidden = true; $('emptyReader').hidden = true;
  const home = $('fundHome'); home.hidden = false; home.innerHTML = '';
  // one card per quarter; in AID analysis one card per report (a quarter can hold several), its
  // translations with it, newest upload first. Only a space with sub-sectors has an AID analysis:
  // a research sector has none (state.section then holds whatever was last set), so it is always
  // one card per quarter, with its full / summary and EN / 中文 editions inside
  const many = !!sections() && state.section === 'internal';
  const byQ = new Map();
  list.forEach(r => {
    const k = many ? (r.translated_from || r.id) : r.year * 10 + r.quarter;
    if (!byQ.has(k)) byQ.set(k, []); byQ.get(k).push(r);
  });
  const qOf = k => { const r = byQ.get(k)[0]; return r.year * 10 + r.quarter; };
  const upOf = k => byQ.get(k).map(r => r.uploaded_at || '').sort().pop();
  const grid = el('div', 'sector-cards fh-grid');
  // the upload card closes the newest year's band, where the next quarter will go
  const ph = el('button', 'scard ph'); ph.type = 'button';
  ph.appendChild(el('div', 'plus', '+'));
  ph.appendChild(el('b', null, t('upload_report')));
  ph.addEventListener('click', () => openUpload(s.id));
  Array.from(new Set(list.map(r => r.year))).sort((a, b) => b - a).forEach((y, i) => {
    const qs = Array.from(byQ.keys()).filter(k => Math.floor(qOf(k) / 10) === y)
      .sort((a, b) => (qOf(b) - qOf(a)) || upOf(b).localeCompare(upOf(a)));
    const head = el('div', 'cat-head');
    head.appendChild(el('b', null, String(y)));
    head.appendChild(el('span', 'cat-n', many ? nReports(qs.length) : t('n_quarters', {n: qs.length})));
    grid.appendChild(head);
    qs.forEach(k => grid.appendChild(quarterCard(byQ.get(k))));
    if (i === 0) grid.appendChild(ph);
  });
  home.appendChild(grid);
  document.title = [sectorName(s), sections() ? sectionName(state.section) : '', spaceTitle()].filter(Boolean).join(' — ') + ' | Junson Capital';
}
function quarterCard(eds){
  // the full report in the page's language, else the best edition there is
  const best = latestOf(eds.filter(r => r.nature === 'full' && r.language === state.lang)) || bestEdition(eds, null);
  const card = el('button', 'scard qcard'); card.type = 'button';
  const top = el('div', 'sc-top');
  top.appendChild(el('span', 'sc-code', 'Q' + best.quarter));
  // a fund's quarterly update and a research sector's report are named by their quarter alone;
  // an AID analysis keeps its title
  const quarterly = spaceOf(best.sector) === 'research' || sectionOfReport(best) === 'quarterly';
  if (!quarterly) top.appendChild(el('span', 'sc-q', best.period));
  card.appendChild(top);
  card.appendChild(el('b', null, quarterly
    ? (state.lang === 'cn' ? best.year + ' 年第 ' + best.quarter + ' 季度' : 'Q' + best.quarter + ' ' + best.year)
    : best.title));
  const newest = eds.slice().sort(byUploaded)[0];
  const pages = best.stats && best.stats.pages;
  card.appendChild(el('span', 'sc-cov', [t('uploaded') + ' ' + fmtDate(newest.uploaded_at), pages ? t('n_pages', {n: pages}) : ''].filter(Boolean).join(' · ')));
  const bd = el('div', 'sc-badges');
  if (eds.some(r => r.nature === 'full')) bd.appendChild(el('span', 'bdg', t('full')));
  if (eds.some(r => r.nature === 'summary')) bd.appendChild(el('span', 'bdg', t('summary')));
  if (eds.some(r => r.language === 'en')) bd.appendChild(el('span', 'bdg', 'EN'));
  if (eds.some(r => r.language === 'cn')) bd.appendChild(el('span', 'bdg', '中文'));
  card.appendChild(bd);
  const foot = el('div', 'sc-foot');
  foot.appendChild(el('span', 'sc-go', t('open_report') + ' ›'));
  card.appendChild(foot);
  card.addEventListener('click', () => nav(hashReport(best.id)));
  return card;
}
/* a fund's page (portfolio management): one tab per sub-sector, with the number of quarters it
   holds; a tab opens the fund's newest report there, or the empty reader with its upload button */
function buildFundTabs(s){
  const secs = sections(), tabs = $('fundTabs');
  tabs.innerHTML = ''; tabs.hidden = !secs;
  if (!secs) return;
  secs.forEach(sec => {
    const n = new Set(state.reports.filter(r => r.sector === s.id && sectionOfReport(r) === sec).map(r => r.year + '-' + r.quarter)).size;
    const b = el('button', sec === state.section ? 'on' : '', sectionName(sec)); b.type = 'button';
    if (n) b.appendChild(el('span', 'cnt', String(n)));
    b.addEventListener('click', () => { if (sec !== state.section || state.reportId) nav(hashSector(s.id, sec)); });
    tabs.appendChild(b);
  });
}
function renderEmpty(s, period){
  state.sectorId = s.id; state.reportId = null; state.report = null; state.exhibits = [];
  showView('art');
  buildNav();
  buildFundTabs(s);
  $('crumbPath').textContent = sectorName(s);
  readerChrome(true);
  buildPickers(s, null);
  buildSegs(null, s);
  $('titleRow').hidden = true; $('toolbar').hidden = true; $('docGrid').hidden = true;
  $('emptyReader').hidden = false;
  const n = $('emptyNotice'); n.innerHTML = '';
  // a sub-sector with nothing for this fund yet, else the quarter or the language that is missing
  const noneHere = sections() && !state.reports.some(r => r.sector === s.id && inSection(r));
  n.appendChild(el('b', null, period ? t('no_report_period', {sector: sectorName(s), period})
    : (noneHere ? t('no_report_section', {sector: sectorName(s), section: sectionName(state.section)}) : t('no_report_lang', {sector: sectorName(s)}))));
  const alt = $('emptyAlt');
  const other = latestOf(sectorReports(s.id, otherLang()).filter(r => !period || r.period === period));
  const latestMine = period ? latestOf(sectorReports(s.id)) : null;
  alt.hidden = !(other || latestMine);
  if (latestMine){ alt.textContent = t('open_latest') + ' (' + latestMine.period + ')'; alt.onclick = () => nav(hashReport(latestMine.id)); }
  else if (other){ alt.textContent = t('open_other_lang'); alt.onclick = () => { setLang(otherLang()); }; }
  $('emptyUpload').onclick = () => openUpload(s.id);
  document.title = sectorName(s) + ' — ' + spaceTitle() + ' | Junson Capital';
}

/* ---------------------------------------------------------------- report reader */
async function renderReport(id, anchor){
  if (RE.on) leaveReportEdit(true);  // the route asked before leaving with changes
  let data;
  try { data = await DL.report(id); }
  catch (e) { if (e.needLogin){ handleErr(e); return; } toast(e.message); nav(hashDash()); return; }
  const meta = data.meta, content = data.content;
  state.docLang = meta.language;
  try { localStorage.setItem('aid_doclang', state.docLang); } catch (e) {}
  state.report = data; state.reportId = id; state.sectorId = meta.sector; state.exhibits = [];
  state.space = spaceOf(meta.sector);
  if (sections()) state.section = sectionOfReport(meta);
  showView('art');
  buildNav();
  const s = sectorById(meta.sector) || {id: meta.sector, name_en: meta.sector};
  buildFundTabs(s);
  readerChrome(true);
  $('titleRow').hidden = false; $('toolbar').hidden = false; $('docGrid').hidden = false; $('emptyReader').hidden = true;

  // crumbs + pickers
  const cp = $('crumbPath'); cp.innerHTML = '';
  cp.appendChild(document.createTextNode(sectorName(s)));
  if (s.region){ cp.appendChild(el('i', null, '|')); cp.appendChild(document.createTextNode(s.region)); }
  buildPickers(s, meta);
  buildSegs(meta, s);

  renderAiChat();

  // title / meta / tags
  $('docTitle').textContent = meta.title;
  // a dated report (a weekly update) is labelled by the date it was uploaded for
  $('qBadge').textContent = meta.date ? fmtDate(meta.date) : meta.period;
  const dm = $('docMeta'); dm.innerHTML = '';
  const add = (txt, bold) => { const sp = el('span'); if (bold) sp.appendChild(el('b', null, txt)); else sp.textContent = txt; dm.appendChild(sp); };
  const sep = () => dm.appendChild(el('span', 'sep', '|'));
  if (meta.publish_date){ add(t('published') + ' ' + meta.publish_date, true); sep(); }
  if (meta.masthead){ add(meta.masthead); sep(); }
  add(t('uploaded') + ' ' + fmtDate(meta.uploaded_at)); sep();
  add(t('source_file') + ': ' + (meta.source_name || '—'));
  if (meta.translated_from){
    // a translation: says so, with the way to the original
    sep();
    const sp = el('span', 'translated');
    sp.appendChild(document.createTextNode(t('translated_note', {lang: t(meta.language === 'en' ? 'cn' : 'en')}) + ' '));
    const a = el('a', null, t('see_original')); a.href = hashReport(meta.translated_from);
    sp.appendChild(a); dm.appendChild(sp);
  }
  const tr = $('tagRow'); tr.innerHTML = '';
  tr.appendChild(el('span', 'lbl', t('keywords')));
  (meta.keywords || []).forEach(k => tr.appendChild(el('span', 'tag', k)));
  document.querySelectorAll('.doc-sub').forEach(n => n.remove());
  if (meta.subtitle) tr.parentNode.insertBefore(el('div', 'doc-sub', meta.subtitle), tr);

  // body
  const art = $('art'); art.innerHTML = ''; art.classList.remove('pv');
  headingCounter = 0;
  pdfClose();
  const asPdf = readsAsPdf(meta);
  $('exBtn').hidden = asPdf; $('editContentBtn').hidden = asPdf;
  if (asPdf){
    // a fund's quarterly update: the PDF itself, page after page
    $('exBtnLabel').textContent = t('exhibits');
    $('sideExhibits').innerHTML = '';
    document.title = meta.title + ' ' + (meta.date ? fmtDate(meta.date) : meta.period) + ' — ' + spaceTitle() + ' | Junson Capital';
    renderPdfReport(meta, content, art, anchor);
    return;
  }
  renderBlocks(content.blocks, art);
  if (takesSlides(meta)) art.appendChild(slideAdder());
  buildRail(content.blocks);
  buildSideExhibits(content);
  $('exBtnLabel').textContent = t('exhibits') + (state.exhibits.length ? ' (' + state.exhibits.length + ')' : '');
  startSpy();
  doSearch();
  document.title = meta.title + ' ' + (meta.date ? fmtDate(meta.date) : meta.period) + ' — ' + spaceTitle() + ' | Junson Capital';
  if (anchor) requestAnimationFrame(() => { const n = document.getElementById(anchor); if (n) n.scrollIntoView(); });
}
function opt(v, label){ const o = el('option', null, label); o.value = v; return o; }
function buildSegs(meta, s){
  const sector = meta ? meta.sector : s.id;
  const period = meta ? meta.period : null;
  // full / summary: flips to the other edition of the same sector, quarter and language
  const otherNature = meta && meta.nature === 'summary' ? 'full' : 'summary';
  const typeTarget = period ? findReport(sector, period, state.docLang, otherNature) : null;
  setToggle('typeToggle', !!(meta && meta.nature === 'summary'), !typeTarget);
  $('typeToggle').onclick = () => { if (typeTarget) nav(hashReport(typeTarget.id)); };
  // EN / 中文: flips the report language
  const other = otherLang();
  // a report without the other language yet can have Claude translate it (on the server)
  // (a report read as its PDF has no other language: the pages are what the fund sent)
  const langAvailable = meta
    ? !readsAsPdf(meta) && (!!twinOf(meta, other) || canTranslate())
    : sectorReports(sector, other).length > 0;
  setToggle('docLangToggle', state.docLang === 'cn', !langAvailable);
  $('docLangToggle').onclick = () => { if (langAvailable) setDocLang(other); };
}
/* the edition to open for a quarter: same type and language as the current report when
   possible, then the same type in another language, then the full report, then anything */
function bestEdition(list, meta){
  if (!list.length) return null;
  const nature = meta ? meta.nature : 'full';
  const prefs = [
    r => r.nature === nature && r.language === state.docLang,
    r => r.nature === 'full' && r.language === state.docLang,
    r => r.nature === nature,
    r => r.nature === 'full',
  ];
  for (const ok of prefs){ const hit = latestOf(list.filter(ok)); if (hit) return hit; }
  return latestOf(list);
}
/* a dated report (a weekly update): the week of its month, 1 to 5 (days 1-7 are week 1) */
function weekOfMonth(date){ return Math.ceil(Number(date.slice(8, 10)) / 7); }
function monthName(y, m){ return new Date(y, m - 1, 1).toLocaleDateString(state.lang === 'cn' ? 'zh-CN' : 'en-US', {month: 'long'}); }
function buildPickers(s, meta){
  // every quarter the sector has (in this sub-sector), in any language and of either type
  const all = state.reports.filter(r => inSection(r) && r.sector === s.id);
  const dated = all.length > 0 && all.every(r => r.date);
  $('pQuarterLbl').textContent = t(dated ? 'f_month' : 'f_quarter');
  $('pWeekRow').hidden = !dated;
  if (dated){ buildDatedPickers(all, meta); return; }
  const years = Array.from(new Set(all.map(r => r.year))).sort((a, b) => b - a);
  const py = $('pYear'), pq = $('pQuarter');
  py.innerHTML = ''; pq.innerHTML = '';
  if (!years.length){ py.appendChild(opt('', '—')); pq.appendChild(opt('', '—')); py.disabled = pq.disabled = true; $('pickCount').textContent = ''; return; }
  py.disabled = pq.disabled = false;
  years.forEach(y => py.appendChild(opt(String(y), String(y))));
  const curYear = meta ? meta.year : years[0];
  py.value = String(curYear);
  const fillQ = (year) => {
    pq.innerHTML = '';
    const qs = Array.from(new Set(all.filter(r => r.year === year).map(r => r.quarter))).sort((a, b) => b - a);
    qs.forEach(q => pq.appendChild(opt(String(q), 'Q' + q + ' · ' + q + 'Q' + year)));
    return qs;
  };
  const qs = fillQ(curYear);
  pq.value = String(meta ? meta.quarter : qs[0]);
  $('pickCount').textContent = nReports(sectorQuarters(s.id));
  const open = (y, q) => { const r = bestEdition(all.filter(x => x.year === y && x.quarter === q), meta); if (r) nav(hashReport(r.id)); };
  py.onchange = () => { const y = +py.value; const q2 = fillQ(y); pq.value = String(q2[0]); open(y, q2[0]); };
  pq.onchange = () => open(+py.value, +pq.value);
}
/* the pickers of a dated sector (the weekly updates): year, month and week of the month, each
   listing only what exists; a choice opens the update of that week */
function buildDatedPickers(all, meta){
  const py = $('pYear'), pm = $('pQuarter'), pw = $('pWeek');
  const ym = (r) => r.date.slice(0, 7);
  const years = Array.from(new Set(all.map(r => r.date.slice(0, 4)))).sort().reverse();
  py.innerHTML = ''; pm.innerHTML = ''; pw.innerHTML = '';
  py.disabled = pm.disabled = pw.disabled = false;
  years.forEach(y => py.appendChild(opt(y, y)));
  const cur = meta && meta.date ? meta.date : all.slice().sort((a, b) => b.date.localeCompare(a.date))[0].date;
  const fillM = (y) => {
    pm.innerHTML = '';
    const months = Array.from(new Set(all.filter(r => r.date.startsWith(y + '-')).map(ym))).sort().reverse();
    months.forEach(m => pm.appendChild(opt(m, monthName(+m.slice(0, 4), +m.slice(5, 7)))));
    return months;
  };
  const fillW = (m) => {
    pw.innerHTML = '';
    const weeks = Array.from(new Set(all.filter(r => ym(r) === m).map(r => weekOfMonth(r.date)))).sort((a, b) => b - a);
    weeks.forEach(w => {
      const dates = all.filter(r => ym(r) === m && weekOfMonth(r.date) === w).map(r => r.date).sort();
      pw.appendChild(opt(String(w), t('week_n', {n: w}) + ' · ' + fmtDate(dates[dates.length - 1])));
    });
    return weeks;
  };
  py.value = cur.slice(0, 4); fillM(cur.slice(0, 4)); pm.value = cur.slice(0, 7); fillW(cur.slice(0, 7)); pw.value = String(weekOfMonth(cur));
  // a report and its translation count once
  $('pickCount').textContent = nReports(all.filter(r => !(r.translated_from && all.some(o => o.id === r.translated_from))).length);
  const open = (m, w) => { const hits = all.filter(r => ym(r) === m && weekOfMonth(r.date) === w); const r = bestEdition(hits, meta); if (r) nav(hashReport(r.id)); };
  py.onchange = () => { const ms = fillM(py.value); pm.value = ms[0]; const ws = fillW(ms[0]); pw.value = String(ws[0]); open(ms[0], ws[0]); };
  pm.onchange = () => { const ws = fillW(pm.value); pw.value = String(ws[0]); open(pm.value, ws[0]); };
  pw.onchange = () => open(pm.value, +pw.value);
}
function imgUrl(name){ return DL.imageUrl(state.reportId, name); }
const CAPTION_LABEL_RE = /^\s*((?:exhibit|figure|fig\.?|chart|table|graph)\s*\d+[A-Za-z]?|(?:图表|图|表|附图|附表)\s*\d+)/i;
function exhibitLabel(b){
  const m = CAPTION_LABEL_RE.exec(b.caption || '');
  if (m) return m[1].replace(/\s+/g, ' ').trim();
  return (b.type === 'table' ? t('table') : t('exhibit')) + ' ' + b.exhibit;
}
function indexLabel(e){ return e.label || ((e.type === 'table' ? t('table') : t('exhibit')) + ' ' + e.n); }
function captionText(b){
  return (b.caption || '').replace(/^\s*(?:(?:exhibit|figure|fig\.?|chart|table|graph)\s*\d+[A-Za-z]?|(?:图表|图|表|附图|附表)\s*\d+)\s*[:：.．\-—–]?\s*/i, '');
}
let headingCounter = 0;
function renderBlocks(blocks, target){
  blocks.forEach(b => {
    if (b.type === 'heading'){
      const tag = b.level === 1 ? 'h2' : (b.level === 2 ? 'h3' : 'h4');
      const h = el(tag, 'h' + b.level, b.text);
      h.id = 'h-' + (++headingCounter); h.dataset.anchor = h.id;
      target.appendChild(h);
    } else if (b.type === 'paragraph'){
      const p = el('p', b.style === 'note' ? 'note' : (b.style === 'caption' ? 'caption' : (b.style === 'lede' ? 'lede' : null)));
      p.innerHTML = b.html || escapeHtml(b.text || '');
      target.appendChild(p);
    } else if (b.type === 'list'){
      const l = el(b.ordered ? 'ol' : 'ul');
      b.items.forEach(it => { const li = el('li'); li.innerHTML = it; l.appendChild(li); });
      target.appendChild(l);
    } else if (b.type === 'callout'){
      const c = el('div', 'callout'); c.innerHTML = escapeHtml(b.text).replace(/\n/g, '<br>'); target.appendChild(c);
    } else if (b.type === 'layout'){
      const wrap = el('div', b.cols === 2 ? 'pair' : 'gridwrap');
      b.cells.forEach(cell => { const cd = el('div'); renderBlocks(cell, cd); wrap.appendChild(cd); });
      target.appendChild(wrap);
    } else if (b.type === 'image'){
      target.appendChild(renderFigure(b));
    } else if (b.type === 'table'){
      target.appendChild(renderTable(b));
    } else if (b.type === 'pagebreak'){
      target.appendChild(el('hr', 'pb'));
    }
  });
}
function pushExhibit(b, cap){
  state.exhibits.push({block: b, src: b.src || null, caption: cap, label: exhibitLabel(b), note: b.note || '', anchor: b.anchor || ('ex-' + b.exhibit)});
  return state.exhibits.length - 1;
}
function renderFigure(b){
  const fig = el('figure', b.slide ? 'fig slide' : 'fig'); fig.id = b.anchor || ('ex-' + b.exhibit);
  const head = el('div', 'fig-head');
  head.appendChild(el('span', 'fig-no', exhibitLabel(b)));
  const cap = captionText(b);
  if (cap) head.appendChild(el('span', 'fig-cap', cap));
  if (!b.slide) fig.appendChild(head);  // an uploaded picture is the slide itself: no exhibit header
  const idx = pushExhibit(b, cap);
  if (b.unsupported){
    fig.appendChild(el('div', 'unsupported', t('unsupported_img')));
  } else {
    const im = document.createElement('img');
    im.loading = 'lazy'; im.src = imgUrl(b.src); im.alt = cap || exhibitLabel(b);
    if (b.width && b.width < 900) im.style.maxWidth = 'min(100%, ' + Math.round(b.width) + 'px)';  // never wider than the column
    im.addEventListener('click', () => openLb(idx));
    fig.appendChild(im);
  }
  if (b.note) fig.appendChild(el('div', 'fig-note', b.note));
  return fig;
}
function renderTable(b){
  const frag = document.createDocumentFragment();
  const head = el('div', 'tbl-head'); head.id = b.anchor || ('ex-' + b.exhibit);
  head.appendChild(el('span', 'fig-no', exhibitLabel(b)));
  const cap = captionText(b);
  if (cap) head.appendChild(el('span', 'fig-cap', cap));
  const idx = pushExhibit(b, cap);
  if (b.src){
    const z = el('button', 'tbl-zoom', '⤢'); z.type = 'button'; z.title = t('exhibits');
    z.addEventListener('click', () => openLb(idx));
    head.appendChild(z);
  }
  frag.appendChild(head);
  const wrap = el('div', 'tbl-wrap');
  const tb = el('table', 'data');
  const rows = b.rows || [];
  const first = b.header === false ? 0 : 1;
  const numCol = numColumns(rows, first);
  if (rows.length && b.header !== false){
    const thead = el('thead'); const trh = el('tr');
    rows[0].forEach((c, j) => trh.appendChild(el('th', numCol[j] ? 'num' : null, c)));
    thead.appendChild(trh); tb.appendChild(thead);
  }
  const tbody = el('tbody');
  // cells the source sets apart (a heat map's tinted cells, a highlighted scenario): [row, col, mark]
  const marks = {};
  (b.marks || []).forEach(m => { marks[m[0] + ':' + m[1]] = m[2]; });
  rows.slice(first).forEach((r, i) => {
    const tr = el('tr');
    r.forEach((c, j) => {
      const td = el('td'); td.innerHTML = escapeHtml(c).replace(/\n/g, '<br>');
      if (isNumCell(c)) td.classList.add('num');
      const mk = marks[(i + first) + ':' + j];
      if (mk) td.classList.add('mk-' + mk);
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  tb.appendChild(tbody); wrap.appendChild(tb); frag.appendChild(wrap);
  if (b.note) frag.appendChild(el('p', 'note', b.note));
  return frag;
}
function exhibitIndexOf(e){ return state.exhibits.findIndex(x => x.block.exhibit === e.n); }
function flattenHeadings(blocks, out){
  blocks.forEach(b => {
    if (b.type === 'heading') out.push(b);
    else if (b.type === 'layout') b.cells.forEach(c => flattenHeadings(c, out));
  });
  return out;
}
function buildRail(blocks){
  const tree = $('railTree'); tree.innerHTML = '';
  let hn = 0;
  flattenHeadings(blocks, []).forEach(b => {
    hn++;
    const id = 'h-' + hn;
    const a = el('a', 'l' + Math.min(3, b.level), b.text);
    a.href = '#' + id; a.dataset.anchor = id;
    a.addEventListener('click', ev => {
      ev.preventDefault();
      const n = document.getElementById(id); if (n) n.scrollIntoView();
      history.replaceState(null, '', hashReport(state.reportId, id));
      if (window.innerWidth <= 820) $('rail').classList.remove('open');
    });
    tree.appendChild(a);
  });
  // (the exhibits are listed on the right, 图表索引; the report itself no longer ends with an index)
  if (!hn) tree.appendChild(el('div', 'nores', '—'));
}
function buildSideExhibits(content){
  const se = $('sideExhibits'); se.innerHTML = '';
  (content.exhibits || []).forEach(e => {
    const a = el('a'); a.href = '#' + e.anchor;
    a.appendChild(el('b', null, indexLabel(e)));
    a.appendChild(document.createTextNode(e.caption || '—'));
    a.addEventListener('click', ev => {
      ev.preventDefault();
      const i = exhibitIndexOf(e);
      if (i >= 0 && state.exhibits[i].src) openLb(i);
      else { const n = document.getElementById(e.anchor); if (n) n.scrollIntoView({block:'center'}); }
    });
    se.appendChild(a);
  });
  if (!(content.exhibits || []).length) se.appendChild(el('div', 'nores', t('no_exhibits')));
}
let spy = null;
function startSpy(){
  if (spy) spy.disconnect();
  const links = {};
  document.querySelectorAll('#railTree a').forEach(a => { links[a.dataset.anchor] = a; });
  let current = null;
  spy = new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (en.isIntersecting && links[en.target.id]){
        if (current) current.classList.remove('now');
        current = links[en.target.id]; current.classList.add('now');
      }
    });
  }, {rootMargin: '-15% 0px -70% 0px'});
  document.querySelectorAll('#art h2, #art h3, #art h4').forEach(h => { if (h.id) spy.observe(h); });
}

/* ---------------------------------------------------------------- the PDF itself
   A fund's quarterly update (portfolio management, uploaded as a PDF) is read as the PDF: its pages
   one under another with a gap between them, drawn by PDF.js (web/vendor/pdfjs), each page only
   while it is near the screen. The text taken from it at upload still feeds search and the AI
   chat; the contents rail lists its headings at the pages they are on (or just the pages). */
function readsAsPdf(meta){
  return !!meta && meta.source_ext === '.pdf' && spaceOf(meta.sector) === 'portfolio'
    && sectionOfReport(meta) === 'quarterly' && DL.canDownload();
}
const PDFJS = 'vendor/pdfjs/';
const pdfAsset = name => new URL(PDFJS + name, document.baseURI).href;
let pdfLib = null;
function loadPdfLib(){
  if (!pdfLib) pdfLib = import(pdfAsset('pdf.min.mjs')).then(m => { m.GlobalWorkerOptions.workerSrc = pdfAsset('pdf.worker.min.mjs'); return m; })
    .catch(e => { pdfLib = null; throw e; });
  return pdfLib;
}
const PV = {gen: 0, doc: null, loading: null, lib: null, pages: [], zoom: 1, fit: 1, url: null, near: null, onScroll: null, onResize: null, cur: 0};
function pdfClose(){
  PV.gen++;
  if (PV.near) PV.near.disconnect();
  if (PV.onScroll) window.removeEventListener('scroll', PV.onScroll);
  if (PV.onResize) window.removeEventListener('resize', PV.onResize);
  PV.pages.forEach(p => { if (p.task) p.task.cancel(); p.box.replaceChildren(); });   // the drawn pages go too
  if (PV.loading) PV.loading.destroy().catch(() => {});   // closes the document and its worker side
  if (PV.url) URL.revokeObjectURL(PV.url);
  Object.assign(PV, {doc: null, loading: null, pages: [], url: null, near: null, onScroll: null, onResize: null, cur: 0});
  $('docGrid').classList.remove('pdf-mode');
}
function pvScale(){ return PV.fit * PV.zoom; }
/* every page's box at the current scale (pages not drawn yet keep their place) */
function pvLayout(){
  const s = pvScale();
  PV.pages.forEach(p => {
    p.box.style.width = Math.floor(p.w * s) + 'px';
    p.box.style.height = Math.floor(p.h * s) + 'px';
    p.box.style.setProperty('--total-scale-factor', s);
    p.box.style.setProperty('--scale-factor', s);
    p.drawn = 0;
  });
  $('pvZoom').textContent = Math.round(PV.zoom * 100) + '%';
}
function pvFitScale(){
  const wrap = document.querySelector('#art .pv-pages');
  const cs = wrap && getComputedStyle(wrap);
  const room = (wrap ? wrap.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) : 800) - 2;
  const widest = Math.max(...PV.pages.map(p => p.w), 1);
  return Math.max(0.3, Math.min(room / widest, 2.2));
}
async function pvDraw(p){
  const s = pvScale();
  if (p.drawn === s || !PV.doc) return;
  const gen = PV.gen;
  if (p.task) { p.task.cancel(); p.task = null; }
  p.drawn = s;
  const page = await PV.doc.getPage(p.n);
  if (gen !== PV.gen || p.drawn !== s) return;
  const vp = page.getViewport({scale: s});
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const cv = document.createElement('canvas');
  cv.width = Math.floor(vp.width * dpr); cv.height = Math.floor(vp.height * dpr);
  cv.style.width = Math.floor(vp.width) + 'px'; cv.style.height = Math.floor(vp.height) + 'px';
  p.task = page.render({canvas: cv, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null});
  try { await p.task.promise; }
  catch (e) { if (p.drawn === s) p.drawn = 0; return; }   // cancelled (zoom, scrolled away, left)
  finally { p.task = null; }
  if (gen !== PV.gen || p.drawn !== s) return;
  const tl = el('div', 'textLayer');
  p.box.replaceChildren(cv, tl);
  try { await new PV.lib.TextLayer({textContentSource: p.text || page.streamTextContent(), container: tl, viewport: vp}).render(); }
  catch (e) { /* the picture stays; only selecting its text is lost */ }
}
function pvRelease(p){
  if (p.task) { p.task.cancel(); p.task = null; }
  if (p.drawn) { p.box.replaceChildren(); p.drawn = 0; }
}
/* the page at the reading line (a third of the way down the window) */
function pvCurrent(){
  // scrolled to the very end: the last page (it can't come up to the reading line)
  if (PV.pages.length && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) return PV.pages.length;
  const line = window.innerHeight * 0.33;
  let cur = PV.pages[0];
  for (const p of PV.pages){ if (p.box.getBoundingClientRect().top <= line) cur = p; else break; }
  return cur ? cur.n : 1;
}
function pvShowCurrent(){
  const n = pvCurrent();
  if (n === PV.cur) return;
  PV.cur = n;
  const inp = $('pvPage'); if (inp && document.activeElement !== inp) inp.value = n;
  let now = null;
  document.querySelectorAll('#railTree a[data-page]').forEach(a => { a.classList.remove('now'); if (+a.dataset.page <= n) now = a; });
  if (now) now.classList.add('now');
}
function pvGo(n, smooth){
  const p = PV.pages[Math.max(1, Math.min(PV.pages.length, n | 0)) - 1];
  if (!p) return;
  const y = p.wrap.getBoundingClientRect().top + window.scrollY - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tb-top')) || 0) - 110;
  window.scrollTo({top: Math.max(0, y), behavior: smooth ? 'smooth' : 'instant'});
}
function pvSetZoom(z){
  const keep = pvCurrent();
  PV.zoom = Math.max(0.5, Math.min(3, z));
  pvLayout();
  pvGo(keep);
  PV.pages.forEach(p => { if (p.near) pvDraw(p); });
}
/* ------- the contents of a PDF, read from the PDF itself
   Each page's title is the large text at its top (a slide's title, a letter's section head), or
   on a section-divider page its one big line; lines printed on many pages (a running header, the
   fund's name, a footer) never count. Pages that carry no such title (the body of a letter) get
   the headings the upload's text extraction found on them (it saw bold type, PDF.js does not). */
const pvNorm = s => String(s || '').toLowerCase().replace(/[^0-9a-z㐀-鿿]+/g, '');
/* a page's lines of text, top to bottom: {text, size, top, bottom} in page units */
async function pvLines(page){
  const vp = page.getViewport({scale: 1});
  const tc = await page.getTextContent();
  const U = PV.lib.Util;
  const items = [];
  tc.items.forEach(it => {
    if (!it.str || !it.str.trim()) return;
    const m = U.transform(vp.transform, it.transform);
    const size = Math.hypot(m[2], m[3]);
    if (!(size > 1)) return;
    items.push({str: it.str, size, base: m[5], x: m[4], w: it.width || it.str.length * size * 0.5});
  });
  items.sort((a, b) => (a.base - b.base) || (a.x - b.x));
  const lines = [];
  items.forEach(it => {
    const L = lines.find(L => Math.abs(L.base - it.base) < 0.5 * it.size && Math.abs(L.size - it.size) <= 0.12 * it.size);
    if (L) L.parts.push(it); else lines.push({base: it.base, size: it.size, parts: [it]});
  });
  return {H: vp.height, lines: lines.map(L => {
    L.parts.sort((a, b) => a.x - b.x);
    // letter-spaced type ("I N V E S T M E N T  S U M M A R Y", one letter a piece): letters closed
    // up, a space only where the gap is clearly wider than between letters
    const solo = L.parts.filter(p => p.str.trim().length === 1).length;
    const spaced = L.parts.length >= 6 && solo >= L.parts.length * 0.8;
    const gaps = spaced ? L.parts.slice(1).map((p, k) => p.x - (L.parts[k].x + L.parts[k].w)).sort((a, b) => a - b) : [];
    const wordGap = spaced ? gaps[Math.floor(gaps.length / 2)] * 1.8 + L.size * 0.05 : 0.15 * L.size;
    let text = '', end = null; const cols = [];
    L.parts.forEach(p => {
      const gap = end === null ? 0 : p.x - end;
      // (a piece that is one letter-spaced word, "I N V E S T M E N T", is closed up as well)
      const str = spaced ? p.str.trim() : (/^(?:\S\s){2,}\S$/.test(p.str.trim()) ? p.str.replace(/\s+/g, '') : p.str);
      if (end !== null && gap > 3 * L.size && !spaced){ cols.push(text); text = ''; }       // another column
      else if (end !== null && gap > wordGap && !/\s$/.test(text) && !/^\s/.test(str)) text += ' ';
      text += str; end = p.x + p.w;
    });
    cols.push(text);
    const clean = c => c.replace(/\s+/g, ' ').trim();
    const uniq = [...new Set(cols.map(clean).filter(Boolean))];
    return {text: uniq.join(' · '), size: L.size, top: L.base - L.size, bottom: L.base + L.size * 0.25, left: L.parts[0].x};
  }).filter(L => L.text).sort((a, b) => a.top - b.top)};
}
function pvTitles(pages){
  const n = pages.length;
  const count = {};
  pages.forEach(pg => new Set(pg.lines.map(L => pvNorm(L.text))).forEach(k => { count[k] = (count[k] || 0) + 1; }));
  const running = k => count[k] >= 3 && count[k] >= n / 3;
  // a title has words: not a figure ("$12.9 billion") nor a number with a word or two after it
  const wordy = s => /[A-Za-z㐀-鿿]{2}/.test(s) && !/^[\d\s.,/%$()\-–—:]+$/.test(s)
    && !(/^[\d$€£¥%.,+\-–~]/.test(s) && s.split(/\s+/).length < 3);
  // a title running over more lines: the same size, lined up under it (other text may sit beside)
  const join = (lines, first) => {
    const out = [first]; let last = first;
    for (const L of lines){
      if (L === first || L.top <= last.top) continue;
      if (L.top - last.bottom > first.size * 0.9) break;
      if (Math.abs(L.size - first.size) > 0.08 * first.size || Math.abs(L.left - first.left) > first.size * 3) continue;
      const text = out.map(x => x.text).join(' ') + ' ' + L.text;
      if (text.length > 110) break;
      out.push(L); last = L;
    }
    return out.map(L => L.text).join(' ');
  };
  return pages.map((pg, i) => {
    const lines = pg.lines.filter(L => !running(pvNorm(L.text)) && wordy(L.text) && L.text.length >= 3 && L.text.length <= 140);
    if (!lines.length) return null;
    const sizes = pg.lines.filter(L => L.text.length > 20).map(L => L.size);
    const body = (sizes.length ? sizes : pg.lines.map(L => L.size)).sort((a, b) => a - b);
    const med = body[Math.floor(body.length / 2)] || 10;
    // a section-divider page: a few lines, one of them big
    if (lines.length <= 5){
      const big = Math.max(...lines.map(L => L.size));
      if (big >= 16) return join(lines, lines.find(L => L.size === big));
    }
    const top = lines.filter(L => L.top < pg.H * (i === 0 ? 0.75 : 0.33));
    if (!top.length) return null;
    const big = Math.max(...top.map(L => L.size));
    if (big < med * 1.15) return null;
    return join(lines, top.find(L => L.size >= big * 0.92));
  });
}
/* a title as printed, less a trailing colon or footnote mark ("Performance7:", "($ in millions)10") */
const pvTidy = s => String(s).replace(/\s*:\s*$/, '').replace(/(?<=[a-z]{3}|\))\d{1,2}$/, '').trim();
async function pvRail(blocks, meta){
  const gen = PV.gen;
  const pages = [], texts = [];
  for (const p of PV.pages){
    try {
      const page = await PV.doc.getPage(p.n);
      const pg = await pvLines(page);
      if (gen !== PV.gen) return;
      pages.push(pg); texts.push(pvNorm(pg.lines.map(L => L.text).join('')));
    } catch (e) { pages.push({H: 1, lines: []}); texts.push(''); }
  }
  const titles = pvTitles(pages);
  // the cover goes by the report's own name (a cover's big type is often a logo or a notice)
  const name = meta && String(meta.title || '').trim();
  if (name && name.length >= 4 && !/^source$|\.(pdf|docx?)$/i.test(name)) titles[0] = name;
  // the entries: each page's title (a page continuing the one before, "(cont.)", adds nothing)
  const entries = [];
  const base = s => pvNorm(String(s).replace(/\(\s*(cont\s*(inued|'d)?\.?)\s*\)\s*$/i, '').replace(/\band\b/gi, ''));
  let prev = '';
  titles.forEach((tt, i) => {
    if (!tt) return;
    const k = base(tt);
    if (k && k !== prev) entries.push({page: i + 1, text: pvTidy(tt), level: 1});
    prev = k;
  });
  // a page without a title of its own (the body of a letter) gets the first heading the text
  // extraction found on it: not a label repeated through the report ("Deal Merits:"), and never
  // on a contents / agenda page (one naming four or more of the headings)
  const titled = new Set(entries.map(e => e.page));
  const known = new Set(entries.map(e => base(e.text)));
  const all = flattenHeadings(blocks, []).map(b => pvNorm(b.text));
  const heads = flattenHeadings(blocks, []).filter(b => b.level <= 2 && String(b.text || '').length <= 90 && !/^\s*\(/.test(b.text))
    .map(b => ({text: String(b.text).replace(/(?<=[A-Za-z])\d+(?=:?\s*$)/, '').replace(/\s*:\s*$/, '').trim(), key: pvNorm(b.text)}))
    .filter(h => h.key.length >= 6 && !known.has(base(h.text)) && all.filter(k => k === h.key).length === 1);
  const keys = [...heads.map(h => h.key), ...[...known]].filter(k => k.length >= 6);
  // (a contents page names headings that turn up again on later pages; a letter's page holds its own)
  const contents = texts.map((tx, i) => keys.filter(k => tx.indexOf(k) >= 0 && texts.slice(i + 1).some(t2 => t2.indexOf(k) >= 0)).length >= 4);
  let at = 0;
  heads.forEach(h => {
    for (let i = at; i < texts.length; i++){
      if (contents[i] || texts[i].indexOf(h.key) < 0) continue;
      at = i;
      if (!titles[i] && !titled.has(i + 1)){ entries.push({page: i + 1, text: pvTidy(h.text), level: 1}); titled.add(i + 1); }
      return;
    }
  });
  entries.sort((a, b) => a.page - b.page || a.level - b.level);
  const tree = $('railTree'); tree.innerHTML = '';
  entries.forEach(e => {
    const a = el('a', 'l' + e.level + ' pv-h'); a.href = hashReport(state.reportId, 'p-' + e.page); a.dataset.page = e.page;
    a.appendChild(el('span', 'pv-t', e.text));
    a.appendChild(el('span', 'pv-pg', String(e.page)));
    a.addEventListener('click', ev => {
      ev.preventDefault();
      pvGo(e.page, true);
      history.replaceState(null, '', hashReport(state.reportId, 'p-' + e.page));
      if (window.innerWidth <= 820) $('rail').classList.remove('open');
    });
    tree.appendChild(a);
  });
  if (!entries.length) tree.appendChild(el('div', 'nores', '—'));
  PV.cur = 0; pvShowCurrent(); doSearch();
}
async function renderPdfReport(meta, content, art, anchor){
  pdfClose();
  const gen = PV.gen;
  $('docGrid').classList.add('pdf-mode');
  art.classList.add('pv');
  const barTop = () => art.style.setProperty('--pv-top', $('toolbar').offsetHeight + 'px');   // flush under the toolbar
  barTop();
  const bar = el('div', 'pv-bar');
  const pg = el('label', 'pv-pageno');
  const inp = document.createElement('input'); inp.type = 'number'; inp.min = 1; inp.id = 'pvPage'; inp.value = 1;
  inp.setAttribute('aria-label', t('pv_page'));
  inp.addEventListener('change', () => pvGo(+inp.value, true));
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { pvGo(+inp.value, true); inp.blur(); } });
  pg.appendChild(document.createTextNode(t('pv_page') + ' '));
  pg.appendChild(inp);
  const total = el('span', 'pv-total', '/ …'); pg.appendChild(total);
  bar.appendChild(pg);
  const zb = (label, title, fn) => { const b = el('button', 'pv-btn', label); b.type = 'button'; b.title = title; b.addEventListener('click', fn); bar.appendChild(b); return b; };
  zb('−', t('pv_zoom_out'), () => pvSetZoom(PV.zoom / 1.2));
  const zl = el('span', 'pv-zoom', '100%'); zl.id = 'pvZoom'; bar.appendChild(zl);
  zb('+', t('pv_zoom_in'), () => pvSetZoom(PV.zoom * 1.2));
  zb(t('pv_fit'), t('pv_fit'), () => pvSetZoom(1)).classList.add('pv-fit');
  art.appendChild(bar);
  const wrap = el('div', 'pv-pages');
  const msg = el('div', 'pv-msg', t('pv_loading'));
  wrap.appendChild(msg);
  art.appendChild(wrap);
  buildRail([]);
  let doc, lib, task;
  try {
    lib = await loadPdfLib();
    const res = await fetch(DL.sourceUrl(state.reportId, meta), {credentials: 'same-origin'});
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const buf = await res.arrayBuffer();
    if (gen !== PV.gen) return;
    PV.url = URL.createObjectURL(new Blob([buf], {type: 'application/pdf'}));   // printing opens this
    task = lib.getDocument({
      data: new Uint8Array(buf), cMapUrl: pdfAsset('cmaps/'), cMapPacked: true,
      standardFontDataUrl: pdfAsset('standard_fonts/'), wasmUrl: pdfAsset('wasm/'), iccUrl: pdfAsset('iccs/'),
      isEvalSupported: false,
    });
    doc = await task.promise;
  } catch (e) {
    if (gen !== PV.gen) return;
    msg.textContent = t('pv_failed') + ' (' + (e && e.message || e) + ')';
    return;
  }
  if (gen !== PV.gen) { task.destroy().catch(() => {}); return; }
  PV.doc = doc; PV.loading = task; PV.lib = lib;
  total.textContent = '/ ' + doc.numPages; inp.max = doc.numPages;
  for (let n = 1; n <= doc.numPages; n++){
    const page = await doc.getPage(n);
    if (gen !== PV.gen) return;
    const vp = page.getViewport({scale: 1});
    const pw = el('div', 'pv-page-wrap'); pw.id = 'p-' + n;
    const box = el('div', 'pv-page'); box.dataset.page = n;
    pw.appendChild(box);
    pw.appendChild(el('div', 'pv-foot', n + ' / ' + doc.numPages));
    PV.pages.push({n, w: vp.width, h: vp.height, wrap: pw, box, drawn: 0, task: null, near: false});
  }
  msg.remove();
  PV.pages.forEach(p => wrap.appendChild(p.wrap));
  PV.fit = pvFitScale();
  pvLayout();
  // a page is drawn as it comes within a screen or two of the window, and let go once well away
  PV.near = new IntersectionObserver(entries => entries.forEach(en => {
    const p = PV.pages[+en.target.dataset.page - 1];
    if (!p) return;
    p.near = en.isIntersecting;
    if (p.near) pvDraw(p); else pvRelease(p);
  }), {rootMargin: '1500px 0px'});
  PV.pages.forEach(p => PV.near.observe(p.box));
  let ticking = false;
  PV.onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(() => { ticking = false; pvShowCurrent(); }); } };
  window.addEventListener('scroll', PV.onScroll, {passive: true});
  let rt = 0;
  PV.onResize = () => { clearTimeout(rt); rt = setTimeout(() => { barTop(); const f = pvFitScale(); if (Math.abs(f - PV.fit) > 0.01) { const keep = pvCurrent(); PV.fit = f; pvLayout(); pvGo(keep); PV.pages.forEach(p => { if (p.near) pvDraw(p); }); } }, 200); };
  window.addEventListener('resize', PV.onResize);
  const m = /^p-(\d+)$/.exec(anchor || '');
  if (m) requestAnimationFrame(() => pvGo(+m[1]));
  pvShowCurrent();
  pvRail(content.blocks || [], meta);
}

/* ---------------------------------------------------------------- search (filters the contents rail) */
function doSearch(){
  const q = $('q').value.trim().toLowerCase();
  if (state.view !== 'art') return null;
  const links = document.querySelectorAll('#railTree a');
  let first = null;
  links.forEach(a => {
    const hit = !q || a.textContent.toLowerCase().indexOf(q) >= 0;
    a.style.display = hit ? '' : 'none';
    if (hit && q && !first) first = a;
  });
  const old = $('railNoRes'); if (old) old.remove();
  if (q && !first){ const n = el('div', 'nores', t('nores', {q})); n.id = 'railNoRes'; $('railTree').appendChild(n); }
  return first;
}

/* ---------------------------------------------------------------- lightbox with zoom + pan + arrows */
const lbImg = () => $('lbImg');
function applyZoom(){
  const z = state.zoom;
  lbImg().style.transform = 'translate(' + z.tx + 'px,' + z.ty + 'px) scale(' + z.s + ')';
  $('lbZoom').textContent = Math.round(z.s * 100) + '%';
}
function fitImage(){
  const stage = $('lbStage').getBoundingClientRect();
  const im = lbImg();
  const iw = im.naturalWidth || 1, ih = im.naturalHeight || 1;
  const pad = 70;
  const s = Math.min((stage.width - pad * 2) / iw, (stage.height - 20) / ih, 1.5);
  state.zoom = {s, tx: (stage.width - iw * s) / 2, ty: (stage.height - ih * s) / 2, fit: s};
  applyZoom();
}
function zoomAt(factor, cx, cy){
  const z = state.zoom;
  const s2 = Math.min(8, Math.max(z.fit * 0.25, z.s * factor));
  if (cx === undefined){ const r = $('lbStage').getBoundingClientRect(); cx = r.width / 2; cy = r.height / 2; }
  z.tx = cx - (cx - z.tx) * (s2 / z.s);
  z.ty = cy - (cy - z.ty) * (s2 / z.s);
  z.s = s2;
  applyZoom();
}
function viewable(){ return state.exhibits.map((e, i) => e.src ? i : -1).filter(i => i >= 0); }
function openLb(i){
  const v = viewable();
  if (!v.length) { toast(t('no_exhibits')); return; }
  if (i === undefined || i < 0) i = v[0];
  if (v.indexOf(i) < 0){ const next = v.find(x => x > i); i = next !== undefined ? next : v[0]; }
  state.lbIndex = i;
  state.lbSingle = false; setLbBrowsing(true);
  const ex = state.exhibits[i];
  const im = lbImg();
  im.style.transform = 'scale(0)';
  im.onload = fitImage;
  im.src = imgUrl(ex.src); im.alt = ex.caption || '';
  if (im.complete && im.naturalWidth) fitImage();
  $('lbCap').textContent = ex.label + (ex.caption ? ' · ' + ex.caption : '') + (ex.note ? '  —  ' + ex.note : '');
  $('lbCount').textContent = t('lb_of', {i: v.indexOf(i) + 1, n: v.length});
  $('lb').classList.add('open');
  document.body.style.overflow = 'hidden';
}
/* one image that is not a report exhibit (the Fund key factors source image): the same viewer
   with zoom and pan, without the previous / next / "view in text" controls */
function setLbBrowsing(on){ ['lbPrev', 'lbNext', 'lbGoto', 'lbCount'].forEach(id => { $(id).hidden = !on; }); }
function openLbImage(src, caption){
  state.lbSingle = true; setLbBrowsing(false);
  const im = lbImg();
  im.style.transform = 'scale(0)';
  im.onload = fitImage;
  im.src = src; im.alt = caption || '';
  if (im.complete && im.naturalWidth) fitImage();
  $('lbCap').textContent = caption || '';
  $('lbCount').textContent = '';
  $('lb').classList.add('open');
  document.body.style.overflow = 'hidden';
}
window.AIDLightbox = {open: openLbImage};
function stepLb(dir){
  if (state.lbSingle) return;
  const v = viewable();
  if (!v.length) return;
  const pos = v.indexOf(state.lbIndex);
  openLb(v[(pos + dir + v.length) % v.length]);
}
function closeLb(){ $('lb').classList.remove('open'); unlockScroll(); }
function unlockScroll(){
  if (!$('lb').classList.contains('open') && !document.querySelector('.overlay.open')) document.body.style.overflow = '';
}
function wireLightbox(){
  const stage = $('lbStage');
  stage.addEventListener('wheel', e => {
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top);
  }, {passive: false});
  let drag = null;
  stage.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.classList.contains('lb-arrow')) return;
    drag = {x: e.clientX, y: e.clientY, tx: state.zoom.tx, ty: state.zoom.ty, moved: false};
    stage.classList.add('dragging'); stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    state.zoom.tx = drag.tx + dx; state.zoom.ty = drag.ty + dy; applyZoom();
  });
  const end = e => {
    if (!drag) return;
    const moved = drag.moved; drag = null; stage.classList.remove('dragging');
    if (!moved && e.target === stage) closeLb();
  };
  stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
  stage.addEventListener('dblclick', e => {
    if (e.target.classList.contains('lb-arrow')) return;
    const r = stage.getBoundingClientRect();
    if (state.zoom.s > state.zoom.fit * 1.05) fitImage(); else zoomAt(2, e.clientX - r.left, e.clientY - r.top);
  });
  $('lbZoomIn').addEventListener('click', () => zoomAt(1.25));
  $('lbZoomOut').addEventListener('click', () => zoomAt(1 / 1.25));
  $('lbFit').addEventListener('click', fitImage);
  $('lbPrev').addEventListener('click', e => { e.stopPropagation(); stepLb(-1); });
  $('lbNext').addEventListener('click', e => { e.stopPropagation(); stepLb(1); });
  $('lbClose').addEventListener('click', closeLb);
  // the dark area around the image closes it (the stage handles its own clicks above, so a drag
  // to pan does not); so do the empty parts of the top bar and the hint line
  $('lb').addEventListener('click', e => {
    const c = e.target.classList;
    if (e.target === $('lb') || c.contains('lb-top') || c.contains('lb-hint')) closeLb();
  });
  $('lbGoto').addEventListener('click', () => {
    const ex = state.exhibits[state.lbIndex];
    closeLb();
    if (ex){ const n = document.getElementById(ex.anchor); if (n) n.scrollIntoView({block:'center'}); }
  });
  window.addEventListener('resize', () => { if ($('lb').classList.contains('open')) fitImage(); });
}

/* ---------------------------------------------------------------- header hide / show on scroll */
function wireHeader(){
  let lastY = window.scrollY, hidden = false;
  const hdr = $('hdr');
  const setHidden = (h) => {
    if (h === hidden) return;
    hidden = h;
    hdr.classList.toggle('hide', h);
    document.documentElement.classList.toggle('hdr-hidden', h);
  };
  window.addEventListener('scroll', () => {
    const y = window.scrollY;
    if (y < 80) setHidden(false);
    else if (y > lastY + 6) setHidden(true);
    else if (y < lastY - 6) setHidden(false);
    lastY = y;
  }, {passive: true});
}

/* ---------------------------------------------------------------- upload / edit */
function fillSelect(sel, opts, cur){ sel.innerHTML = ''; opts.forEach(o => sel.appendChild(opt(o[0], o[1]))); if (cur !== undefined) sel.value = cur; }
function openUpload(sectorId, editMeta){
  state.editing = editMeta || null;
  const isEdit = !!editMeta;
  $('upTitle').textContent = isEdit ? t('edit_report') : t('upload_report');
  $('drop').hidden = isEdit;
  $('upFile').value = ''; state.upFiles = []; paintChosenFiles();
  // the sub-sector (portfolio management only): the report's own, else the tab on screen
  const upSpace = isEdit ? spaceOf(editMeta.sector) : (sectorId ? spaceOf(sectorId) : state.space);
  const secs = sections(upSpace);
  state.upSpace = upSpace;
  $('upSectionLbl').hidden = !secs;
  if (secs) fillSelect($('upSection'), secs.map(sec => [sec, sectionName(sec)]), isEdit ? sectionOfReport(editMeta) : (secs.includes(state.section) ? state.section : secs[0]));
  paintUploadTypes();
  fillUploadSectors(upSpace, isEdit ? editMeta.sector : sectorId);
  fillSelect($('upQuarter'), [1,2,3,4].map(q => [String(q), 'Q' + q]), String(isEdit ? editMeta.quarter : state.meta.current_quarter));
  fillSelect($('upNature'), [['full', t('full')], ['summary', t('summary')]], isEdit ? editMeta.nature : 'full');
  fillSelect($('upLang'), [['en', t('en')], ['cn', t('cn')], ['', t('auto_detect')]], isEdit ? editMeta.language : state.docLang);
  $('upYear').value = isEdit ? editMeta.year : state.meta.current_year;
  $('upTitleIn').value = isEdit ? editMeta.title : '';
  $('upKeywords').value = isEdit ? (editMeta.keywords || []).join(', ') : '';
  $('upSubmit').textContent = isEdit ? t('save') : t('upload');
  $('upSubmit').disabled = false;
  const msg = $('upMsg'); msg.textContent = ''; msg.className = 'form-msg';
  // "Generate with AI" is offered when the server can call Claude and a sector of the space has a
  // skill (the research panel, the Macro / Market weekly updates); a new report only
  // opened for a Macro / Market sector, the AI mode is offered only when that sector has a skill
  // (the weekly updates do, special topics do not)
  const canAi = aiOn() && !isEdit && (sectorId && upSpace === 'macro'
    ? !!(AI.config.sectors || {})[sectorId]
    : spaceSectors(upSpace).some(s => (AI.config.sectors || {})[s.id]));
  $('upModes').hidden = !canAi;
  AI.space = upSpace;
  $('upDate').value = isEdit && editMeta.date ? editMeta.date : todayIso();
  $('aiWeekYear').value = '';  // the week pickers follow the date until changed
  setUploadMode('file', sectorId);
  $('upOverlay').classList.add('open');
  document.body.style.overflow = 'hidden';
}
/* what the file picker takes: Word and PDF everywhere (read for text, tables and figures); a
   portfolio fund's AID analysis and a Macro / Market special topic also take a PowerPoint deck
   or pictures, read slide by slide: text as text, tables as tables, charts kept whole */
const REPORT_EXTS = ['.docx', '.pdf'];
const DECK_EXTS = ['.pptx', '.ppt'];
const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'];
function imagesAllowed(){
  return (state.upSpace === 'portfolio' && $('upSection').value === 'internal') || ['macro_analysis', 'macro_topics'].includes($('upSector').value);
}
function uploadExts(){ return imagesAllowed() ? REPORT_EXTS.concat(DECK_EXTS, IMAGE_EXTS) : REPORT_EXTS; }
function fileExt(name){ const m = /\.[^.]+$/.exec(name || ''); return m ? m[0].toLowerCase() : ''; }
function paintUploadTypes(){
  const img = imagesAllowed();
  $('upFile').accept = uploadExts().join(',');
  $('upFile').multiple = img;  // several pictures: one report, a slide each
  $('dropTypes').dataset.i18n = img ? 'drop_types_img' : 'drop_types';  // kept through a language switch
  $('dropTypes').textContent = t($('dropTypes').dataset.i18n);
  const keep = (state.upFiles || []).filter(x => uploadExts().includes(fileExt(x.file.name)));
  if (keep.length !== (state.upFiles || []).length){ state.upFiles = keep; paintChosenFiles(); }
}
const isImage = f => IMAGE_EXTS.includes(fileExt(f.name));
/* the files chosen for the upload, in order: a Word or PDF report alone, or one or more
   pictures. Pictures picked, dropped or pasted are added after those already chosen. */
function addUpFiles(files, pasted){
  const msg = $('upMsg'); msg.textContent = ''; msg.className = 'form-msg';
  files = files.filter(f => uploadExts().includes(fileExt(f.name)));
  if (!files.length) return false;
  const pics = files.filter(isImage);
  if (pics.length === files.length && imagesAllowed()){
    if (!pasted) pics.sort((a, b) => a.name.localeCompare(b.name, undefined, {numeric: true}));  // 1, 2, ..., 10
    const before = (state.upFiles || []).filter(x => isImage(x.file));
    state.upFiles = before.concat(pics.map(f => ({file: f, pasted: !!pasted})));
  } else {
    const doc = files.find(f => !isImage(f)) || files[0];
    state.upFiles = [{file: doc, pasted: !!pasted}];
  }
  paintChosenFiles();
  return true;
}
/* under the drop zone: the chosen file's name, or the pictures as numbered thumbnails (slide
   order), each with a button that takes it out */
function paintChosenFiles(){
  const list = state.upFiles || [], box = $('upFiles');
  box.querySelectorAll('img').forEach(im => URL.revokeObjectURL(im.src));
  box.innerHTML = '';
  const pics = list.filter(x => isImage(x.file));
  $('dropFile').textContent = !list.length ? '' : (pics.length > 1 ? t('n_images', {n: pics.length})
    : (list[0].pasted ? t('pasted_image') : list[0].file.name));
  pics.forEach((x, i) => {
    const card = el('div', 'up-thumb');
    const im = document.createElement('img'); im.src = URL.createObjectURL(x.file); im.alt = x.file.name;
    card.appendChild(im);
    card.appendChild(el('span', 'up-thumb-no', String(i + 1)));
    const rm = el('button', 'up-thumb-rm', '×'); rm.type = 'button'; rm.title = t('remove');
    rm.addEventListener('click', () => { state.upFiles = list.filter(y => y !== x); paintChosenFiles(); });
    card.appendChild(rm);
    box.appendChild(card);
  });
  box.hidden = !pics.length;
}
/* Ctrl+V in the upload dialog: a copied picture (a screenshot, an image copied from a page or a
   slide) is added as the next slide; a file copied in Explorer is chosen like a picked one.
   Pictures only where pictures are taken (a portfolio fund's AID analysis); a text paste into
   a field is left alone. */
function onUploadPaste(e){
  if (!$('upOverlay').classList.contains('open') || state.editing || AI.mode === 'ai') return;
  const cd = e.clipboardData; if (!cd) return;
  const files = Array.from(cd.files || []);
  const named = files.filter(f => uploadExts().includes(fileExt(f.name)) && !/^image\.[a-z]+$/i.test(f.name));
  if (named.length){ e.preventDefault(); addUpFiles(named, false); return; }
  const item = Array.from(cd.items || []).find(it => it.kind === 'file' && /^image\//.test(it.type));
  const blob = item ? item.getAsFile() : files.find(f => /^image\//.test(f.type));
  if (!blob){
    if (files.length){ e.preventDefault(); const msg = $('upMsg'); msg.className = 'form-msg err'; msg.textContent = t(imagesAllowed() ? 'choose_file_img' : 'choose_file'); }
    return;  // text: let it paste into the field
  }
  e.preventDefault();
  if (!imagesAllowed()){ const msg = $('upMsg'); msg.className = 'form-msg err'; msg.textContent = t('paste_img_not_here'); return; }
  const ext = ({'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'image/bmp': '.bmp'})[blob.type] || '.png';
  // named after the fund and tab: the report's title when Claude finds none on the picture
  addUpFiles([new File([blob], pastedName() + ext, {type: blob.type || 'image/png'})], true);
}
/* a pasted picture has no file name: the fund and the tab give one (the reader shows the
   quarter beside the title) */
function pastedName(){
  const s = sectorById($('upSector').value);
  return [s ? sectorName(s) : '', state.upSpace === 'portfolio' ? sectionName('internal') : ''].filter(Boolean).join(' ').replace(/[\/:*?"<>|]/g, ' ') || 'pasted-image';
}
function todayIso(){ const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
/* a dated sector (the weekly updates): the dialog asks for the date of the update, not a year and quarter */
function datedUpload(){ return spaceOf($('upSector').value) === 'macro'; }
function applyDated(){
  const dated = datedUpload();
  $('upDateLbl').hidden = !dated; $('upYearLbl').hidden = dated; $('upQuarterLbl').hidden = dated;
  if (dated){ const d = $('upDate').value || todayIso(); $('upDate').value = d; $('upYear').value = d.slice(0, 4); $('upQuarter').value = String(Math.floor((+d.slice(5, 7) - 1) / 3) + 1); }
  if (AI.mode === 'ai'){ $('upLangLbl').parentElement.hidden = dated; $('aiNote').textContent = t(dated ? 'ai_note_weekly' : 'ai_note'); }
  else $('upLangLbl').parentElement.hidden = false;
  $('aiWeekRow').hidden = !(dated && AI.mode === 'ai');
  if (dated && AI.mode === 'ai' && !$('aiWeekYear').value) setAiWeekFromDate($('upDate').value);
  if (dated && AI.mode === 'ai') paintAiWeek();
}
/* the week of the update that Claude writes ("Weekly Market Update YYYYMM WeekN"): weeks run
   Monday to Sunday and week 1 is the week that contains the 1st, the weekly-market-update
   Skill's own rule; the pickers start from the date given and can be changed */
function mondayWeekOfMonth(y, m, d){ const first = new Date(y, m - 1, 1).getDay(); const offset = (first + 6) % 7; return Math.floor((d - 1 + offset) / 7) + 1; }
function weeksInMonth(y, m){ const days = new Date(y, m, 0).getDate(); return mondayWeekOfMonth(y, m, days); }
function setAiWeekFromDate(iso){
  const y = +iso.slice(0, 4), m = +iso.slice(5, 7), d = +iso.slice(8, 10);
  $('aiWeekYear').value = y;
  fillSelect($('aiWeekMonth'), Array.from({length: 12}, (_, i) => [String(i + 1), monthName(y, i + 1)]), String(m));
  fillSelect($('aiWeekWeek'), Array.from({length: weeksInMonth(y, m)}, (_, i) => [String(i + 1), t('week_n', {n: i + 1})]), String(mondayWeekOfMonth(y, m, d)));
}
function aiWeekKey(){ const y = $('aiWeekYear').value, m = String($('aiWeekMonth').value).padStart(2, '0'), w = $('aiWeekWeek').value; return y && m && w ? y + m + ' Week' + w : ''; }
function paintAiWeek(){
  const y = +$('aiWeekYear').value, m = +$('aiWeekMonth').value;
  if (y && m){
    const cur = $('aiWeekWeek').value;
    fillSelect($('aiWeekWeek'), Array.from({length: weeksInMonth(y, m)}, (_, i) => [String(i + 1), t('week_n', {n: i + 1})]), cur);
    if (!$('aiWeekWeek').value) $('aiWeekWeek').value = '1';
  }
  $('aiWeekLabel').textContent = aiWeekKey() ? 'Weekly Market Update ' + aiWeekKey() + ' · ' + t('ai_week_hint') : '';
}
/* for the other views (the Macro / Market page): open the upload dialog on a sector */
window.AIDPanel = {
  openUpload(sectorId){ openUpload(sectorId); },
};
/* the sector list of the upload dialog: the space's sectors (every fund, whichever sub-sector is chosen) */
function fillUploadSectors(space, want){
  const choices = spaceSectors(space);
  const cur = want || $('upSector').value;
  fillSelect($('upSector'), choices.map(s => [s.id, sectorName(s)]), choices.some(s => s.id === cur) ? cur : (choices[0] && choices[0].id));
  paintUploadTypes();  // a special topic takes decks and pictures, a weekly update does not
}
/* the upload dialog's two modes: a hand-picked file, or a report that Claude generates with the
   sector's skill from source files dropped into the dialog */
function setUploadMode(mode, sectorId){
  AI.mode = mode;
  const ai = mode === 'ai', isEdit = !!state.editing;
  $('modeFile').classList.toggle('on', !ai); $('modeAi').classList.toggle('on', ai);
  $('drop').hidden = ai || isEdit;
  $('upNatureLbl').hidden = ai; $('upKeywordsLbl').hidden = ai;
  $('upSectionLbl').hidden = ai || !sections();
  $('aiFields').hidden = !ai;
  $('upLangLbl').textContent = t(ai ? 'ai_lang' : 'u_lang');
  $('upSubmit').textContent = ai ? t('ai_generate') : (isEdit ? t('save') : t('upload'));
  const cur = $('upSector').value || sectorId;
  if (ai){
    const able = spaceSectors(AI.space || state.space).filter(s => AI.config.sectors[s.id]);
    fillSelect($('upSector'), able.map(s => [s.id, sectorName(s)]), able.some(s => s.id === cur) ? cur : (able[0] && able[0].id));
    fillSelect($('upLang'), [['en', t('en')], ['cn', t('cn')]], state.docLang === 'cn' ? 'cn' : 'en');
    renderAiFiles(); renderAiDir();
    $('aiProgress').hidden = !AI.job; if (AI.job) renderAiJob(AI.job);
  } else {
    fillUploadSectors(AI.space || state.space, cur);
    fillSelect($('upLang'), [['en', t('en')], ['cn', t('cn')], ['', t('auto_detect')]], isEdit ? state.editing.language : state.docLang);
  }
  applyDated();
}
/* the source files dropped or chosen so far (File objects); dropping more adds to the list */
function addAiFiles(list){
  Array.from(list || []).forEach(f => { if (!AI.files.some(x => x.name === f.name && x.size === f.size)) AI.files.push(f); });
  renderAiFiles();
}
function renderAiFiles(){
  const box = $('aiFiles'); box.innerHTML = '';
  box.hidden = !AI.files.length;
  AI.files.forEach((f, i) => {
    const row = el('label');
    row.appendChild(el('span', null, f.name));
    row.appendChild(el('span', 'sz', Math.max(1, Math.round(f.size / 1024)) + ' KB'));
    const rm = el('button', 'rm', '✕'); rm.type = 'button'; rm.title = t('remove');
    rm.addEventListener('click', () => { AI.files.splice(i, 1); renderAiFiles(); });
    row.appendChild(rm);
    box.appendChild(row);
  });
}
/* the folder the generated documents are saved to: picked with the browser's folder dialog
   (Chrome / Edge on https or localhost); elsewhere the files are downloaded instead */
function canPickDir(){ return typeof window.showDirectoryPicker === 'function'; }
function renderAiDir(){
  $('aiPickDir').disabled = !canPickDir();
  $('aiDirName').textContent = AI.dir ? AI.dir.name : t(canPickDir() ? 'ai_dir_none' : 'ai_dir_unsupported');
}
async function pickAiDir(){
  try { AI.dir = await window.showDirectoryPicker({mode: 'readwrite'}); }
  catch (e) { if (e && e.name !== 'AbortError') toast(e.message); }
  renderAiDir();
}
/* after a job: write the generated documents into the picked folder, or download them */
async function saveAiOutputs(job){
  const outputs = job.outputs || [];
  if (!outputs.length) return;
  if (AI.dir){
    let n = 0;
    for (const o of outputs){
      try {
        const r = await fetch(DL.aiJobFileUrl(job.id, o.name)); if (!r.ok) throw new Error(r.status + ' ' + o.name);
        const fh = await AI.dir.getFileHandle(o.name, {create: true});
        const w = await fh.createWritable(); await w.write(await r.blob()); await w.close();
        n++;
      } catch (e) { toast(e.message); }
    }
    toast(t('ai_saved', {n, dir: AI.dir.name}));
  } else {
    for (const o of outputs){
      const a = document.createElement('a'); a.href = DL.aiJobFileUrl(job.id, o.name); a.download = o.name;
      document.body.appendChild(a); a.click(); a.remove();
      await new Promise(res => setTimeout(res, 600));
    }
    toast(t('ai_downloaded'));
  }
}
function renderAiJob(job){
  const box = $('aiProgress'); box.hidden = false;
  box.textContent = (job.log || []).join('\n') || '…';
  box.scrollTop = box.scrollHeight;
}
/* start a generation job and follow it until it ends; the dialog may be closed meanwhile */
async function aiGenerateSubmit(){
  const msg = $('upMsg'), btn = $('upSubmit');
  if (!AI.files.length){ msg.className = 'form-msg err'; msg.textContent = t('ai_no_files'); return; }
  const fd = new FormData();
  AI.files.forEach(f => fd.append('files', f, f.name));
  if (datedUpload()) applyDated();
  fd.append('sector', $('upSector').value); fd.append('year', $('upYear').value); fd.append('quarter', $('upQuarter').value);
  fd.append('language', $('upLang').value); fd.append('title', $('upTitleIn').value.trim());
  if (datedUpload()){ fd.append('date', $('upDate').value); fd.append('week', aiWeekKey()); }
  btn.disabled = true; msg.className = 'form-msg'; msg.textContent = '…';
  try {
    const res = await DL.aiGenerate(fd);
    AI.job = {id: res.job, state: 'queued', log: []};
    AI.files = []; renderAiFiles();
    msg.textContent = t('ai_started');
    renderAiJob(AI.job);
    pollAiJob();
  } catch (e) { msg.className = 'form-msg err'; msg.textContent = e.message; btn.disabled = false; }
}
function pollAiJob(){
  clearTimeout(AI.timer);
  if (!AI.job) return;
  AI.timer = setTimeout(async () => {
    try {
      const job = await DL.aiJob(AI.job.id);
      AI.job = job;
      if (!$('aiProgress').hidden || $('upOverlay').classList.contains('open')) renderAiJob(job);
      if (job.state === 'done' || job.state === 'error'){
        const done = job.state === 'done';
        AI.job = null; $('upSubmit').disabled = false;
        const msg = $('upMsg'); msg.className = 'form-msg ' + (done ? 'ok' : 'err'); msg.textContent = done ? t('ai_done') : (t('ai_failed') + ': ' + (job.error || ''));
        if (done){
          toast(t('ai_done'));
          await saveAiOutputs(job);
          await loadAll();
          const first = (job.reports || [])[0];
          closeUpload();
          if (first) nav(hashReport(first.id)); else route();
        } else toast(t('ai_failed') + ': ' + (job.error || ''));
        return;
      }
    } catch (e) { /* the server may be busy; keep polling */ }
    pollAiJob();
  }, 3000);
}

/* ---------------------------------------------------------------- AI chat: edits the report on screen */
function aiThread(){ return state.reportId ? (AI.threads[state.reportId] = AI.threads[state.reportId] || []) : null; }
function renderAiChat(){
  if ($('aiChat').hidden) return;
  $('aiCtx').textContent = state.reportId && state.report ? t('ai_ctx', {title: state.report.meta.title}) : t('ai_ctx_none');
  const box = $('aiMsgs'); box.innerHTML = '';
  (aiThread() || []).forEach(m => box.appendChild(el('div', 'ai-msg ' + (m.role === 'user' ? 'user' : 'bot' + (m.error ? ' err' : '')), m.content)));
  if (AI.waiting) box.appendChild(el('div', 'ai-msg bot wait', t('ai_thinking')));
  box.scrollTop = box.scrollHeight;
  $('aiInput').disabled = !state.reportId || !!AI.waiting; $('aiSend').disabled = !state.reportId || !!AI.waiting;
}
async function sendAiMessage(){
  const text = $('aiInput').value.trim();
  const th = aiThread();
  if (!text || !th || AI.waiting) return;
  const id = state.reportId;
  th.push({role: 'user', content: text});
  $('aiInput').value = ''; AI.waiting = true; renderAiChat();
  try {
    const res = await DL.aiChat(id, th.filter(m => !m.error));
    th.push({role: 'assistant', content: res.reply || (res.changed ? t('ai_changed') : '…')});
    if (res.changed){
      toast(t('ai_changed'));
      // the report on screen is the one that changed (the user may have navigated meanwhile)
      if (state.reportId === id) await renderReport(id, null);
    }
  } catch (e) { th.push({role: 'assistant', content: e.message, error: true}); }
  AI.waiting = false; renderAiChat();
}
function wireAi(){
  $('modeFile').addEventListener('click', () => setUploadMode('file'));
  $('modeAi').addEventListener('click', () => setUploadMode('ai'));
  const drop = $('aiDrop'), file = $('aiFile');
  file.addEventListener('change', () => { addAiFiles(file.files); file.value = ''; });
  ['dragenter', 'dragover'].forEach(evn => drop.addEventListener(evn, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(evn => drop.addEventListener(evn, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => addAiFiles(e.dataTransfer.files));
  $('aiPickDir').addEventListener('click', pickAiDir);
  $('aiFab').addEventListener('click', () => { const c = $('aiChat'); c.hidden = !c.hidden; renderAiChat(); if (!c.hidden) $('aiInput').focus(); });
  $('aiClose').addEventListener('click', () => { $('aiChat').hidden = true; });
  $('aiForm').addEventListener('submit', e => { e.preventDefault(); sendAiMessage(); });
  $('aiInput').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey){ e.preventDefault(); sendAiMessage(); } });
}
function closeUpload(){ $('upOverlay').classList.remove('open'); unlockScroll(); }
async function submitUpload(ev){
  ev.preventDefault();
  const msg = $('upMsg');
  const btn = $('upSubmit');
  const sector = $('upSector').value, year = $('upYear').value, quarter = $('upQuarter').value;
  const language = $('upLang').value, nature = $('upNature').value;
  const title = $('upTitleIn').value.trim(), keywords = $('upKeywords').value.trim();
  const section = sections(spaceOf(sector)) ? $('upSection').value : '';
  if (AI.mode === 'ai' && !state.editing){ await aiGenerateSubmit(); return; }
  try {
    btn.disabled = true;
    if (state.editing){
      msg.className = 'form-msg'; msg.textContent = '…';
      const m = await DL.updateReport(state.editing.id, {sector, year: +year, quarter: +quarter, language, nature, title, keywords, section});
      closeUpload();
      if (afterWrite(m)) return;
      toast(t('save')); await loadAll();
      nav(hashReport(m.id)); route();
      return;
    }
    const files = (state.upFiles || []).map(x => x.file).filter(f => uploadExts().includes(fileExt(f.name)));
    if (!files.length){ msg.className = 'form-msg err'; msg.textContent = t(imagesAllowed() ? 'choose_file_img' : 'choose_file'); btn.disabled = false; return; }
    msg.className = 'form-msg'; msg.textContent = t('uploading');
    if (datedUpload()) applyDated();
    const fields = {sector, year: $('upYear').value, quarter: $('upQuarter').value, nature, language, title, keywords, section};
    if (datedUpload()) fields.date = $('upDate').value;
    const m = await DL.upload(fields, files.length > 1 ? files : files[0]);
    closeUpload();
    if (afterWrite(m)) return;
    toast((m.replaced && m.replaced.length ? t('upload_replaced') : t('upload_ok'))
      + (m.translating ? ' · ' + t('upload_translating', {lang: t(m.language === 'en' ? 'cn' : 'en')}) : ''));
    await loadAll();
    nav(hashReport(m.id)); route();
  } catch (e) {
    if (e.needLogin){ closeUpload(); handleErr(e); return; }
    msg.className = 'form-msg err'; msg.textContent = e.message;
  } finally { btn.disabled = false; }
}
function wireUpload(){
  const drop = $('drop'), file = $('upFile');
  file.addEventListener('change', () => { addUpFiles(Array.from(file.files), false); file.value = ''; });
  document.addEventListener('paste', onUploadPaste);
  ['dragenter', 'dragover'].forEach(evn => drop.addEventListener(evn, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(evn => drop.addEventListener(evn, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => { if (e.dataTransfer.files.length && !addUpFiles(Array.from(e.dataTransfer.files), false)){ const msg = $('upMsg'); msg.className = 'form-msg err'; msg.textContent = t(imagesAllowed() ? 'choose_file_img' : 'choose_file'); } });
  $('upForm').addEventListener('submit', submitUpload);
  $('upClose').addEventListener('click', closeUpload);
  $('upCancel').addEventListener('click', closeUpload);
  $('upOverlay').addEventListener('click', e => { if (e.target === $('upOverlay')) closeUpload(); });
  $('uploadBtn').addEventListener('click', () => openUpload(state.sectorId));
  $('upSector').addEventListener('change', () => { applyDated(); paintUploadTypes(); });
  $('upDate').addEventListener('change', () => { if (datedUpload()) setAiWeekFromDate($('upDate').value); applyDated(); });
  ['aiWeekYear', 'aiWeekMonth', 'aiWeekWeek'].forEach(id => $(id).addEventListener('change', paintAiWeek));
  // the dashboard's upload button: the sector picker lists the current space's sectors
  $('dashUploadBtn').addEventListener('click', () => openUpload(null));
  // choosing the other sub-sector switches the fund list to that sub-sector's funds
  $('upSection').addEventListener('change', () => { fillUploadSectors(state.editing ? spaceOf(state.editing.sector) : state.space, null); paintUploadTypes(); });
}

/* ---------------------------------------------------------------- sector manager (add / edit / remove) */
const SECTOR_KEYS = ['id', 'code', 'name_en', 'name_cn', 'region', 'coverage_en', 'coverage_cn', 'status', 'space', 'category'];
function cleanSector(s){ const o = {}; SECTOR_KEYS.forEach(k => { if (s[k] !== undefined) o[k] = s[k]; }); if (!o.status) o.status = 'active'; return o; }
function slugId(name){ return name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || ('sector_' + Date.now().toString(36)); }
/* persist the sector list of the current space (static mode commits data/sectors.json; API mode
   diffs) and refresh state. The file holds every space, in SPACES order (research sectors
   first); only the current space's part is replaced. */
async function commitSectors(spaceList){
  const part = (sp) => sp !== state.space ? spaceSectors(sp) : spaceList;
  const clean = SPACE_IDS.map(part).flat().map(cleanSector);
  const res = await DL.saveSectors(clean);
  if (res && res.pending){
    // keep report counts/periods from the current state until the rebuild
    state.sectors = clean.map(s => Object.assign({}, sectorById(s.id) || {}, s));
    afterWrite(res);
  } else {
    await loadAll();
  }
}
function openSectorManager(editSector){
  renderSectorList();
  fillSectorForm(editSector || null);
  $('secMsg').textContent = ''; $('secMsg').className = 'form-msg';
  $('secOverlay').classList.add('open');
  document.body.style.overflow = 'hidden';
}
function closeSectorManager(){ $('secOverlay').classList.remove('open'); unlockScroll(); }
function fillSectorForm(s){
  $('sId').value = s ? s.id : '';
  $('secFormTitle').textContent = s ? t('edit_sector') + ' · ' + sectorName(s) : t('add_sector');
  $('sNameEn').value = s ? (s.name_en || '') : '';
  $('sNameCn').value = s ? (s.name_cn || '') : '';
  $('sCode').value = s ? (s.code || '') : '';
  $('sRegion').value = s ? (s.region || '') : '';
  // the strategy category (portfolio funds only): the known ones, plus the fund's own if it is not listed
  const catRow = $('sCategoryRow'), cat = $('sCategory');
  catRow.hidden = state.space !== 'portfolio';
  cat.innerHTML = '';
  cat.appendChild(opt('', '—'));
  const known = CATEGORIES.map(c => c[0]);
  known.concat(s && s.category && !known.includes(s.category) ? [s.category] : []).forEach(k => cat.appendChild(opt(k, categoryLabel(k))));
  cat.value = s ? (s.category || '') : '';
  $('sCovEn').value = s ? (s.coverage_en || []).join(', ') : '';
  $('sCovCn').value = s ? (s.coverage_cn || []).join(', ') : '';
  $('secSubmit').textContent = s ? t('save') : t('add_sector');
  $('secCancelEdit').hidden = !s;
}
function renderSectorList(){
  const list = $('secList'); list.innerHTML = '';
  const saveOrder = async () => {
    const ids = Array.from(list.querySelectorAll('.sec-row')).map(r => r.dataset.id);
    const ordered = ids.map(id => sectorById(id)).filter(Boolean);
    try {
      await commitSectors(ordered);
      renderSectorList(); if (state.view === 'dash') renderDash(); else buildNav();
      toast(t('order_saved'));
    } catch (e) { handleErr(e); renderSectorList(); }
  };
  let dragging = null;
  const clearMarks = () => list.querySelectorAll('.sec-row').forEach(r => r.classList.remove('drop-before', 'drop-after'));
  spaceSectors().forEach((s, idx) => {
    const row = el('div', 'sec-row');
    row.dataset.id = s.id; row.draggable = true;
    const grip = el('span', 'grip', '⋮⋮'); grip.title = t('drag_hint');
    row.appendChild(grip);
    row.addEventListener('dragstart', e => {
      dragging = row; row.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', s.id); } catch (err) {}
    });
    row.addEventListener('dragend', () => { row.classList.remove('dragging'); clearMarks(); dragging = null; });
    row.addEventListener('dragover', e => {
      if (!dragging || dragging === row) return;
      e.preventDefault(); e.dataTransfer.dropEffect = 'move';
      const r = row.getBoundingClientRect();
      const before = (e.clientY - r.top) < r.height / 2;
      clearMarks();
      row.classList.add(before ? 'drop-before' : 'drop-after');
    });
    row.addEventListener('dragleave', () => row.classList.remove('drop-before', 'drop-after'));
    row.addEventListener('drop', e => {
      if (!dragging || dragging === row) return;
      e.preventDefault();
      const r = row.getBoundingClientRect();
      const before = (e.clientY - r.top) < r.height / 2;
      clearMarks();
      list.insertBefore(dragging, before ? row : row.nextSibling);
      dragging.classList.remove('dragging'); dragging = null;
      saveOrder();
    });
    row.appendChild(el('span', 'sc-code', s.code));
    const nq = sectorQuarters(s.id);
    const nm = el('span', 'nm'); nm.textContent = s.name_en;
    // the Chinese name, unless it is the same (fund names stay as they are)
    nm.appendChild(el('span', null, [s.name_cn !== s.name_en ? s.name_cn : '', nq ? nReports(nq) : ''].filter(Boolean).join(' · ')));
    const cov = sectorCoverage(s); if (cov) nm.appendChild(el('span', 'cov', cov));
    row.appendChild(nm);
    const ed = el('button', null, t('edit')); ed.type = 'button';
    ed.addEventListener('click', () => { fillSectorForm(s); $('sNameEn').focus(); });
    row.appendChild(ed);
    const rm = el('button', 'rm', t('remove')); rm.type = 'button';
    rm.disabled = nq > 0; if (nq > 0) rm.title = t('sector_has_reports');
    rm.addEventListener('click', async () => {
      if (!confirm(t('confirm_remove_sector'))) return;
      try { await commitSectors(spaceSectors().filter(x => x.id !== s.id)); renderSectorList(); if (state.view === 'dash') renderDash(); else buildNav(); }
      catch (e) { handleErr(e); }
    });
    row.appendChild(rm);
    list.appendChild(row);
  });
}
function wireSectorManager(){
  $('secClose').addEventListener('click', closeSectorManager);
  $('secOverlay').addEventListener('click', e => { if (e.target === $('secOverlay')) closeSectorManager(); });
  $('secCancelEdit').addEventListener('click', () => fillSectorForm(null));
  $('secEditBtn').addEventListener('click', () => { const s = sectorById(state.sectorId); if (s) openSectorManager(s); });
  $('secForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const split = v => v.split(/[,，;；/／]/).map(x => x.trim()).filter(Boolean);
    const covEn = split($('sCovEn').value), covCn = split($('sCovCn').value);
    const payload = {
      name_en: $('sNameEn').value.trim(), name_cn: $('sNameCn').value.trim(), code: $('sCode').value.trim().toUpperCase(),
      region: $('sRegion').value.trim(), coverage_en: covEn.length ? covEn : covCn, coverage_cn: covCn.length ? covCn : covEn,
      category: state.space === 'portfolio' ? $('sCategory').value : undefined,
    };
    const id = $('sId').value;
    if (!payload.name_en){ $('secMsg').className = 'form-msg err'; $('secMsg').textContent = t('s_name_en'); return; }
    try {
      let list;
      if (id) list = spaceSectors().map(s => s.id === id ? Object.assign({}, s, payload) : s);
      else {
        const nid = slugId(payload.name_en);
        if (sectorById(nid)) throw new Error('sector exists');
        const extra = {id: nid, status: 'active', space: state.space};
        list = spaceSectors().concat([Object.assign(extra, payload, {code: payload.code || payload.name_en.split(/\s+/).map(w => w[0]).join('').toUpperCase().slice(0, 4), name_cn: payload.name_cn || payload.name_en, region: payload.region || (state.space === 'research' ? 'Global' : '')})]);
      }
      await commitSectors(list);
      $('secMsg').className = 'form-msg ok'; $('secMsg').textContent = t('sector_saved');
      renderSectorList(); fillSectorForm(null);
      if (state.view === 'dash') renderDash(); else { buildNav(); route(); }
    } catch (e) { if (e.needLogin) handleErr(e); $('secMsg').className = 'form-msg err'; $('secMsg').textContent = e.message; }
  });
}

/* ---------------------------------------------------------------- views + routing */
function showView(v){
  if (v !== 'art') pdfClose();
  state.view = v;
  $('view-dash').hidden = v !== 'dash';
  $('view-art').hidden = v !== 'art';
  $('view-news').hidden = v !== 'news';
  $('view-factors').hidden = v !== 'factors';
  $('view-macro').hidden = v !== 'macro';
  $('searchWrap').style.visibility = v === 'art' ? '' : 'hidden';
  renderAiChat();
}
/* news tracker: the Credit News Radar module (news.js) renders into #view-news and follows the UI language */
function renderNews(){
  showView('news');
  state.sectorId = null; state.reportId = null; state.report = null;
  buildNav();
  if (window.NewsTracker) window.NewsTracker.mount(state.lang);
  document.title = t('news_title') + ' | Junson Capital';
}
/* fund key factors: factors.js renders into #view-factors (sub-tab and month come from the address) */
function renderFactors(tab, ym){
  showView('factors');
  state.sectorId = null; state.reportId = null; state.report = null;
  buildNav();
  if (window.FundFactors) window.FundFactors.mount(state.lang, tab, ym);
  document.title = t('factors_title') + ' | Junson Capital';
}
/* macro / market: macro.js renders into #view-macro (the month comes from the address) */
function renderMacro(topic, ym){
  showView('macro');
  state.sectorId = null; state.reportId = null; state.report = null;
  buildNav();
  if (window.MacroMarket) window.MacroMarket.mount(state.lang, topic, ym);
  document.title = t('mk_title') + ' | Junson Capital';
}
function parseHash(){
  const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
  if (!h) return {view: 'factors', tab: null, ym: null};  // home: the latest Investment performance
  const p = h.split('/');
  if (p[0] === 'news') return {view: 'news'};
  if (p[0] === 'factors') return {view: 'factors', tab: p[1] || null, ym: p[2] || null};
  if (p[0] === 'macro') return {view: 'macro', topic: p[1] || null, ym: p[2] || null};  // #/macro/<topic>[/<YYYY-MM>]
  if (SPACES[p[0]]){
    // #/research[/s/<id>], #/portfolio[/<section>][/s/<id>] (the section is a tab of the fund's page)
    const secs = SPACES[p[0]].sections || [];
    let i = 1, section = null;
    if (secs.includes(p[i])){ section = p[i]; i++; }
    if (p[i] === 's' && p[i + 1]) return {view: 'sector', id: p[i + 1], section};
    return {view: 'dash', space: p[0]};
  }
  if (p[0] === 's' && p[1]) return {view: 'sector', id: p[1]};
  if (p[0] === 'r' && p[1]) return {view: 'art', id: p[1], anchor: p.slice(2).join('/') || null};
  return {view: 'dash', space: 'research'};
}
/* A dashboard or fund page shows the reports as they are now: an upload made in another tab, on
   another computer or on the server since the list was loaded appears without refreshing the page
   (the list is reloaded when it is more than 30 seconds old; this tab's own uploads reload it at once). */
const RELOAD_AFTER_MS = 30000;
async function freshen(){
  if (DL.mode !== 'api' || Date.now() - (state.loadedAt || 0) < RELOAD_AFTER_MS) return;
  try { await loadAll(); } catch (e) { /* keep the list we have; the next visit tries again */ }
}
async function route(){
  const h = parseHash();
  if (window.MacroMarket && MacroMarket.canLeave && !MacroMarket.canLeave()) return;  // a slide brief being edited
  if (RE.on){  // the editing mode: a jump inside the report stays in it; leaving asks first
    if (h.view === 'art' && h.id === state.reportId && state.view === 'art'){ if (h.anchor){ const n = document.getElementById(h.anchor); if (n) n.scrollIntoView(); } return; }
    if (!leaveReportEdit()){ history.replaceState(null, '', RE.hash); return; }
  }
  try {
    if (h.view === 'dash' || h.view === 'sector') await freshen();
    if (h.view === 'dash') renderDash(h.space);
    else if (h.view === 'news') renderNews();
    else if (h.view === 'factors') renderFactors(h.tab, h.ym);
    else if (h.view === 'macro') renderMacro(h.topic, h.ym);
    else if (h.view === 'sector') openSector(h.id, h.section || null);
    else if (h.view === 'art'){
      if (state.view === 'art' && state.reportId === h.id && h.anchor){ const n = document.getElementById(h.anchor); if (n) n.scrollIntoView(); return; }
      await renderReport(h.id, h.anchor);
    }
    playEnter();
  } catch (e) { toast(e.message); console.error(e); }
}
/* every click that changes the page plays a short entrance: the new content fades up, and a page
   of cards (the dashboard, a fund's quarters) comes in card by card. The header and the tabs stay
   still. (Nothing moves when the system asks for reduced motion.) */
function playEnter(){
  const nodes = state.view === 'dash' ? [$('sectorCards'), $('exitedCards'), $('dashRecent')]
    : state.view === 'art' ? [$('titleRow'), $('docGrid'), $('emptyReader'), $('fundHome').querySelector('.sector-cards')]
    : [];
  nodes.forEach(n => {
    if (!n || n.hidden || n.closest('[hidden]')) return;
    if (n.classList.contains('sector-cards')) Array.from(n.children).forEach((c, i) => c.style.setProperty('--i', Math.min(i, 14)));
    n.classList.remove('enter'); void n.offsetWidth; n.classList.add('enter');
  });
}

/* ---------------------------------------------------------------- editing a report in place
   The reader's editing mode (编辑内容): the report is drawn from a working copy of its blocks
   (RE.blocks) with every text, caption, list item and table cell editable where it stands; each
   block has controls to move it, change its kind, insert a new block after it and delete it.
   Typing changes the copy without redrawing; adding, moving and deleting redraw (and can be
   undone). Saving sends the whole list (PUT /api/reports/<id>/content, or an "update_content"
   commit on GitHub Pages); the server keeps unchanged blocks exactly as they were. */
const RE = {on: false, blocks: null, title: '', orig: '', hash: '', undo: [], newImages: {}, cell: null};
const RE_TEXT_KINDS = ['p', 'h1', 'h2', 'h3', 'callout', 'note', 'caption', 'lede', 'ul', 'ol'];
function reActive(){ return RE.on && state.view === 'art'; }
function reNumber(blocks){
  let n = 0;
  const visit = (list) => list.forEach(b => {
    if (b.type === 'layout') b.cells.forEach(visit);
    else if (b.type === 'image' || b.type === 'table'){ n++; b.exhibit = n; b.anchor = 'ex-' + n; }
  });
  visit(blocks);
}
function reSnap(){ return JSON.stringify({b: RE.blocks, t: RE.title}); }
function reChanged(){ return RE.on && reSnap() !== RE.orig; }
function rePlain(html){ const d = document.createElement('div'); d.innerHTML = html || ''; d.querySelectorAll('br').forEach(b => b.replaceWith('\n')); return (d.textContent || '').trim(); }
function reHtml(text){ return escapeHtml(text || '').replace(/\n/g, '<br>'); }
function reKind(b){
  if (b.type === 'heading') return 'h' + b.level;
  if (b.type === 'callout') return 'callout';
  if (b.type === 'list') return b.ordered ? 'ol' : 'ul';
  if (b.type === 'paragraph') return b.style || 'p';
  return null;
}
function reBlockText(b){
  if (b.type === 'heading' || b.type === 'callout') return b.text || '';
  if (b.type === 'list') return b.items.map(rePlain).join('\n');
  return b.html != null ? rePlain(b.html) : (b.text || '');
}
/* the same words as another kind of text block */
function reConvert(b, kind){
  const text = reBlockText(b);
  if (kind === 'h1' || kind === 'h2' || kind === 'h3') return {type: 'heading', level: +kind[1], text: text.replace(/\s+/g, ' ').trim()};
  if (kind === 'callout') return {type: 'callout', text};
  if (kind === 'ul' || kind === 'ol'){
    const items = b.type === 'list' ? b.items.slice() : text.split('\n').map(s => s.trim()).filter(Boolean).map(escapeHtml);
    return {type: 'list', ordered: kind === 'ol', items: items.length ? items : ['']};
  }
  const html = b.type === 'paragraph' ? b.html : (b.type === 'list' ? b.items.join('<br>') : reHtml(text));
  return {type: 'paragraph', html: html || '', text, style: kind === 'p' ? null : kind};
}
function reNew(kind){
  if (kind === 'table') return {type: 'table', header: true, caption: '', note: '', rows: [['', '', ''], ['', '', ''], ['', '', '']]};
  if (kind === 'pagebreak') return {type: 'pagebreak'};
  return reConvert({type: 'paragraph', html: '', text: ''}, kind);
}
function rePush(){ RE.undo.push(JSON.stringify(RE.blocks)); if (RE.undo.length > 60) RE.undo.shift(); }

function enterReportEdit(){
  if (!state.report || RE.on) return;
  RE.blocks = JSON.parse(JSON.stringify(state.report.content.blocks || []));
  reNumber(RE.blocks);
  RE.title = state.report.meta.title || '';
  RE.orig = reSnap(); RE.hash = location.hash; RE.undo = []; RE.newImages = {}; RE.cell = null; RE.on = true;
  document.body.classList.add('re-editing');
  const dt = $('docTitle');
  dt.contentEditable = 'true'; dt.spellcheck = false;
  dt.oninput = () => { RE.title = dt.innerText.replace(/\s+/g, ' ').trim(); rePaint(); };
  dt.onkeydown = (ev) => { if (ev.key === 'Enter'){ ev.preventDefault(); dt.blur(); } };
  $('editContentLabel').textContent = t('re_editing');
  reRender();
}
function leaveReportEdit(force){
  if (!RE.on) return true;
  if (!force && reChanged() && !confirm(t('re_discard'))) return false;
  RE.on = false;
  Object.values(RE.newImages).forEach(x => { try { URL.revokeObjectURL(x.url); } catch (e) {} });
  RE.newImages = {};
  document.body.classList.remove('re-editing');
  const dt = $('docTitle'); dt.contentEditable = 'false'; dt.oninput = dt.onkeydown = null;
  $('editContentLabel').textContent = t('re_edit');
  return true;
}
/* leave the mode and draw the report as saved */
function reClose(){
  if (!leaveReportEdit()) return;
  renderReport(state.reportId);
}
function reRender(focus){
  const art = $('art'), y = window.scrollY;
  art.innerHTML = '';
  state.exhibits = [];
  reNumber(RE.blocks);
  art.appendChild(reBar());
  const box = el('div', 're-doc');
  reBlocks(RE.blocks, box);
  if (!RE.blocks.length) box.appendChild(reInsert(RE.blocks, 0, t('re_add')));
  art.appendChild(box);
  window.scrollTo(0, y);
  rePaint();
  if (focus){
    const n = art.querySelector('[data-re-focus="' + focus + '"]');
    if (n){ n.focus(); const r = document.createRange(); r.selectNodeContents(n); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
  }
}
let reFocusSeq = 0;
function reBar(){
  const bar = el('div', 're-bar');
  bar.appendChild(el('span', 're-state'));
  const undo = el('button', 're-undo', '↶ ' + t('re_undo')); undo.type = 'button';
  undo.onclick = () => { if (!RE.undo.length) return; RE.blocks = JSON.parse(RE.undo.pop()); reRender(); };
  bar.appendChild(undo);
  bar.appendChild(reInsert(RE.blocks, null, t('re_add_end')));
  const cancel = el('button', null, t('re_done')); cancel.type = 'button'; cancel.onclick = reClose;
  const save = el('button', 'primary re-save', t('re_save')); save.type = 'button'; save.onclick = reSave;
  bar.appendChild(cancel); bar.appendChild(save);
  return bar;
}
function rePaint(){
  const bar = document.querySelector('#art .re-bar');
  if (!bar) return;
  const ch = reChanged();
  bar.querySelector('.re-state').textContent = t('re_mode') + ' · ' + (ch ? t('re_changed') : t('re_unchanged'));
  bar.classList.toggle('dirty', ch);
  bar.querySelector('.re-save').disabled = !ch;
  bar.querySelector('.re-undo').disabled = !RE.undo.length;
}
let rePaintTimer = 0;
function reTyped(){ clearTimeout(rePaintTimer); rePaintTimer = setTimeout(rePaint, 150); }
/* a select that inserts a new block into list at index i (null: at the end) */
function reInsert(list, i, label){
  const s = el('select', 're-ins');
  s.appendChild(opt('', '+ ' + label));
  [['p', 're_k_p'], ['h1', 're_k_h1'], ['h2', 're_k_h2'], ['h3', 're_k_h3'], ['ul', 're_k_ul'], ['ol', 're_k_ol'], ['table', 're_k_table'],
   ['image', 're_k_image'], ['callout', 're_k_callout'], ['note', 're_k_note'], ['pagebreak', 're_k_pagebreak']].forEach(([v, k]) => s.appendChild(opt(v, t(k))));
  s.onchange = () => {
    const kind = s.value; s.value = '';
    if (!kind) return;
    const at = i == null ? list.length : i;
    if (kind === 'image'){ rePickImage(list, at); return; }
    rePush();
    const b = reNew(kind);
    const id = 'n' + (++reFocusSeq);
    b._focus = id;
    list.splice(at, 0, b);
    reRender(id);
  };
  return s;
}
function rePickImage(list, at){
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/gif,image/webp';
  inp.onchange = async () => {
    const f = inp.files && inp.files[0];
    if (!f) return;
    if (f.size > 10 * 1024 * 1024){ toast(t('re_img_big')); return; }
    const url = URL.createObjectURL(f);
    const size = await new Promise(res => { const im = new Image(); im.onload = () => res([im.naturalWidth, im.naturalHeight]); im.onerror = () => res([0, 0]); im.src = url; });
    if (!size[0]){ URL.revokeObjectURL(url); toast(t('re_img_bad')); return; }
    let name;
    try {
      if (DL.addImage) name = (await DL.addImage(state.reportId, f)).name;
      else {  // GitHub Pages: the picture is committed with the content
        const ext = {'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp'}[f.type] || 'png';
        name = 'edit_' + Array.from(crypto.getRandomValues(new Uint8Array(5)), x => x.toString(16).padStart(2, '0')).join('') + '.' + ext;
        const buf = new Uint8Array(await f.arrayBuffer());
        let bin = ''; for (let k = 0; k < buf.length; k += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(k, k + 0x8000));
        RE.newImages[name] = {url, b64: btoa(bin)};
      }
    } catch (e) { URL.revokeObjectURL(url); handleErr(e); return; }
    if (DL.addImage) RE.newImages[name] = {url};
    rePush();
    list.splice(at, 0, {type: 'image', src: name, caption: '', note: '', width: size[0], height: size[1]});
    reRender();
  };
  inp.click();
}
function reImgUrl(name){ return (RE.newImages[name] && RE.newImages[name].url) || imgUrl(name); }
/* an editable piece of text: onText(node) runs on every keystroke */
function reEditable(node, onText, ph, plain){
  node.contentEditable = 'true';
  node.dataset.ph = ph || '';
  node.addEventListener('input', () => { onText(node); reTyped(); });
  node.addEventListener('paste', (ev) => {  // pasted text comes in plain (no foreign styles)
    const txt = ev.clipboardData && ev.clipboardData.getData('text/plain');
    if (txt == null) return;
    ev.preventDefault();
    document.execCommand('insertText', false, plain ? txt.replace(/\s*\n\s*/g, ' ') : txt);
  });
  return node;
}
function reBlocks(list, target){
  list.forEach((b, i) => target.appendChild(reWrap(list, i)));
}
function reWrap(list, i){
  const b = list[i];
  const w = el('div', 're-blk re-' + b.type);
  w._block = b;
  const ctl = el('div', 're-ctl');
  const btn = (txt, title, fn, dis) => { const x = el('button', null, txt); x.type = 'button'; x.title = title; x.disabled = !!dis; x.onclick = fn; ctl.appendChild(x); };
  const kind = reKind(b);
  if (kind){
    const s = el('select', 're-kind');
    RE_TEXT_KINDS.forEach(k => s.appendChild(opt(k, t('re_k_' + k))));
    s.value = kind;
    s.onchange = () => { rePush(); const id = 'n' + (++reFocusSeq); const nb = reConvert(b, s.value); nb._focus = id; list[i] = nb; reRender(id); };
    ctl.appendChild(s);
  }
  btn('↑', t('re_up'), () => { rePush(); [list[i - 1], list[i]] = [list[i], list[i - 1]]; reRender(); }, i === 0);
  btn('↓', t('re_down'), () => { rePush(); [list[i + 1], list[i]] = [list[i], list[i + 1]]; reRender(); }, i === list.length - 1);
  ctl.appendChild(reInsert(list, i + 1, t('re_insert')));
  btn('✕', t('re_delete'), () => { rePush(); list.splice(i, 1); reRender(); });
  w.appendChild(ctl);
  w.appendChild(reBody(b, list, i));
  return w;
}
function reFocusTag(node, b){ if (b._focus){ node.dataset.reFocus = b._focus; delete b._focus; } return node; }
function reBody(b, list, i){
  if (b.type === 'heading'){
    const h = el(b.level === 1 ? 'h2' : (b.level === 2 ? 'h3' : 'h4'), 'h' + b.level, b.text);
    reEditable(h, n => { b.text = n.innerText.replace(/\s+/g, ' ').trim(); }, t('re_ph_heading'), true);
    h.addEventListener('keydown', ev => { if (ev.key === 'Enter'){ ev.preventDefault(); reSplitAfter(list, i, 'p'); } });
    return reFocusTag(h, b);
  }
  if (b.type === 'paragraph'){
    const p = el('p', b.style === 'note' ? 'note' : (b.style === 'caption' ? 'caption' : (b.style === 'lede' ? 'lede' : null)));
    p.innerHTML = b.html != null ? b.html : escapeHtml(b.text || '');
    reEditable(p, n => { b.html = n.innerHTML; b.text = n.innerText.trim(); }, t('re_ph_text'));
    return reFocusTag(p, b);
  }
  if (b.type === 'callout'){
    const c = el('div', 'callout'); c.innerHTML = reHtml(b.text);
    reEditable(c, n => { b.text = n.innerText.trim(); }, t('re_ph_text'));
    return reFocusTag(c, b);
  }
  if (b.type === 'list'){
    const l = el(b.ordered ? 'ol' : 'ul');
    const focus = b._focus; delete b._focus;
    b.items.forEach((it, k) => {
      const li = el('li'); li.innerHTML = it;
      if (k === 0 && focus) li.dataset.reFocus = focus;
      reEditable(li, n => { b.items[k] = n.innerHTML; }, t('re_ph_item'));
      li.addEventListener('keydown', ev => {
        if (ev.key === 'Enter' && !ev.shiftKey){  // a new item after this one
          ev.preventDefault(); rePush();
          b.items.splice(k + 1, 0, '');
          reRenderListFocus(b, k + 1);
        } else if (ev.key === 'Backspace' && !li.innerText.trim() && b.items.length > 1){
          ev.preventDefault(); rePush();
          b.items.splice(k, 1);
          reRenderListFocus(b, Math.max(0, k - 1));
        }
      });
      l.appendChild(li);
    });
    return l;
  }
  if (b.type === 'pagebreak') return el('hr', 'pb');
  if (b.type === 'image') return reFigure(b);
  if (b.type === 'table') return reTable(b);
  if (b.type === 'layout'){
    const wrap = el('div', b.cols === 2 ? 'pair' : 'gridwrap');
    b.cells.forEach(cell => {
      const cd = el('div', 're-cell');
      reBlocks(cell, cd);
      if (!cell.length) cd.appendChild(reInsert(cell, 0, t('re_add')));
      wrap.appendChild(cd);
    });
    return wrap;
  }
  return el('div', 're-unknown', b.type);
}
/* redraw with the caret in item k of list block b */
function reRenderListFocus(b, k){
  reRender();
  // find the list again by its object: the k-th li of the block drawn from b
  const lists = Array.from(document.querySelectorAll('#art .re-blk.re-list'));
  for (const w of lists){
    if (w._block === b){ const li = w.querySelectorAll('li')[k]; if (li){ li.focus(); const r = document.createRange(); r.selectNodeContents(li); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } break; }
  }
}
/* Enter at the end of a heading: a new paragraph after it */
function reSplitAfter(list, i, kind){
  rePush();
  const b = reNew(kind), id = 'n' + (++reFocusSeq); b._focus = id;
  list.splice(i + 1, 0, b);
  reRender(id);
}
function reFigure(b){
  const fig = el('figure', b.slide ? 'fig slide' : 'fig');
  const head = el('div', 'fig-head');
  head.appendChild(reEditable(el('span', 'fig-cap', b.caption || ''), n => { b.caption = n.innerText.replace(/\s+/g, ' ').trim(); }, t('re_ph_caption'), true));
  fig.appendChild(head);
  if (b.unsupported) fig.appendChild(el('div', 'unsupported', t('unsupported_img')));
  else {
    const im = document.createElement('img');
    im.src = reImgUrl(b.src); im.alt = b.caption || '';
    if (b.width && b.width < 900) im.style.maxWidth = 'min(100%, ' + Math.round(b.width) + 'px)';
    fig.appendChild(im);
  }
  fig.appendChild(reEditable(el('div', 'fig-note', b.note || ''), n => { b.note = n.innerText.trim(); }, t('re_ph_note')));
  return fig;
}
/* rows and columns: the cell last focused says where (RE.cell = {b, r, c}) */
function reTable(b){
  const box = el('div', 're-table');
  const head = el('div', 'tbl-head');
  head.appendChild(reEditable(el('span', 'fig-cap', b.caption || ''), n => { b.caption = n.innerText.replace(/\s+/g, ' ').trim(); }, t('re_ph_caption'), true));
  box.appendChild(head);
  const tools = el('div', 're-tbltools');
  const tb = (txt, fn) => { const x = el('button', null, txt); x.type = 'button'; x.onmousedown = ev => ev.preventDefault(); x.onclick = () => { rePush(); fn(); reRender('cell'); }; tools.appendChild(x); };
  const at = () => (RE.cell && RE.cell.b === b) ? RE.cell : {r: b.rows.length - 1, c: (b.rows[0] || []).length - 1};
  const width = () => Math.max(1, ...b.rows.map(r => r.length));
  const shiftMarks = (fn) => { if (b.marks) b.marks = b.marks.map(fn).filter(Boolean); };
  tb('+ ' + t('re_row'), () => { const p = at(); b.rows.splice(p.r + 1, 0, Array(width()).fill('')); shiftMarks(m => m[0] > p.r ? [m[0] + 1, m[1], m[2]] : m); RE.cell = {b, r: p.r + 1, c: p.c}; });
  tb('− ' + t('re_row'), () => { const p = at(); if (b.rows.length <= 1) return; b.rows.splice(p.r, 1); shiftMarks(m => m[0] === p.r ? null : (m[0] > p.r ? [m[0] - 1, m[1], m[2]] : m)); RE.cell = {b, r: Math.min(p.r, b.rows.length - 1), c: p.c}; });
  tb('+ ' + t('re_col'), () => { const p = at(); b.rows.forEach(r => r.splice(p.c + 1, 0, '')); shiftMarks(m => m[1] > p.c ? [m[0], m[1] + 1, m[2]] : m); RE.cell = {b, r: p.r, c: p.c + 1}; });
  tb('− ' + t('re_col'), () => { const p = at(); if (width() <= 1) return; b.rows.forEach(r => r.splice(p.c, 1)); shiftMarks(m => m[1] === p.c ? null : (m[1] > p.c ? [m[0], m[1] - 1, m[2]] : m)); RE.cell = {b, r: p.r, c: Math.min(p.c, width() - 1)}; });
  const hdr = el('label', 're-hdr');
  const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = b.header !== false;
  cb.onchange = () => { rePush(); b.header = cb.checked; reRender(); };
  hdr.appendChild(cb); hdr.appendChild(document.createTextNode(' ' + t('re_header_row')));
  tools.appendChild(hdr);
  box.appendChild(tools);
  const wrap = el('div', 'tbl-wrap'), table = el('table', 'data');
  const marks = {}; (b.marks || []).forEach(m => { marks[m[0] + ':' + m[1]] = m[2]; });
  const w = width();
  const numCol = numColumns(b.rows, b.header === false ? 0 : 1);
  b.rows.forEach((row, r) => {
    while (row.length < w) row.push('');
    const tr = el('tr');
    row.forEach((c, j) => {
      const cell = el(r === 0 && b.header !== false ? 'th' : 'td');
      cell.textContent = c;
      if (r === 0 && b.header !== false ? numCol[j] : isNumCell(c)) cell.classList.add('num');
      if (marks[r + ':' + j]) cell.classList.add('mk-' + marks[r + ':' + j]);
      reEditable(cell, n => { b.rows[r][j] = n.innerText.replace(/\n+$/, ''); }, '');
      cell.addEventListener('focus', () => { RE.cell = {b, r, c: j}; });
      if (RE.cell && RE.cell.b === b && RE.cell.r === r && RE.cell.c === j) cell.dataset.reFocus = 'cell';
      tr.appendChild(cell);
    });
    (r === 0 && b.header !== false ? (table.tHead || table.appendChild(el('thead'))) : (table.tBodies[0] || table.appendChild(el('tbody')))).appendChild(tr);
  });
  wrap.appendChild(table); box.appendChild(wrap);
  box.appendChild(reEditable(el('p', 'note', b.note || ''), n => { b.note = n.innerText.trim(); }, t('re_ph_note')));
  return box;
}
async function reSave(){
  if (!reChanged()) return;
  const bar = document.querySelector('#art .re-bar'); if (bar) bar.querySelector('.re-save').disabled = true;
  const payload = {blocks: RE.blocks, title: RE.title};
  const add = {};
  Object.keys(RE.newImages).forEach(k => { if (RE.newImages[k].b64) add[k] = RE.newImages[k].b64; });
  if (Object.keys(add).length) payload.images = add;
  try {
    const res = await DL.updateContent(state.reportId, payload);
    leaveReportEdit(true);
    if (afterWrite(res)){ renderReport(state.reportId); return; }
    const hit = state.reports.find(r => r.id === state.reportId);
    if (hit && res.meta) Object.assign(hit, res.meta);
    toast(t('re_saved'));
    renderReport(state.reportId);
  } catch (e) { handleErr(e); rePaint(); }
}

/* ---------------------------------------------------------------- adding slides (AID analysis)
   An AID analysis report in portfolio management ends with "添加幻灯片": pictures of slides,
   picked (or dropped) together, are added after the report's last block in file-name order, as
   pictures of their own, in every language edition of the analysis (the original and its
   translations), whichever one is open. The rest of each report is sent back unchanged and stays
   exactly as it was (report_edit keeps every block it already had). */
function takesSlides(meta){
  return !!meta && spaceOf(meta.sector) === 'portfolio' && sectionOfReport(meta) === 'internal'
    && !!DL.updateContent;
}
function slideAdder(){
  const box = el('div', 'slide-add');
  const b = el('button', 'btn ghost slide-add-btn'); b.type = 'button';
  b.appendChild(el('span', 'plus', '＋'));
  b.appendChild(el('span', null, t('add_slides')));
  box.appendChild(b);
  box.appendChild(el('div', 'slide-add-hint', t('add_slides_hint')));
  const inp = document.createElement('input'); inp.type = 'file'; inp.multiple = true; inp.hidden = true;
  inp.accept = 'image/png,image/jpeg,image/gif,image/webp';
  box.appendChild(inp);
  b.addEventListener('click', () => { if (!box.classList.contains('busy')) inp.click(); });
  inp.addEventListener('change', () => { const fs = Array.from(inp.files || []); inp.value = ''; if (fs.length) addSlides(fs, box); });
  // pictures dropped on it work the same
  box.addEventListener('dragover', ev => { ev.preventDefault(); box.classList.add('over'); });
  box.addEventListener('dragleave', () => box.classList.remove('over'));
  box.addEventListener('drop', ev => {
    ev.preventDefault(); box.classList.remove('over');
    const fs = Array.from(ev.dataTransfer.files || []).filter(f => /^image\//.test(f.type));
    if (fs.length && !box.classList.contains('busy')) addSlides(fs, box);
  });
  return box;
}
async function addSlides(files, box){
  if (RE.on) return;
  const id = state.reportId, meta = state.report && state.report.meta, content = state.report && state.report.content;
  if (!meta || !content) return;
  files = files.slice().sort((a, b) => a.name.localeCompare(b.name, undefined, {numeric: true}));
  for (const f of files){
    if (!/^image\/(png|jpeg|gif|webp)$/.test(f.type)){ toast(t('re_img_bad') + ': ' + f.name); return; }
    if (f.size > 10 * 1024 * 1024){ toast(t('re_img_big') + ': ' + f.name); return; }
  }
  box.classList.add('busy');
  const label = box.querySelector('.slide-add-btn span:last-child');
  label.textContent = t('adding_slides');
  try {
    // the pictures' sizes, and (GitHub Pages) their bytes, once
    const pics = [];
    for (const f of files){
      const url = URL.createObjectURL(f);
      const size = await new Promise(res => { const im = new Image(); im.onload = () => res([im.naturalWidth, im.naturalHeight]); im.onerror = () => res([0, 0]); im.src = url; });
      URL.revokeObjectURL(url);
      if (!size[0]) throw new Error(t('re_img_bad') + ': ' + f.name);
      const p = {f, size};
      if (!DL.addImage){
        const ext = {'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp'}[f.type] || 'png';
        p.name = 'edit_' + Array.from(crypto.getRandomValues(new Uint8Array(5)), x => x.toString(16).padStart(2, '0')).join('') + '.' + ext;
        const buf = new Uint8Array(await f.arrayBuffer());
        let bin = ''; for (let k = 0; k < buf.length; k += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(k, k + 0x8000));
        p.b64 = btoa(bin);
      }
      pics.push(p);
    }
    // the slides go into every language edition of the analysis: the one on screen, its original
    // and the original's translations (pictures need no translating)
    const root = meta.translated_from || id;
    const others = state.reports.filter(r => r.id !== id && (r.id === root || r.translated_from === root)).map(r => r.id);
    let pending = false;
    for (const rid of [id].concat(others)){
      const base = rid === id ? content : (await DL.report(rid)).content;
      const added = [], images = {};
      for (const p of pics){
        let name = p.name;
        if (DL.addImage) name = (await DL.addImage(rid, p.f)).name;
        else images[name] = p.b64;
        added.push({type: 'image', src: name, caption: '', note: '', width: p.size[0], height: p.size[1]});
      }
      const title = rid === id ? meta.title : (state.reports.find(r => r.id === rid) || {}).title;
      const payload = {blocks: (base.blocks || []).concat(added), title};
      if (Object.keys(images).length) payload.images = images;
      const res = await DL.updateContent(rid, payload);
      if (res && res.pending) pending = true;
      const hit = state.reports.find(r => r.id === rid);
      if (hit && res && res.meta) Object.assign(hit, res.meta);
    }
    if (state.reportId !== id) return;
    if (pending){ afterWrite({pending: true}); renderReport(id); return; }
    toast(t('slides_added', {n: pics.length}));
    await renderReport(id);
    // to the first new slide
    const figs = document.querySelectorAll('#art figure');
    const first = figs[figs.length - pics.length];
    if (first) first.scrollIntoView({block: 'start'});
  } catch (e) {
    handleErr(e);
    box.classList.remove('busy'); label.textContent = t('add_slides');
  }
}

/* ---------------------------------------------------------------- wire up */
function wire(){
  $('brandBtn').addEventListener('click', () => nav('#/'));
  // back: a fund's report goes to the fund's page, the fund's page to the dashboard
  $('backBtn').addEventListener('click', () => nav(
    state.space === 'macro' && state.sectorId ? hashSector(state.sectorId)
    : (state.space === 'portfolio' || state.space === 'research') && state.reportId && state.sectorId ? hashSector(state.sectorId, state.section)
    : hashDash()));
  $('langToggle').addEventListener('click', () => setLang(state.lang === 'cn' ? 'en' : 'cn'));
  $('logoutBtn').addEventListener('click', async () => { await DL.logout(); if (DL.mode === 'api') location.href = '/login.html?logout=1'; else location.reload(); });
  $('q').addEventListener('input', doSearch);
  const jump = () => { const f = doSearch(); if (f) f.click(); };
  $('q').addEventListener('keydown', e => { if (e.key === 'Enter') jump(); });
  $('qbtn').addEventListener('click', jump);
  $('exBtn').addEventListener('click', () => openLb());
  $('tocBtn').addEventListener('click', () => $('rail').classList.toggle('open'));
  $('topBtn2').addEventListener('click', () => window.scrollTo({top: 0}));
  $('copyBtn').addEventListener('click', () => {
    const url = location.href;
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(() => toast(t('link_copied')), () => toast(url));
    else toast(url);
  });
  $('dlBtn').addEventListener('click', () => { if (state.reportId && DL.sourceUrl) window.open(DL.sourceUrl(state.reportId, state.report && state.report.meta), '_blank'); });
  // a report read as its PDF prints as that PDF (the browser's own viewer opens it)
  $('printBtn').addEventListener('click', () => { if (PV.url) window.open(PV.url, '_blank'); else window.print(); });
  $('editBtn').addEventListener('click', () => { if (state.report) openUpload(state.sectorId, state.report.meta); });
  $('editContentBtn').addEventListener('click', () => { if (RE.on) reClose(); else enterReportEdit(); });
  window.addEventListener('beforeunload', ev => { if (reChanged() || (window.MacroMarket && MacroMarket.hasChanges && MacroMarket.hasChanges())){ ev.preventDefault(); ev.returnValue = ''; } });
  $('delBtn').addEventListener('click', async () => {
    if (!state.report || !confirm(t('confirm_delete'))) return;
    try {
      const res = await DL.deleteReport(state.reportId);
      if (afterWrite(res)) return;
      toast(t('deleted')); await loadAll(); nav(hashSector(state.sectorId, state.section)); route();
    } catch (e) { handleErr(e); }
  });
  // password prompt (static encrypted mode)
  $('loginForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const msg = $('loginMsg'); msg.className = 'form-msg'; msg.textContent = '…'; $('loginSubmit').disabled = true;
    try { await DL.login($('loginPw').value); $('loginOverlay').classList.remove('open'); unlockScroll(); await loadAll(); route(); }
    catch (e) { msg.className = 'form-msg err'; msg.textContent = t('wrong_password'); }
    finally { $('loginSubmit').disabled = false; }
  });
  // GitHub token prompt (static mode writes)
  let tokenResolve = null;
  DL.setTokenPrompt(() => new Promise(resolve => { tokenResolve = resolve; $('tokenInput').value = ''; $('tokenMsg').textContent = ''; $('tokenOverlay').classList.add('open'); $('tokenInput').focus(); }));
  const closeToken = (val) => { $('tokenOverlay').classList.remove('open'); unlockScroll(); if (tokenResolve){ tokenResolve(val || ''); tokenResolve = null; } };
  $('tokenForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const v = $('tokenInput').value.trim(); if (!v) return;
    const msg = $('tokenMsg'); msg.className = 'form-msg'; msg.textContent = '…';
    try { if (DL.checkToken) await DL.checkToken(v); DL.setToken(v); msg.textContent = ''; closeToken(v); }
    catch (e) { msg.className = 'form-msg err'; msg.textContent = e.message; }
  });
  if (DL.tokenUrl){ const a = $('tokenNewLink'); if (a){ a.href = DL.tokenUrl(); a.hidden = false; } }
  $('tokenClose').addEventListener('click', () => closeToken(''));
  $('tokenBtn').addEventListener('click', () => { $('tokenInput').value = DL.token ? DL.token() : ''; $('tokenMsg').textContent = ''; $('tokenOverlay').classList.add('open'); });
  document.addEventListener('keydown', e => {
    const lbOpen = $('lb').classList.contains('open');
    if (e.key === 'Escape'){ if (lbOpen) closeLb(); else { closeUpload(); closeSectorManager(); if ($('tokenOverlay').classList.contains('open')) closeToken(''); } }
    if (lbOpen && e.key === 'ArrowLeft') stepLb(-1);
    if (lbOpen && e.key === 'ArrowRight') stepLb(1);
    if (lbOpen && (e.key === '+' || e.key === '=')) zoomAt(1.25);
    if (lbOpen && e.key === '-') zoomAt(1 / 1.25);
    if (lbOpen && e.key === '0') fitImage();
  });
  wireLightbox(); wireUpload(); wireSectorManager(); wireHeader(); wireAi();
  window.addEventListener('hashchange', () => route());
}

function showLogin(){
  $('loginOverlay').classList.add('open'); document.body.style.overflow = 'hidden';
  setTimeout(() => $('loginPw').focus(), 50);
}
async function init(){
  try { const l = localStorage.getItem('aid_lang2'); if (l === 'en' || l === 'cn') state.lang = l; } catch (e) {}
  state.docLang = state.lang;
  try { const d = localStorage.getItem('aid_doclang'); if (d === 'en' || d === 'cn') state.docLang = d; } catch (e) {}
  applyI18n();
  wire();
  await DL.init();
  if (DL.needsLogin()){ showLogin(); return; }
  try { await loadAll(); }
  catch (e) { handleErr(e); if (e.needLogin) return; }
  route();
}
init();
})();
