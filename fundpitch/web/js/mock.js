/* ---------- Mock portfolio (admins only) ----------
   Admins pick funds from the cards and plan a commitment to each: a total amount to call, how many calls a year
   (spaced equally, so 4 a year means one call every three months), over how many years, and the month of the first
   call. The holdings live in the shared data (FundStore.mock()); nothing about the results is stored.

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
    const P = periods(f), owner = new Map();
    P.forEach(p => { for (let m = p.a; m <= p.e; m++) owner.set(m, p); });
    let called = 0, worth = 0, shown = 0, through = null;
    const series = [];
    for (let m = S; m <= T; m++) {
      const c = calls.filter(x => x === m).length * each;
      called += c; worth += c; shown += c;
      const p = owner.get(m);
      if (p) {
        worth *= Math.pow(1 + p.r / 100, 1 / (p.e - p.a + 1));
        if (m === p.e) { shown = worth; through = m; }
      }
      series.push({ m, called, value: shown });
    }
    const next = calls.find(x => x > T);
    return {
      start: S, each, calls, called, uncalled: h.amount - called, value: shown, gain: shown - called,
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
        <th class="mk-set">${t("mkAmount")}</th><th>${t("mkPerYear")}</th><th>${t("mkYears")}</th><th>${t("mkStart")}</th><th></th></tr>
      ${rows.map(({ h, f, r }) => {
        const lastCall = r.calls.at(-1), status = !r.hasData ? t("mkNoData") : r.through == null ? t("mkWaiting") : mkMonth(r.through);
        return `<tr data-mk="${f.id}">
          <td class="mk-name"><b>${f.name}</b><small>${t("mkPlan")(r.calls.length, mkMoney(r.each), 12 / h.perYear, mkMonth(r.start), mkMonth(lastCall))}${
            r.next != null ? " · " + t("mkNext")(mkMonth(r.next)) : r.calls.length && lastCall <= last ? " · " + t("mkDone") : ""}</small></td>
          <td>${mkMoney(r.called)}</td><td>${mkMoney(r.value)}</td>
          <td class="${mkCls(r.gain)}">${mkSigned(r.gain)}</td><td class="${mkCls(r.ret || 0)}">${mkPct(r.ret)}</td>
          <td class="mk-thru${r.through == null ? " wait" : ""}">${status}</td>
          <td class="mk-set"><input type="number" name="amount" min="0.1" step="0.1" value="${h.amount}" aria-label="${t("mkAmount")}"></td>
          <td><select name="perYear" aria-label="${t("mkPerYear")}">${opt(FundStore.MOCK_PER_YEAR, h.perYear, v => t("mkFreq")[v])}</select></td>
          <td><select name="years" aria-label="${t("mkYears")}">${opt([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], h.years, v => t("mkYearsN")(v))}</select></td>
          <td><input type="month" name="start" min="${minStart}" max="${maxStart}" value="${MockCalc.str(r.start)}" aria-label="${t("mkStart")}"></td>
          <td><button class="mk-del" type="button" data-mkdel="${f.id}" title="${t("mkRemove")}" aria-label="${t("mkRemove")}">✕</button></td>
        </tr>`;
      }).join("")}
    </table></div>
    <p class="mk-note">${t("mkNote")}</p>`;
}

/* editing a holding: every change is saved and the section redrawn */
mockSec.addEventListener("change", e => {
  const row = e.target.closest("[data-mk]");
  if (!row || !Auth.isAdmin()) return;
  const id = row.dataset.mk, el = e.target;
  if (needToken()) { renderMock(); return; }
  if (el.name === "amount") { const v = Number(el.value); if (!(v > 0)) { renderMock(); return; } FundStore.updateMock(id, { amount: v }); }
  if (el.name === "perYear") FundStore.updateMock(id, { perYear: Number(el.value) });
  if (el.name === "years") FundStore.updateMock(id, { years: Number(el.value) });
  if (el.name === "start") {
    if (!/^\d{4}-\d{2}$/.test(el.value) || el.value < el.min || el.value > el.max) { renderMock(); return; }   // any month from 1990 to 2099
    FundStore.updateMock(id, { start: el.value });
  }
  renderMock();
});
mockSec.addEventListener("click", e => {
  const del = e.target.closest("[data-mkdel]");
  if (del) toggleMock(del.dataset.mkdel);
});
