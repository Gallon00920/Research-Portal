/* ---------- Mock portfolio (admins only) ----------
   Admins pick funds from the cards and plan a commitment to each: a total amount to call, how many calls a year
   (spaced equally, so 4 a year means one call every three months), over how many years, and the month of the first
   call. Calls are equal unless the admin types a percentage for each one (the "Call split" editor under a row).
   The holdings live in the shared data (FundStore.mock()); nothing about the results is stored.

   The first call can be any month, past or future: a past one uses the fund's historical returns. Results are worked out every time the page draws, from each fund's own
   returns (its monthly or quarterly table and its yearly figures), so updating a fund's information is all it takes:
   the portfolio follows. A holding's value changes only when a return covering that period is available.
   Depends on: FundStore, Auth, t / lang / zh / monthNames / esc / applyLang / renderCards / refreshOpenFund (app.js),
   needToken (repo.js). */

const MockCalc = (() => {
  const idx = s => { const [y, m] = String(s).split("-").map(Number); return y * 12 + m - 1; };   // "2027-03" -> month number
  const str = i => `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, "0")}`;
  const nowIdx = (d = new Date()) => d.getFullYear() * 12 + d.getMonth();

  /** The fund's returns as periods { a, e, r }: first and last month (inclusive) and the return in %, without overlaps.
      Monthly and quarterly figures come first. A yearly or year-to-date figure fills the months they leave open at the
      end of its period: what is left of the year's return after the months already covered. */
  function periods(f) {
    const out = [], owner = new Map();                          // month -> the period that covers it
    const add = p => { out.push(p); for (let m = p.a; m <= p.e; m++) owner.set(m, p); };
    for (const row of f.monthly || []) {
      const y = +row.y, q = row.m.length === 4;
      row.m.forEach((v, i) => {
        if (v == null) return;
        const a = y * 12 + (q ? i * 3 : i);
        add({ a, e: a + (q ? 2 : 0), r: v });
      });
    }
    for (const p of [...(f.hist || []), ...(f.perf || [])]) {
      const y = +p[0], v = p[1];
      if (!(y > 1900) || typeof v !== "number") continue;
      const a = y * 12 + (p[2] === "p" ? (p[3] || 1) - 1 : 0), e = y * 12 + (p[2] === "ytd" ? (p[3] || 12) - 1 : 11);
      if (e < a) continue;
      let k = a, grown = 1;                                     // months a..k-1 are already covered by finer figures
      while (k <= e && owner.has(k)) {
        const q = owner.get(k);
        if (q.a < a || q.e > e) { k = -1; break; }              // a finer period straddles the edge: leave this figure out
        grown *= 1 + q.r / 100; k = q.e + 1;
      }
      if (k < 0 || k > e) continue;                             // nothing left open
      let open = true;
      for (let m = k; m <= e; m++) if (owner.has(m)) open = false;
      if (!open) continue;                                      // the open months are not one block at the end
      add({ a: k, e, r: ((1 + v / 100) / grown - 1) * 100 });
    }
    return out.sort((x, y) => x.a - y.a);
  }

  /** One holding up to `today` (a Date). Calls are made at the start of their month. Inside a quarterly or yearly
      period the return is spread evenly over its months, so capital called part-way through earns its share;
      the value shown changes only at the end of a period whose return is known. */
  function run(f, h, today = new Date()) {
    const S = h.start ? idx(h.start) : nowIdx(today) + 1, T = nowIdx(today);
    const step = 12 / h.perYear, n = h.perYear * h.years, each = h.amount / n;
    const calls = Array.from({ length: n }, (_, k) => S + k * step);
    // the size of each call: equal, or the admin's own percentages (scaled so they always add up to the total)
    const custom = Array.isArray(h.pct) && h.pct.length === n, tot = custom ? h.pct.reduce((a, v) => a + v, 0) : 0;
    const sizes = custom && tot > 0 ? h.pct.map(v => h.amount * v / tot) : calls.map(() => each);
    const P = periods(f), owner = new Map();
    P.forEach(p => { for (let m = p.a; m <= p.e; m++) owner.set(m, p); });
    let called = 0, worth = 0, shown = 0, through = null;
    const series = [];
    for (let m = S; m <= T; m++) {
      const c = calls.reduce((a, x, k) => x === m ? a + sizes[k] : a, 0);
      called += c; worth += c; shown += c;
      const p = owner.get(m);
      if (p) {
        worth *= Math.pow(1 + p.r / 100, 1 / (p.e - p.a + 1));
        if (m === p.e) { shown = worth; through = m; }
      }
      series.push({ m, called, value: shown });
    }
    const next = calls.find((x, k) => x > T && sizes[k] > 0);
    return {
      start: S, each, calls, sizes, custom: custom && tot > 0, called, uncalled: h.amount - called, value: shown, gain: shown - called,
      ret: called > 0 ? (shown / called - 1) * 100 : null, through, next: next == null ? null : next,
      hasData: P.length > 0, series
    };
  }
  return { periods, run, idx, str, nowIdx };
})();

/* ---------- the Mock Portfolio section ---------- */
const mockSec = document.getElementById("mock"), mockNav = document.querySelector('.links a[data-sec="mock"]');
const mkMoney = v => { const a = Math.abs(v), s = v < -0.0005 ? "−" : ""; return a >= 1000 ? `${s}$${(a / 1000).toFixed(2)}bn` : `${s}$${a.toFixed(2)}M`; };
const mkSigned = v => (v > 0.0005 ? "+" : "") + mkMoney(v);
const mkPct = v => v == null ? "—" : (v > 0.005 ? "+" : v < -0.005 ? "−" : "") + Math.abs(v).toFixed(2) + "%";
const mkMonth = i => zh() ? `${Math.floor(i / 12)}年${i % 12 + 1}月` : `${MON[i % 12]} ${Math.floor(i / 12)}`;
const mkCls = v => v > 0.0005 ? "pos" : v < -0.0005 ? "neg" : "";

/** Card button and View Fund button: put a fund in the mock portfolio, or take it out. */
function toggleMock(id) {
  if (!Auth.isAdmin() || needToken()) return;
  if (FundStore.inMock(id)) FundStore.removeMock(id);
  else FundStore.addMock(id, MockCalc.str(MockCalc.nowIdx()));            // first call this month; the admin can move it back or forward
  renderCards(true);
  refreshOpenFund(id);
  renderMock();
}

/** Line chart of the portfolio's value against the capital called, month by month. */
function mockChart(rows) {
  if (rows.length < 2) return "";
  const W = 760, H = 200, L = 64, B = 26, top = 12;
  const max = Math.max(...rows.map(r => Math.max(r.value, r.called)), 0.01) * 1.08;
  const x = i => L + (W - L - 10) * i / (rows.length - 1), y = v => top + (H - top - B) * (1 - v / max);
  const path = key => rows.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(r[key]).toFixed(1)}`).join("");
  const ticks = [0, 0.5, 1].map(f => max / 1.08 * f);
  const every = Math.max(1, Math.ceil(rows.length / 8));
  return `<figure class="mk-chart"><figcaption><b>${t("mkChart")}</b><span><i class="v"></i>${t("mkValue")}</span><span><i class="c"></i>${t("mkCalled")}</span></figcaption>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t("mkChart")}">
      ${ticks.map(v => `<line x1="${L}" x2="${W - 10}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${mkMoney(v)}</text>`).join("")}
      ${rows.map((r, i) => (i % every || (i !== rows.length - 1 && rows.length - 1 - i < every)) && i !== rows.length - 1 ? "" : `<text x="${x(i)}" y="${H - 6}" text-anchor="${i === rows.length - 1 ? "end" : i === 0 ? "start" : "middle"}">${mkMonth(r.m)}</text>`).join("")}
      <path d="${path("called")}" class="called"/><path d="${path("value")}" class="value"/>
    </svg></figure>`;
}

/* the call-split editor: which rows have it open, and percentages typed but not yet adding up to 100 (kept until they do) */
const mkOpen = new Set(), mkDraft = {};
const mkRound = v => Math.round(v * 100) / 100;
const mkEqual = n => { const a = Array(n).fill(mkRound(100 / n)); a[n - 1] = mkRound(100 - a[0] * (n - 1)); return a; };
function mockSplit(h, r, cols) {
  const n = r.calls.length, pct = mkDraft[h.id] || h.pct || mkEqual(n);
  const sum = pct.reduce((a, v) => a + v, 0), ok = Math.abs(sum - 100) <= 0.05;
  return `<tr class="mk-split" data-mk="${h.id}"><td colspan="${cols}"><div class="mk-split-in">
    <div class="mk-split-head"><b>${t("mkSplitTitle")}</b><span>${t("mkSplitHelp")}</span></div>
    <div class="mk-split-grid">${r.calls.map((m, k) => `<label><span>${k + 1} · ${mkMonth(m)}</span>
      <span class="mk-pct"><input type="number" name="pct" data-k="${k}" min="0" max="100" step="0.01" value="${mkRound(pct[k])}" aria-label="${mkMonth(m)}"><i>%</i></span>
      <small>${mkMoney(h.amount * pct[k] / (ok ? sum : 100))}</small></label>`).join("")}</div>
    <div class="mk-split-foot"><span class="mk-total${ok ? "" : " bad"}">${t("mkSplitTotal")(mkRound(sum).toFixed(2))}${ok ? "" : " · " + t("mkSplitBad")}</span>
      ${ok ? "" : `<button type="button" class="btn sm solid" data-mkscale="${h.id}">${t("mkSplitScale")}</button>`}
      <button type="button" class="btn sm ghost" data-mkeq="${h.id}"${!mkDraft[h.id] && !h.pct ? " disabled" : ""}>${t("mkSplitEqual")}</button></div>
  </div></td></tr>`;
}

function renderMock() {
  const admin = Auth.isAdmin();
  mockSec.hidden = !admin; if (mockNav) mockNav.hidden = !admin;
  if (!admin) { mockSec.querySelector(".mk-body").innerHTML = ""; return; }
  const today = new Date(), minStart = "1990-01", maxStart = "2099-12";
  const rows = FundStore.mock().map(h => { const hit = FundStore.find(h.id); return { h, f: hit.fund, r: MockCalc.run(hit.fund, h, today) }; });
  const body = mockSec.querySelector(".mk-body");
  if (!rows.length) { body.innerHTML = `<p class="mk-empty">${t("mkEmpty")}</p>`; return; }

  const sum = k => rows.reduce((a, x) => a + x.r[k], 0);
  const commit = rows.reduce((a, x) => a + x.h.amount, 0), called = sum("called"), value = sum("value"), gain = value - called;
  // the whole portfolio month by month: each holding's line, carried at its last figure after its own months end
  const first = Math.min(...rows.map(x => x.r.start)), last = MockCalc.nowIdx(today), total = [];
  for (let m = first; m <= last; m++) {
    let c = 0, v = 0;
    rows.forEach(({ r }) => { const s = r.series.filter(p => p.m <= m).at(-1); if (s) { c += s.called; v += s.value; } });
    total.push({ m, called: c, value: v });
  }
  const opt = (list, cur, label) => list.map(v => `<option value="${v}"${v === cur ? " selected" : ""}>${label(v)}</option>`).join("");
  // what is on screen now, so the redraw can stay where the admin was and show what moved
  const was = mockSnap(body), wasLang = mockSnap.lang; mockSnap.lang = lang;
  body.innerHTML = `
    <div class="mk-kpis">
      <div><span>${t("mkCommit")}</span><b>${mkMoney(commit)}</b></div>
      <div><span>${t("mkCalled")}</span><b>${mkMoney(called)}</b><small>${t("mkUncalled")(mkMoney(commit - called))}</small></div>
      <div><span>${t("mkValue")}</span><b>${mkMoney(value)}</b></div>
      <div><span>${t("mkGain")}</span><b class="${mkCls(gain)}">${mkPct(called > 0 ? (value / called - 1) * 100 : null)}</b><small>${mkSigned(gain)}</small></div>
    </div>
    ${mockChart(total)}
    <div class="mk-scroll" tabindex="0" aria-label="${t("mkTitle")}"><table class="mk-tbl">
      <tr><th>${t("mkFund")}</th><th>${t("mkCalled")}</th><th>${t("mkValue")}</th><th>${t("mkGain")}</th><th>${t("mkRet")}</th><th>${t("mkThrough")}</th>
        <th class="mk-set">${t("mkAmount")}</th><th>${t("mkPerYear")}</th><th>${t("mkYears")}</th><th>${t("mkStart")}</th><th>${t("mkSplit")}</th><th></th></tr>
      ${rows.map(({ h, f, r }) => {
        const lastCall = r.calls.at(-1), status = !r.hasData ? t("mkNoData") : r.through == null ? t("mkWaiting") : mkMonth(r.through);
        return `<tr data-mk="${f.id}">
          <td class="mk-name"><b>${f.name}</b><small>${r.custom ? t("mkPlanC")(r.calls.length, 12 / h.perYear, mkMonth(r.start), mkMonth(lastCall)) : t("mkPlan")(r.calls.length, mkMoney(r.each), 12 / h.perYear, mkMonth(r.start), mkMonth(lastCall))}${
            r.next != null ? " · " + t("mkNext")(mkMonth(r.next)) : r.calls.length && lastCall <= last ? " · " + t("mkDone") : ""}</small></td>
          <td>${mkMoney(r.called)}</td><td>${mkMoney(r.value)}</td>
          <td class="${mkCls(r.gain)}">${mkSigned(r.gain)}</td><td class="${mkCls(r.ret || 0)}">${mkPct(r.ret)}</td>
          <td class="mk-thru${r.through == null ? " wait" : ""}">${status}</td>
          <td class="mk-set"><input type="number" name="amount" min="0.1" step="0.1" value="${h.amount}" aria-label="${t("mkAmount")}"></td>
          <td><select name="perYear" aria-label="${t("mkPerYear")}">${opt(FundStore.MOCK_PER_YEAR, h.perYear, v => t("mkFreq")[v])}</select></td>
          <td><select name="years" aria-label="${t("mkYears")}">${opt([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], h.years, v => t("mkYearsN")(v))}</select></td>
          <td><input type="month" name="start" min="${minStart}" max="${maxStart}" value="${MockCalc.str(r.start)}" aria-label="${t("mkStart")}"></td>
          <td><button class="mk-splitbtn${mkOpen.has(f.id) ? " on" : ""}${r.custom || mkDraft[f.id] ? " custom" : ""}" type="button" data-mksplit="${f.id}" aria-expanded="${mkOpen.has(f.id)}">${t(r.custom || mkDraft[f.id] ? "mkSplitCustom" : "mkSplitEven")}<i></i></button></td>
          <td><button class="mk-del" type="button" data-mkdel="${f.id}" title="${t("mkRemove")}" aria-label="${t("mkRemove")}">✕</button></td>
        </tr>${mkOpen.has(f.id) ? mockSplit(h, r, 12) : ""}`;
      }).join("")}
    </table></div>
    <p class="mk-note">${t("mkNote")}</p>`;
  const sc = body.querySelector(".mk-scroll");                 // the editor stays as wide as the visible part of the table
  if (sc) sc.style.setProperty("--mkw", sc.clientWidth + "px");
  if (!was) return;
  if (sc) sc.scrollLeft = was.left;                            // the table stays scrolled where it was
  if (wasLang !== lang) return;                                // a change of language rewrites everything: nothing to point out
  const now = mockSnap(body);
  now.cells.forEach((el, key) => { if (was.text.has(key) && was.text.get(key) !== el.textContent) el.classList.add("mk-upd"); });
  body.querySelectorAll(".mk-split").forEach(r => { if (!was.open.has(r.dataset.mk)) r.classList.add("mk-in"); });
  const fig = body.querySelector(".mk-chart");
  if (fig && was.chart && was.chart !== now.chart) fig.classList.add("mk-upd");
}
/** The figures on screen, by place (KPI, or fund row and column), with the table's sideways scroll, the open editors
    and the chart's lines. Taken before and after a redraw. */
function mockSnap(body) {
  const sc = body.querySelector(".mk-scroll");
  if (!sc) return null;
  const cells = new Map();
  body.querySelectorAll(".mk-kpis > div").forEach((d, i) => d.querySelectorAll("b,small").forEach(el => cells.set(`k${i}${el.tagName}`, el)));
  body.querySelectorAll("tr[data-mk]:not(.mk-split)").forEach(tr => [...tr.cells].forEach((td, i) => {
    if (i === 0) { const sm = td.querySelector("small"); if (sm) cells.set(`${tr.dataset.mk}|plan`, sm); }
    else if (!td.querySelector("input,select,button")) cells.set(`${tr.dataset.mk}|${i}`, td);
  }));
  body.querySelectorAll(".mk-split").forEach(tr => tr.querySelectorAll("label small,.mk-total").forEach((el, i) => cells.set(`${tr.dataset.mk}|s${i}`, el)));
  return {
    left: sc.scrollLeft, cells, text: new Map([...cells].map(([k, el]) => [k, el.textContent])),
    open: new Set([...body.querySelectorAll(".mk-split")].map(r => r.dataset.mk)),
    chart: [...body.querySelectorAll(".mk-chart path")].map(x => x.getAttribute("d")).join("|")
  };
}
/** Redraws after an edit and puts the cursor back where it was (the redraw replaces every input). */
function mockRedraw() {
  setTimeout(() => {
    const a = document.activeElement, row = a && a.closest && a.closest("[data-mk]");
    const key = row && a.name ? [row.dataset.mk, row.classList.contains("mk-split"), a.name, a.dataset.k] : null;
    renderMock();
    if (!key) return;
    const again = [...mockSec.querySelectorAll(`[data-mk="${key[0]}"]`)].find(x => x.classList.contains("mk-split") === key[1]);
    const el = again && again.querySelector(`[name="${key[2]}"]${key[3] != null ? `[data-k="${key[3]}"]` : ""}`);
    if (el) { el.focus({ preventScroll: true }); if (el.select && el.type === "number") el.select(); }
  });
}

/* editing a holding: every change is saved and the section redrawn */
mockSec.addEventListener("change", e => {
  const row = e.target.closest("[data-mk]");
  if (!row || !Auth.isAdmin()) return;
  const id = row.dataset.mk, el = e.target;
  if (needToken()) { renderMock(); return; }
  if (el.name === "pct") {                                     // one percentage of the call split
    const pct = [...row.querySelectorAll('[name="pct"]')].map(i => { const v = Number(i.value); return v >= 0 && v <= 100 ? mkRound(v) : 0; });
    if (Math.abs(pct.reduce((a, v) => a + v, 0) - 100) <= 0.05) { delete mkDraft[id]; FundStore.updateMock(id, { pct }); }
    else mkDraft[id] = pct;                                    // not 100 yet: kept on screen, the plan itself is unchanged
    mockRedraw(); return;
  }
  if (el.name === "perYear" || el.name === "years") delete mkDraft[id];   // a different number of calls: the split starts again as equal
  if (el.name === "amount") { const v = Number(el.value); if (!(v > 0)) { renderMock(); return; } FundStore.updateMock(id, { amount: v }); }
  if (el.name === "perYear") FundStore.updateMock(id, { perYear: Number(el.value) });
  if (el.name === "years") FundStore.updateMock(id, { years: Number(el.value) });
  if (el.name === "start") {
    if (!/^\d{4}-\d{2}$/.test(el.value) || el.value < el.min || el.value > el.max) { renderMock(); return; }   // any month from 1990 to 2099
    FundStore.updateMock(id, { start: el.value });
  }
  mockRedraw();
});
mockSec.addEventListener("click", e => {
  const del = e.target.closest("[data-mkdel]");
  if (del) { mkOpen.delete(del.dataset.mkdel); delete mkDraft[del.dataset.mkdel]; toggleMock(del.dataset.mkdel); return; }
  const sp = e.target.closest("[data-mksplit]");
  if (sp) { const id = sp.dataset.mksplit; mkOpen.has(id) ? mkOpen.delete(id) : mkOpen.add(id); renderMock(); return; }
  if (!Auth.isAdmin()) return;
  const eq = e.target.closest("[data-mkeq]"), scale = e.target.closest("[data-mkscale]");
  if ((eq || scale) && needToken()) return;
  if (eq) { delete mkDraft[eq.dataset.mkeq]; FundStore.updateMock(eq.dataset.mkeq, { pct: null }); renderMock(); }
  if (scale) {                                                 // stretch or shrink what was typed so it adds up to 100
    const id = scale.dataset.mkscale, d = mkDraft[id] || [], sum = d.reduce((a, v) => a + v, 0);
    if (!(sum > 0)) return;
    const pct = d.map(v => mkRound(v * 100 / sum)), last = pct.reduce((b, v, i) => v > 0 ? i : b, 0);
    pct[last] = mkRound(pct[last] + 100 - pct.reduce((a, v) => a + v, 0));
    delete mkDraft[id]; FundStore.updateMock(id, { pct }); renderMock();
  }
});
