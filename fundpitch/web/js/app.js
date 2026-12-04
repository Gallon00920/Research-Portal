/* ---------- helpers ---------- */
const MON=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
let lang="en", tab="liquid";
try{ const s=localStorage.getItem("jc-lang"); if(UI[s]) lang=s }catch(e){}
const t=k=>UI[lang][k];
const L=o=>o?(o[lang]||o.en):"";
const zh=()=>lang!=="en";
// Free-text fields of added funds hold either one text (shown in every language) or, once translated, { en, sc, tc }.
const LX=v=>v&&typeof v==="object"&&!Array.isArray(v)?(v[lang]||v.en||""):v||"";
/* Inception is held two ways: `inception` ("YYYY-MM", from the Inception month field) and optional free text.
   The month is the authority when it is set. Without it, a year at the start of the text is used, so
   "2025 (first year)" still puts 2025 on the card. */
const LEAD_DATE=/^\s*((?:19|20)\d{2})(?:\s*[\/\-.年]\s*\d{1,2}\s*月?)?\s*/;
const incYear=f=>{
  if(f.inception) return f.inception.slice(0,4);
  const texts=f.inceptionText&&typeof f.inceptionText==="object"?[LX(f.inceptionText),...Object.values(f.inceptionText)]:[f.inceptionText];
  for(const x of texts){const m=String(x||"").match(LEAD_DATE); if(m) return m[1]}
  return "";
};
/** Inception as shown in View Fund: the month first, then the free text without its own leading date. */
function incShown(f){
  const text=LX(f.inceptionText);
  if(!f.inception) return text?R(f,text):"—";
  const rest=text.replace(LEAD_DATE,"");
  return ym(f.inception)+(rest?(/^[(（;；,，]/.test(rest)?" ":"<br>")+R(f,rest):"");
}
const notesOf=f=>Array.isArray(f.perfNotes)?f.perfNotes:(f.perfNotes&&(f.perfNotes[lang]||f.perfNotes.en))||[];
const fmt=v=>(v>0?"+":v<0?"−":"")+Math.abs(v).toFixed(2)+"%";
const ym=s=>{const [y,m]=s.split("-");return zh()?`${y}年${+m}月`:`${MON[m-1]} ${y}`};
const money=bn=>zh()?`${+(bn*10).toFixed(1)}亿美元`.replace("亿",lang==="tc"?"億":"亿"):`US$${bn.toFixed(bn<10?2:1)}bn`;
const perLabel=([y,,k,m])=>k==="ytd"?(zh()?`${y} YTD (至${m}月)`:`${y} YTD (to ${MON[m-1]})`):k==="p"?(zh()?`${y} (${m}月起)`:`${y} (from ${MON[m-1]})`):y;
const ann=p=>{const f=p.filter(x=>!x[2]);if(!f.length)return null;return(Math.pow(f.reduce((a,x)=>a*(1+x[1]/100),1),1/f.length)-1)*100};
/* Yearly returns shown on the card: the latest 15 periods. A fund with `cardFrom` (a year) keeps everything before that
   year off the card, because those rows are a predecessor or composite record and not the fund's own. */
const CARD_BARS=15;
const cardPerf=f=>{const all=[...(f.hist||[]),...f.perf];return(f.cardFrom?all.filter(p=>p[0]>=f.cardFrom):all).slice(-CARD_BARS)};
const liqTxt=f=>f.liq?L(f.liq):t("daily");
const veh=f=>f.vehicle==="private"?t("private"):f.vehicle;
// text typed by an admin or read from a deck is inserted into the page as HTML, so neutralise any markup first
const esc=s=>String(s==null?"":s).trim().replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
/* Investors (anyone who is not an admin) never see the real fund or manager name:
   the strategy label is shown as the fund's title instead. Admins see everything. */
const anon=()=>!Auth.isAdmin();
const title=f=>anon()?L(f.tag):f.name;
/* Deck-imported text can mention the fund or manager by name. For investors, mask the words the admin typed as the
   fund name and manager. This is best-effort: other names in the deck text (sister funds, vintages) are not caught. */
const R=(f,s)=>anon()&&f.redact&&f.redact.length&&s?s.replace(new RegExp(f.redact.join("|"),"gi"),"●●●"):s;
/* A new fund has no returns of its own yet. When `vintages` lists the manager's earlier funds in the series
   ({n: "Kreos IV", y: "2012", irr: 11.1, x: 1.32, dpi: 1.23, live: true}), the card and View Fund chart their net IRRs
   by vintage year. `live` marks a fund still investing: its bar is pale because the figure is not final. */
const vintOf=f=>Array.isArray(f.vintages)&&f.vintages.length>1?f.vintages:null;          // a chart needs at least two funds
const pct1=v=>(v<0?"−":"")+Math.abs(v).toFixed(1)+"%";
const xs=n=>`${+n}x`;                                                                    // a multiple as the deck gives it: 1.3x, 1.32x
const vintRet=v=>pct1(v.irr)+(v.x!=null?` / ${xs(v.x)}`:"");
function vintBars(f,V,big){
  const neg=V.some(v=>v.irr<0), max=Math.max(...V.map(v=>Math.abs(v.irr)))||1, room=neg?40:76;   // room left for the figure above each bar
  return `<div class="bars vint${neg?"":" up"}${big?" big":""}">${V.map(v=>{const h=`${Math.abs(v.irr)/max*room}%`;
    return `<div class="bar${v.live?" live":""}" data-v="${esc(R(f,v.n))} (${v.y}): ${vintRet(v)}"><i class="${v.irr>=0?"p":"n"}" style="height:${big?h:0}" data-h="${h}"><b>${pct1(v.irr)}</b></i><em>'${String(v.y).slice(2)}</em></div>`}).join("")}</div>`;
}
const vintCard=(f,V)=>`<div class="mini-label"><span>${t("vintTitle")}</span><span>${V[0].y}–${V.at(-1).y}</span></div>
      ${vintBars(f,V)}
      <div class="mini-label"><span>${t("vintTable")}</span>${V.some(v=>v.live)?`<span class="vint-key">${t("vintKey")}</span>`:""}</div>
      <table class="recent"><tr><th>${t("vintFund")}</th><th>${t("vintRetHead")}</th></tr>${[...V].reverse().slice(0,5).map(v=>`<tr><td>${esc(R(f,v.n))} (${v.y})</td><td class="${v.irr>=0?"pos":"neg"}">${vintRet(v)}</td></tr>`).join("")}</table>`;
const trackHTML=f=>`<div class="trk"><div class="mini-label"><span>${t("trackRecord")}</span></div><ul>${notesOf(f).slice(0,6).map(x=>`<li>${R(f,x)}</li>`).join("")||"<li>—</li>"}</ul></div>`;

function ddText(f){                                     // max drawdown as a plain sentence, same style as other drawer text
  const d=f.dd, z=zh(), c=z?"：":": ", sep=z?"；":". ", end=z?"。":".";
  const wm=d.wm?`${d.since2020?t("wm20"):t("wm")}${c}${ym(d.wm[1])}${z?" ":", "}${fmt(d.wm[0])}`:"";   // funds added by form may have no worst month
  const wy=d.wy===false?"":d.wy?`${t("wy")}${c}${d.wy[1]}${z?"年 ":", "}${fmt(d.wy[0])}`:t("noNeg");      // wy:false = leave the worst-year sentence out
  return [wm,wy].filter(Boolean).join(sep)+end+(d.extra?(z?"":" ")+L(d.extra):"");
}

const track=document.getElementById("track"), prog=document.getElementById("prog");

/* My Focus List: each visitor keeps their own list of funds they like (the bookmark on a card, or the button in
   View Fund). It is kept in that visitor's browser only, never sent anywhere, and shows as the first tab while it
   holds at least one fund. Its cards come from every strategy. */
const FOCUS="focus";
const MyFocus=(()=>{
  const KEY="fundPitch.myFocus";
  let ids=[];
  try{const saved=JSON.parse(localStorage.getItem(KEY));if(Array.isArray(saved))ids=saved.map(String)}catch(e){}
  const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(ids))}catch(e){}};       // private browsing may refuse: the list then lasts for this visit
  return {
    list:()=>ids.filter(id=>FundStore.find(id)),               // funds that are on the site right now, in the order they were saved
    has:id=>ids.includes(id),
    toggle(id){ids=ids.includes(id)?ids.filter(x=>x!==id):[...ids,id];save()}
  };
})();
const tabFunds=()=>tab===FOCUS?MyFocus.list().map(id=>FundStore.find(id).fund):(FUNDS[tab]||[]);   // the funds on screen
/* Top picks: funds the team rates most highly. An admin marks them with the star tool; every visitor then sees a gold
   star in the card's top-left corner, explained in a line under the cards. Shared like any other admin change. */
const PICK_STAR='<svg class="pick" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9 6.8 19.6l1-5.8L3.5 9.7l5.9-.8z"/></svg>';
/** On the Focus List, each card carries a tag naming the strategy the fund belongs to: "Liquid · Daily", "Royalty". */
function stratTag(f){
  if(tab!==FOCUS) return "";
  const hit=FundStore.find(f.id), s=hit&&FundStore.strategies().find(x=>x.id===hit.strat);
  return s?(s.group==="liquid"?t("grpLiquid")+" · ":"")+stratName(s):"";
}
const refreshOpenFund=id=>{if(openFund&&openFund.id===id){const hit=FundStore.find(id); if(hit) openD(openFund=hit.fund)}};   // redraw View Fund's buttons
/** Any visitor: put a fund on, or take it off, their own Focus List. */
function toggleSave(id){
  MyFocus.toggle(id);
  renderTabs(); renderCards(true);
  refreshOpenFund(id);
}
/** Admin: mark a fund as a top pick, or clear the mark. */
function togglePick(id){
  if(!Auth.isAdmin()||needToken()) return;
  FundStore.toggleFeatured(id);
  renderCards(true);
  refreshOpenFund(id);
}
/* Funds added from a deck a moment ago: fund id -> when. Their cards show a gold outline that fades over a few
   seconds. The card is redrawn several times while the change is saved, so the outline picks up where it was. */
const justAdded=new Map(), ADDED_GLOW=3000;
function markJustAdded(id){ justAdded.set(id,Date.now()); setTimeout(()=>justAdded.delete(id),ADDED_GLOW); }
function cardHTML(f,i){
  const P=cardPerf(f), has=P.length>0;                               // deck-imported funds may have no yearly returns
  const max=has?Math.max(...P.map(x=>Math.abs(x[1])))||1:1;
  const bars=P.map(p=>`<div class="bar ${p[2]==="ytd"?"ytd":""}" data-v="${perLabel(p)}: ${fmt(p[1])}"><i class="${p[1]>=0?"p":"n"}" style="height:0" data-h="${Math.abs(p[1])/max*50}%"></i><em>${p[2]==="ytd"?"YTD":"'"+p[0].slice(2)}</em></div>`).join("");
  const a=has?ann(P):null, last=P.at(-1);
  const age=justAdded.has(f.id)?Date.now()-justAdded.get(f.id):-1;   // a card added moments ago keeps its fading outline across redraws
  return `<article class="card${FundStore.isFeatured(f.id)?" is-pick":""}${age>=0?" just-added":""}"${age>=0?` style="animation-delay:-${age}ms"`:""}>
    <div class="card-top${Auth.isAdmin()?" has-tools":""}">${FundStore.isFeatured(f.id)?`<span class="pick-wrap">${PICK_STAR}<em>${t("pickLabel")}</em></span>`:""}${Auth.isAdmin()?`<div class="card-tools">
        <button class="tool star${FundStore.isFeatured(f.id)?" on":""}" data-star="${f.id}" title="${t(FundStore.isFeatured(f.id)?"pickRemove":"pickAdd")}" aria-label="${t(FundStore.isFeatured(f.id)?"pickRemove":"pickAdd")}" aria-pressed="${FundStore.isFeatured(f.id)}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9 6.8 19.6l1-5.8L3.5 9.7l5.9-.8z"/></svg></button>
        ${tab!==FOCUS&&tabFunds().length>1?`<button class="tool grip" data-grip title="${t("reorder")}" aria-label="${t("reorder")}"><svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><circle cx="8" cy="5" r="1.9"/><circle cx="16" cy="5" r="1.9"/><circle cx="8" cy="12" r="1.9"/><circle cx="16" cy="12" r="1.9"/><circle cx="8" cy="19" r="1.9"/><circle cx="16" cy="19" r="1.9"/></svg></button>`:""}
        <button class="tool mk${FundStore.inMock(f.id)?" on":""}" data-mock="${f.id}" title="${t(FundStore.inMock(f.id)?"mkRemove":"mkAdd")}" aria-label="${t(FundStore.inMock(f.id)?"mkRemove":"mkAdd")}" aria-pressed="${FundStore.inMock(f.id)}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5H12z"/><path d="M15 3.8V9h5.2A8.5 8.5 0 0 0 15 3.8z"/></svg></button>
        <button class="tool" data-edit="${f.id}" title="${t("edit")}" aria-label="${t("edit")}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg></button>
        <button class="tool del" data-delfund="${f.id}" title="${t("del")}" aria-label="${t("del")}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg></button>
      </div>`:""}${stratTag(f)||anon()?"":`<span class="tag">${L(f.tag)}</span>`}${stratTag(f)?`<div class="tags"><span class="tag strat">${stratTag(f)}</span>${anon()?"":`<span class="tag">${L(f.tag)}</span>`}</div>`:""}<h3>${title(f)}</h3>${anon()?"":`<div class="mgr">${L(f.mgr)} · ${veh(f)}</div>`}</div>
    <div class="kpis">
      <div>${f.aum!=null?`<b>${money(f.aum)}</b>`:`<b class="txt">${LX(f.aumText)||"—"}</b>`}<span>${t("aum")}</span></div>
      <div><b>${incYear(f)||(f.isNew?t("newFund"):"—")}</b><span>${t("inception")}</span></div>
      <div>${a!==null?`<b>${fmt(a)}</b>`:LX(f.target)?`<b class="txt">${LX(f.target)}</b>`:"<b>—</b>"}<span>${a===null&&LX(f.target)?t("target"):t("ann")}</span></div>
    </div>
    <div class="liq-row${/^(daily|每日)$/i.test(liqTxt(f))?"":" semi"}">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.6-3.5M4 4v4h4M4 13a8 8 0 0 0 14.6 3.5M20 20v-4h-4"/></svg>
      <div><span>${t("liqLabel")}</span><b>${liqTxt(f)}</b></div>
    </div>
    <div class="card-body">
      <p class="strategy">${R(f,L(f.strategy))}</p>
      ${has?`<div class="mini-label"><span>${t("annual")}</span><span>${fmt(last[1])} ${perLabel(last)}</span></div>
      <div class="bars">${bars}</div>
      <div class="mini-label"><span>${t("recent5")}</span></div>
      <table class="recent"><tr><th>${t("period")}</th><th>${t("ret")}</th></tr>${P.slice(-5).reverse().map(p=>`<tr><td>${perLabel(p)}</td><td class="${p[1]>=0?"pos":"neg"}">${fmt(p[1])}</td></tr>`).join("")}</table>`:vintOf(f)?vintCard(f,vintOf(f)):trackHTML(f)}
      <div class="card-foot">
        <button class="save${MyFocus.has(f.id)?" on":""}" data-save="${f.id}" aria-pressed="${MyFocus.has(f.id)}" title="${t(MyFocus.has(f.id)?"saveRemove":"saveAdd")}"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 3.5h11v17L12 16.6 6.5 20.5z"/></svg><span>${t(MyFocus.has(f.id)?"saved":"save")}</span></button>
        <button class="more" data-n="${i}">${t("view")} <svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 7h10M8 3l4 4-4 4"/></svg></button></div>
    </div></article>`;
}

const scroller=document.getElementById("scroller");

function renderCards(keepPos){
  const x=scroller.scrollLeft;
  track.innerHTML=tabFunds().map(cardHTML).join("")||`<p class="track-empty">${t("noFunds")}</p>`;   // a strategy with no funds yet
  const desc=tab===FOCUS?t("descFocus"):tab==="liquid"?t(anon()?"descLiquidAnon":"descLiquid"):tab==="illiquid"||tab==="monthly"?t("descIlliquid"):"";   // added strategies have no description line
  const picks=tabFunds().some(f=>FundStore.isFeatured(f.id));     // explain the star only when a card on screen carries one
  document.getElementById("tabDesc").innerHTML=(picks?`<span class="pick-note">${PICK_STAR}${t("pickNote")}</span>`:"")+(desc?`<span>${esc(desc)}</span>`:"");
  requestAnimationFrame(()=>setTimeout(()=>track.querySelectorAll(".bar i").forEach(b=>b.style.height=b.dataset.h),80));
  scroller.scrollLeft=keepPos?x:0;
  updateProg();
}
function updateProg(){
  const w=scroller.scrollWidth||1;
  prog.style.width=Math.min(100,scroller.clientWidth/w*100)+"%";
  prog.style.left=(scroller.scrollLeft/w*100)+"%";
  const max=scroller.scrollWidth-scroller.clientWidth, pager=document.getElementById("pager");
  pager.hidden=max<=1;                                                     // every card already fits: no buttons needed
  document.getElementById("prevBtn").disabled=scroller.scrollLeft<=1;
  document.getElementById("nextBtn").disabled=scroller.scrollLeft>=max-1;
}
scroller.addEventListener("scroll",updateProg,{passive:true});

/* previous / next buttons: each click moves the row by exactly one card */
const prevBtn=document.getElementById("prevBtn"), nextBtn=document.getElementById("nextBtn");
let pageTo=0, pageAt=0;
function page(dir){
  const first=track.firstElementChild; if(!first) return;
  const step=first.offsetWidth+(parseFloat(getComputedStyle(track).columnGap)||0);
  const max=scroller.scrollWidth-scroller.clientWidth;
  const from=performance.now()-pageAt<700?pageTo:scroller.scrollLeft;      // quick clicks add up instead of restarting mid-slide
  pageTo=Math.max(0,Math.min(max,(Math.round(from/step)+dir)*step));
  pageAt=performance.now();
  cancelAnimationFrame(glide); scroller.classList.remove("dragging");
  scroller.scrollTo({left:pageTo,behavior:"smooth"});
}
prevBtn.onclick=()=>page(-1);
nextBtn.onclick=()=>page(1);
addEventListener("resize",updateProg);

/* ---------- cover-page numbers ----------
   The three figures on the cover come from index.html until an admin edits them; after that they are part of the
   shared data. An admin clicks a number, types, and presses Enter (or clicks away) to save; Esc cancels. */
const statEls=[...document.querySelectorAll(".hero-stats b[data-stat]")];
const STAT_DEFAULT=statEls.map(b=>b.textContent);
function renderStats(){
  const list=FundStore.stats()||STAT_DEFAULT, admin=Auth.isAdmin();
  statEls.forEach((b,i)=>{
    if(document.activeElement!==b) b.textContent=list[i];           // never overwrite a number while it is being typed
    if(admin){b.contentEditable="plaintext-only";b.title=t("statEdit");b.spellcheck=false}
    else{b.removeAttribute("contenteditable");b.removeAttribute("title")}
  });
}
statEls.forEach((b,i)=>{
  b.addEventListener("keydown",e=>{
    if(e.key==="Enter"){e.preventDefault();b.blur()}
    if(e.key==="Escape"){b.textContent=(FundStore.stats()||STAT_DEFAULT)[i];b.blur()}
  });
  b.addEventListener("blur",()=>{
    const list=FundStore.stats()||[...STAT_DEFAULT], value=b.textContent.replace(/\s+/g," ").trim().slice(0,12);
    if(!value||value===list[i]||!Auth.isAdmin()||needToken()){b.textContent=list[i];return}
    list[i]=value; b.textContent=value;
    FundStore.setStats(list);
  });
});

function applyLang(){
  document.documentElement.lang={en:"en",sc:"zh-Hans",tc:"zh-Hant"}[lang];
  document.querySelectorAll("[data-i]").forEach(el=>el.innerHTML=t(el.dataset.i));
  document.querySelectorAll(".lang-menu button").forEach(b=>{const on=b.dataset.lang===lang;b.classList.toggle("on",on);b.setAttribute("aria-checked",on)});
  document.getElementById("langCur").textContent={en:"EN",sc:"简体",tc:"繁體"}[lang];
  renderStats();
  renderTabs();
  renderCards(true);
  if(openFund) openD(openFund);
  if(window.renderMock) renderMock();                     // the admins' mock portfolio (js/mock.js)
  if(window.onLangChange) onLangChange();                 // lets account.js refresh login / admin controls
}
const langBox=document.getElementById("lang"), langBtn=document.getElementById("langBtn");
function setMenu(open){langBox.classList.toggle("open",open);langBtn.setAttribute("aria-expanded",open)}
langBtn.onclick=e=>{e.stopPropagation();setMenu(!langBox.classList.contains("open"))};
/* Changing language: the wording on the page fades out, is swapped while invisible, and fades back in, so the text
   does not jump. Clicking another language during the fade simply lands on the last one chosen. */
let langTimer=0, langNext="";
function setLanguage(code){
  if(!UI[code]||code===(langNext||lang)) return;
  try{localStorage.setItem("jc-lang",code)}catch(e){}
  if(calmMotion.matches){lang=code;applyLang();return}
  const fading=!!langNext;
  langNext=code;
  document.body.classList.add("lang-anim","lang-out");
  if(fading) return;                                           // already fading out: the swap below will use the newest choice
  clearTimeout(langTimer);
  langTimer=setTimeout(()=>{
    lang=langNext; langNext="";
    applyLang();
    document.body.classList.remove("lang-out");                // fade back in
    langTimer=setTimeout(()=>document.body.classList.remove("lang-anim"),320);
  },190);
}
document.querySelectorAll(".lang-menu button").forEach(b=>b.onclick=()=>{setMenu(false);setLanguage(b.dataset.lang)});
document.addEventListener("click",e=>{if(!langBox.contains(e.target))setMenu(false)});
addEventListener("keydown",e=>{if(e.key==="Escape")setMenu(false)});

/* ---------- strategy tabs ----------
   Two rows. The first holds the fixed categories, Liquid and Closed-End / Semi-Liquid (and the visitor's Focus List
   when it has funds). The second lists every strategy of the category in view as a chip, so all of them can be seen
   and picked with one click. Daily, Monthly and Quarterly are built in (Liquid); the ones admins add say which
   category they are in. `tab` holds the id of the strategy on screen. Admins get rename and delete on each chip and
   "+ Add Strategy" at the end of the row. A small gold star marks a strategy that holds a recommended fund. */
const tabsEl=document.getElementById("tabs"), stratsEl=document.getElementById("strats");
const GROUPS=[{id:"liquid",key:"grpLiquid"},{id:"closed",key:"grpClosed"}];
const BUILT_IN_NAME={liquid:"subDaily",monthly:"subMonthly",illiquid:"subQuarterly"};
const stratRaw=s=>s.builtIn&&!s.name?t(BUILT_IN_NAME[s.id]):s.name;    // the name as stored (what the rename box edits)
/* The name on screen: in Chinese, a strategy whose English name is in STRAT_ZH (js/i18n.js) shows its translation;
   any other name an admin typed shows as typed in every language. */
const stratName=s=>{const raw=stratRaw(s), z=lang!=="en"&&STRAT_ZH[String(raw).trim().toLowerCase().replace(/&amp;/g,"&").replace(/\s+/g," ")];return z?z[lang]||raw:raw};
const stratLabel=s=>`${t(GROUPS.find(g=>g.id===s.group).key)} › ${stratName(s)}`;   // for the strategy pickers in Add Fund and Edit
let addingStrat="", renamingStrat="";                          // category a new strategy is being typed into; id of the strategy being renamed
let shownGroup="liquid", shownTab="liquid";                    // what the tab row showed last time it was drawn
let viewGroup="liquid";                                        // the category whose strategies are listed in the second row
const lastIn={};                                               // category -> the strategy last viewed in it (a click on the category returns there)
function renderTabs(){
  const list=FundStore.strategies(), admin=Auth.isAdmin();
  const focus=MyFocus.list();                                        // this visitor's own list
  if(tab===FOCUS?!focus.length:!list.some(s=>s.id===tab)) tab=list.length?list[0].id:"";   // the tab on screen is gone: fall back to the first strategy
  if(!admin) addingStrat="";
  if(!admin||!list.some(s=>s.id===renamingStrat)) renamingStrat="";
  const cur=list.find(s=>s.id===tab);
  const curGroup=tab===FOCUS?FOCUS:cur?cur.group:"";
  if(cur) lastIn[cur.group]=cur.id;
  const newGroup=!!curGroup&&curGroup!==shownGroup, newTab=tab!==shownTab;   // animate the underline / the chips only when they change
  if(newGroup||newTab||(viewGroup===FOCUS&&tab!==FOCUS)) viewGroup=curGroup;   // the second row follows the cards
  shownGroup=curGroup; shownTab=tab;
  const pencil=`<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>`;
  tabsEl.innerHTML=(focus.length?`<button class="tab ${viewGroup===FOCUS?"active":""}${viewGroup===FOCUS&&newGroup?" moved":""}" data-focustab role="tab"><span>${t("focusTab")}</span><span class="count">${focus.length}</span></button>`:"")
   +GROUPS.map(g=>{
    const total=list.filter(s=>s.group===g.id).reduce((n,s)=>n+(FUNDS[s.id]||[]).length,0), on=viewGroup===g.id;
    return `<button class="tab ${on?"active":""}${on&&newGroup?" moved":""}" data-grouptab="${g.id}" role="tab" aria-selected="${on}"><span>${t(g.key)}</span><span class="count">${total}</span></button>`;
  }).join("");
  const g=GROUPS.find(x=>x.id===viewGroup);
  stratsEl.hidden=!g;
  if(!g){stratsEl.innerHTML="";return}
  const subs=list.filter(s=>s.group===g.id);
  stratsEl.classList.toggle("moved",newGroup);
  stratsEl.innerHTML=(subs.map(s=>s.id===renamingStrat
      ?`<form class="strat-new" id="stratRenameForm"><input id="stratRename" maxlength="40" value="${stratRaw(s)}" placeholder="${t("stratPh")}"><button class="btn sm solid" type="submit">${t("stratSave")}</button><button class="strat-x" type="button" id="stratRenameCancel" aria-label="${t("cancel")}">×</button></form>`
      :`<button class="chip ${s.id===tab?"active":""}" data-tab="${s.id}" role="tab" aria-selected="${s.id===tab}"><span>${stratName(s)}</span>${(FUNDS[s.id]||[]).some(f=>FundStore.isFeatured(f.id))?PICK_STAR.replace("<svg",`<svg role="img" aria-label="${t("pickLabel")}"`).replace(' aria-hidden="true"',"").replace("</svg>",`<title>${t("pickLabel")}</title></svg>`):""}<span class="count">${(FUNDS[s.id]||[]).length}</span>${admin?`<span class="tab-edit" data-rename="${s.id}" title="${t("stratRename")}">${pencil}</span><span class="tab-del" data-del="${s.id}" title="${t("stratDelete")}">×</span>`:""}</button>`).join("")
      ||(admin?"":`<p class="tab-empty">${t("grpEmpty")}</p>`))
    +(!admin?"":addingStrat===g.id
      ?`<form class="strat-new" id="stratForm"><input id="stratName" maxlength="40" placeholder="${t("stratPh")}"><button class="btn sm solid" type="submit">${t("stratAdd")}</button><button class="strat-x" type="button" id="stratCancel" aria-label="${t("cancel")}">×</button></form>`
      :`<button class="tab-add" data-addstrat="${g.id}">${t("addStrategy")}</button>`);
}
/* Switching strategy: the cards on screen fade out and sink a little, the new ones are drawn, then they fade in and
   rise one after another. Skipped when the strategy does not change or the visitor asked for reduced motion. */
const calmMotion=matchMedia("(prefers-reduced-motion: reduce)");
let swapTimer=0;
function selectTab(id){
  const changed=id!==tab;
  tab=id; renderTabs();
  clearTimeout(swapTimer);
  if(!changed||calmMotion.matches){track.classList.remove("swap-out","swap-in");renderCards();return}
  track.classList.remove("swap-in"); track.classList.add("swap-out");
  swapTimer=setTimeout(()=>{
    renderCards();                                             // while invisible
    track.classList.remove("swap-out"); track.classList.add("swap-in");
    [...track.children].forEach((c,i)=>c.style.setProperty("--rise",Math.min(i,5)*55+"ms"));   // each card starts a touch after the one before
    swapTimer=setTimeout(()=>track.classList.remove("swap-in"),700);
  },170);
}

/** Creates a strategy from typed text, in a category ("liquid" or "closed"; funds from a deck default to "closed").
    Returns the new strategy, or null if the name is empty or already used. */
function createStrategy(raw,group){
  if(!Auth.isAdmin()||needToken()) return null;
  const name=esc(raw);
  if(!name) return null;
  if(FundStore.strategies().some(s=>stratRaw(s).toLowerCase()===name.toLowerCase())){alert(t("stratExists"));return null}
  return FundStore.addStrategy(name,group);
}
/** Saves a new name for a strategy tab. An empty name puts a built-in tab back to its original (translated) name. */
function renameStrategy(id,raw){
  if(!Auth.isAdmin()||needToken()) return false;
  const name=esc(raw), s=FundStore.strategies().find(x=>x.id===id);
  if(!s||(!name&&!s.builtIn)) return false;
  if(name===stratRaw(s)) return true;                          // unchanged
  if(name&&FundStore.strategies().some(x=>x.id!==id&&stratRaw(x).toLowerCase()===name.toLowerCase())){alert(t("stratExists"));return false}
  return FundStore.renameStrategy(id,name);
}
function tabsClick(e){
  const ren=e.target.closest("[data-rename]");
  if(ren){
    if(Auth.isAdmin()&&!needToken()){addingStrat="";renamingStrat=ren.dataset.rename;renderTabs();const box=document.getElementById("stratRename");box.focus();box.select()}
    return;
  }
  if(e.target.closest("#stratRenameCancel")){renamingStrat="";renderTabs();return}
  const del=e.target.closest("[data-del]");
  if(del){
    const id=del.dataset.del, s=FundStore.strategies().find(x=>x.id===id);
    if(s&&Auth.isAdmin()&&!needToken()&&confirm(t("stratDelConfirm")(stratName(s),(FUNDS[id]||[]).length))){
      FundStore.removeStrategy(id); closeD(); selectTab(tab);
    }
    return;
  }
  const add=e.target.closest("[data-addstrat]");
  if(add){addingStrat=add.dataset.addstrat;renamingStrat="";renderTabs();document.getElementById("stratName").focus();return}
  if(e.target.closest("#stratCancel")){addingStrat="";renderTabs();return}
  const b=e.target.closest("[data-tab]");
  if(b){selectTab(b.dataset.tab);return}
  if(e.target.closest("[data-focustab]")){selectTab(FOCUS);return}
  const g=e.target.closest("[data-grouptab]");
  if(g){                                                       // a category: back to the strategy last viewed in it, or its first
    const id=g.dataset.grouptab, subs=FundStore.strategies().filter(s=>s.group===id);
    const to=subs.find(s=>s.id===lastIn[id])||subs[0];
    addingStrat="";renamingStrat="";
    if(to) selectTab(to.id); else{viewGroup=id;renderTabs()}   // an empty category still shows its row (admins add a strategy there)
  }
}
function tabsSubmit(e){
  e.preventDefault();
  if(e.target.id==="stratRenameForm"){
    if(renameStrategy(renamingStrat,document.getElementById("stratRename").value)){renamingStrat="";applyLang()}
    return;
  }
  const s=createStrategy(document.getElementById("stratName").value,addingStrat);
  if(s){addingStrat="";selectTab(s.id)}
}
[tabsEl,stratsEl].forEach(el=>{
  el.addEventListener("click",tabsClick);
  el.addEventListener("submit",tabsSubmit);
  el.addEventListener("keydown",e=>{if(e.key==="Escape"&&(addingStrat||renamingStrat)){addingStrat="";renamingStrat="";renderTabs()}});
});

/* mouse drag with momentum (touch uses native scrolling) */
let drag=null, glide=0, justDragged=false;
scroller.addEventListener("pointerdown",e=>{
  if(e.pointerType!=="mouse"||e.button!==0||e.target.closest("button"))return;
  cancelAnimationFrame(glide);
  drag={x:e.clientX,start:scroller.scrollLeft,lastX:e.clientX,lastT:performance.now(),v:0,moved:false};
});
addEventListener("pointermove",e=>{
  if(!drag)return;
  const dx=e.clientX-drag.x;
  if(!drag.moved&&Math.abs(dx)>4){drag.moved=true;scroller.classList.add("dragging")}
  if(!drag.moved)return;
  const now=performance.now(), dt=Math.max(1,now-drag.lastT);
  drag.v=0.8*((drag.lastX-e.clientX)/dt)+0.2*drag.v;   // px per ms, smoothed
  drag.lastX=e.clientX; drag.lastT=now;
  scroller.scrollLeft=drag.start-dx;
});
addEventListener("pointerup",()=>{
  if(!drag)return;
  const {moved}=drag; let v=drag.v*16; drag=null;
  if(!moved)return;
  justDragged=true; setTimeout(()=>justDragged=false,0);
  (function step(){                                     // decelerate, then let snap settle
    if(Math.abs(v)<0.5){scroller.classList.remove("dragging");return}
    scroller.scrollLeft+=v; v*=0.94; glide=requestAnimationFrame(step);
  })();
});
scroller.addEventListener("click",e=>{if(justDragged){e.preventDefault();e.stopPropagation()}},true);

/* Block trackpad swipe-to-go-back / forward (also covers Safari, which ignores overscroll-behavior for this).
   Horizontal wheel movement is allowed only while the fund carousel, or the Mock Portfolio table, can still scroll
   that way. */
document.addEventListener("wheel",e=>{
  if(Math.abs(e.deltaX)<=Math.abs(e.deltaY))return;            // vertical scrolling: leave alone
  const sc=e.target.closest&&e.target.closest("#scroller,.mk-scroll");
  if(sc){
    const max=sc.scrollWidth-sc.clientWidth;
    const canScroll=e.deltaX<0?sc.scrollLeft>0:sc.scrollLeft<max-1;
    if(canScroll)return;                                        // carousel handles it natively
  }
  e.preventDefault();                                           // at an edge or outside the carousel: swallow it
},{passive:false});

/* keyboard: hold ← / → to slide continuously; Home / End jump */
let keyDir=0, keyLoop=0, kv=0, keyEl=scroller;
/* The keys move whichever sideways-scrolling area is nearest the middle of the screen: the fund cards, or the
   admins' Mock Portfolio table when it is wider than the page. */
function keyTarget(){
  const mid=innerHeight/2, gap=el=>{const r=el.getBoundingClientRect();return r.bottom<0||r.top>innerHeight?Infinity:Math.abs((r.top+r.bottom)/2-mid)};
  const mk=document.querySelector("#mock:not([hidden]) .mk-scroll");
  return mk&&mk.scrollWidth>mk.clientWidth+1&&gap(mk)<gap(scroller)?mk:scroller;
}
function keySlide(){                                    // held: steady speed; released: glide out
  if(keyDir) kv=keyDir*Math.max(Math.abs(kv),18); else kv*=0.9;
  if(Math.abs(kv)<0.5){kv=0;scroller.classList.remove("dragging");return}
  keyEl.scrollLeft+=kv; keyLoop=requestAnimationFrame(keySlide);
}
addEventListener("keydown",e=>{
  if(e.key==="Escape"){closeD();return}
  if(drawer.classList.contains("on")||document.body.classList.contains("modal-open")||/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)||document.activeElement.isContentEditable)return;
  if(e.key==="ArrowRight"||e.key==="ArrowLeft"){
    e.preventDefault();
    const d=e.key==="ArrowRight"?1:-1;
    if(keyDir!==d){
      const el=keyTarget(); if(el!==keyEl){kv=0;keyEl=el}
      keyDir=d;if(Math.sign(kv)!==d)kv=0;
      if(keyEl===scroller){cancelAnimationFrame(glide);scroller.classList.add("dragging")}
      cancelAnimationFrame(keyLoop);keySlide();
    }
  }
  const box=document.activeElement===scroller||document.activeElement.classList.contains("mk-scroll")?document.activeElement:null;
  if(e.key==="Home"&&box){e.preventDefault();box.scrollTo({left:0,behavior:"smooth"})}
  if(e.key==="End"&&box){e.preventDefault();box.scrollTo({left:box.scrollWidth,behavior:"smooth"})}
});
addEventListener("keyup",e=>{if(e.key==="ArrowRight"||e.key==="ArrowLeft")keyDir=0});
addEventListener("blur",()=>keyDir=0);

/* ---------- monthly returns ----------
   A fund can carry `monthly`: [{ y:"2008", m:[12 numbers or null], t: year total or null }], read from a picture the
   admin attached (scripts/picture_tables.py). It holds numbers only, so it is safe to show and download for investors. */
const moNum=(v,d)=>v==null?"":(v<0?"−":"")+Math.abs(v).toFixed(d)+"%";
const moDecimals=v=>(String(v).split(".")[1]||"").length>1?2:1;
/** Years whose twelve months do not compound to the printed year total: a hint that a figure was misread. */
function monthlySuspects(rows){
  return rows.filter(r=>r.t!=null&&r.m.every(v=>v!=null)&&Math.abs((r.m.reduce((a,v)=>a*(1+v/100),1)-1)*100-r.t)>0.15).map(r=>r.y);
}
/* A year's row holds 12 monthly figures or 4 quarterly ones (`m` has 12 or 4 entries); one table can mix the two,
   for example quarterly in the early years and monthly later. */
const isQ=r=>r.m.length===4;
/** Which kind of table this is: "monthlyTitle", "quarterlyTitle", or "mqTitle" when it holds both. */
const moKind=rows=>rows.every(isQ)?"quarterlyTitle":rows.some(isQ)?"mqTitle":"monthlyTitle";
/** A small picture of the table: one tiny cell per month (a wide one per quarter), navy for gains and red for losses. */
function monthlyThumb(rows){
  const show=rows.slice(-14), peak=Math.max(1,...show.flatMap(r=>r.m.filter(v=>v!=null).map(v=>Math.abs(isQ(r)?v/3:v))).map(v=>Math.min(v,5)));
  const cells=show.map((r,y)=>{const q=isQ(r);return r.m.map((v,x)=>{if(v==null)return "";const a=Math.min(Math.abs(q?v/3:v),5);
    return `<rect x="${x*(q?21:7)}" y="${y*5}" width="${q?20:6}" height="4" fill="${v<0?"#b4443a":"#1A2445"}" opacity="${(0.25+0.75*a/peak).toFixed(2)}"/>`}).join("")}).join("");
  return `<svg class="mo-pic" viewBox="0 0 83 ${show.length*5-1}" width="83" height="${show.length*5-1}" aria-hidden="true">${cells}</svg>`;
}
const monthNames=()=>zh()?MON.map((_,i)=>`${i+1}月`):MON;
const QTR=["Q1","Q2","Q3","Q4"];
/* Windows (Add Fund, Edit, the monthly table) open with a fade while the panel rises, and close the same way.
   Opening is pure CSS (it plays whenever `hidden` is removed); closing keeps the window on screen for the length of
   the fade-out (class "closing"), then sets `hidden`. */
const modalTimers=new WeakMap();
function setModal(el,show){
  clearTimeout(modalTimers.get(el)); el.classList.remove("closing");
  if(show){el.hidden=false;return}
  if(el.hidden) return;
  if(calmMotion.matches){el.hidden=true;return}
  el.classList.add("closing");
  modalTimers.set(el,setTimeout(()=>{el.hidden=true;el.classList.remove("closing")},230));
}
const moModal=document.getElementById("monthlyModal");
let moFund=null;
function openMonthly(id){
  const hit=FundStore.find(id); if(!hit||!hit.fund.monthly) return;
  const f=moFund=hit.fund, rows=f.monthly, bad=Auth.isAdmin()?monthlySuspects(rows):[], kind=moKind(rows), allQ=kind==="quarterlyTitle";
  // quarterly years in a monthly table: each quarter spans its three month columns
  const cellsOf=r=>r.m.map(v=>`<td class="${v<0?"neg":""}${isQ(r)&&!allQ?" q":""}"${isQ(r)&&!allQ?' colspan="3"':""}>${moNum(v,2)}</td>`).join("");
  document.getElementById("moTitle").innerHTML=`${t(kind)}<small>${title(f)}</small>`;
  document.getElementById("moTable").innerHTML=`<table class="mo${allQ?" qtr":""}"><tr><th>${t("moYear")}</th>${(allQ?QTR:monthNames()).map(m=>`<th>${m}</th>`).join("")}<th>${t("moTotal")}</th></tr>${
    rows.map(r=>`<tr${bad.includes(r.y)?' class="check"':""}><td>${r.y}</td>${cellsOf(r)}<td class="${r.t<0?"neg":""}">${moNum(r.t,r.t==null?1:moDecimals(r.t))}</td></tr>`).join("")}</table>`;
  document.getElementById("moNote").textContent=(bad.length?t("moCheck")(bad.join(", "))+" ":"")+(kind==="mqTitle"?t("moQNote")+" ":"")+t("past");
  setModal(moModal,true); document.body.classList.add("modal-open"); moModal.scrollTop=0;
}
function closeMonthly(){ if(moModal.hidden) return; setModal(moModal,false); moFund=null; document.body.classList.remove("modal-open") }
document.getElementById("moClose").onclick=closeMonthly;
moModal.addEventListener("mousedown",e=>{if(e.target===moModal)closeMonthly()});
addEventListener("keydown",e=>{if(e.key==="Escape"&&!moModal.hidden){e.stopImmediatePropagation();closeMonthly()}},true);
/** Downloads the table as a CSV file that opens in Excel. Figures are percentages; the file never names the fund for investors. */
document.getElementById("moDownload").onclick=()=>{
  if(!moFund) return;
  const cell=v=>v==null?"":String(v);
  // monthly columns, quarterly columns, or both (a quarterly year leaves the month columns empty, and the other way round)
  const rows=moFund.monthly, hasM=rows.some(r=>!isQ(r)), hasQ=rows.some(isQ);
  const head=["Year",...(hasM?MON:[]),...(hasQ?QTR:[]),"Total"];
  const line=r=>[r.y,...(hasM?(isQ(r)?Array(12).fill(null):r.m):[]),...(hasQ?(isQ(r)?r.m:Array(4).fill(null)):[]),r.t].map((v,i)=>i?cell(v):v);
  const csv=[head.join(","),...rows.map(r=>line(r).join(","))].join("\r\n");
  const slug=document.getElementById("moTitle").querySelector("small").textContent.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob(["﻿"+csv],{type:"text/csv;charset=utf-8"}));
  a.download=`${hasM?"monthly":"quarterly"}-returns${slug?"-"+slug:""}.csv`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};

/* ---------- share classes ----------
   A fund can carry `classes`: { head:[column titles], rows:[[cells]] }, one row per share class with its fees and
   liquidity terms. A built-in fund may hold one table per language ({ en, sc, tc }). In View Fund the table replaces
   the liquidity text, unless `classesKeepText` is set: then the table holds fees only and the text stays under it. */
const classesOf=f=>{const c=f.classes&&(f.classes.head?f.classes:L(f.classes));return c&&c.head&&c.rows&&c.rows.length?c:null};

/* drawer */
const drawer=document.getElementById("drawer"), scrim=document.getElementById("scrim");
let openFund=null;
track.addEventListener("click",e=>{const b=e.target.closest(".more");if(b)openD(tabFunds()[b.dataset.n]);const s=e.target.closest("[data-star]");if(s)togglePick(s.dataset.star);const v=e.target.closest("[data-save]");if(v)toggleSave(v.dataset.save);const k=e.target.closest("[data-mock]");if(k)toggleMock(k.dataset.mock)});
function openD(f){
  const keep=openFund===f?drawer.scrollTop:0; openFund=f;
  const rows=[...(f.hist||[]),...f.perf];
  const ddRaw=LX(f.ddRaw), notes=notesOf(f), incText=LX(f.inceptionText), aumText=LX(f.aumText);
  const ddBlock=ddRaw||f.dd?`<h4>${LX(f.ddLabel)||t("maxdd")}</h4><p>${ddRaw?R(f,ddRaw):ddText(f)}</p>`:"";
  // perfCaption explains rows that are not this fund's own record (a predecessor or composite series)
  const perfBlock=rows.length?`<h4>${t("perfTitle")}</h4>${LX(f.perfCaption)?`<p class="perf-cap">${R(f,LX(f.perfCaption))}</p>`:""}
    <table class="perf"><tr><th>${t("period")}</th><th>${t("ret")}</th></tr>${rows.map(p=>`<tr><td>${perLabel(p)}</td><td class="${p[1]>=0?"pos":"neg"}">${fmt(p[1])}</td></tr>`).join("")}</table>`:"";
  const V=vintOf(f), hasX=V&&V.some(v=>v.x!=null), hasD=V&&V.some(v=>v.dpi!=null);
  const sib=!f.isNew&&rows.length>0;                          // an established fund with its own record: these are sister funds in the strategy, not predecessors
  const vintBlock=V?`<h4>${t(sib?"vintHeadSib":"vintHead")}</h4><p class="perf-cap">${t(sib?"vintCapSib":"vintCap")}</p>${vintBars(f,V,true)}
    <table class="perf vint-tbl"><tr><th>${t("vintFund")}</th><th>${t("vintYear")}</th><th>${t("vintIrr")}</th>${hasX?`<th>${t("vintX")}</th>`:""}${hasD?"<th>DPI</th>":""}</tr>${V.map(v=>`<tr${v.live?' class="live"':""}><td>${esc(R(f,v.n))}${v.live?` <small>${t("vintLiveTag")}</small>`:""}</td><td>${v.y}</td><td class="${v.irr>=0?"pos":"neg"}">${pct1(v.irr)}</td>${hasX?`<td>${v.x!=null?xs(v.x):"—"}</td>`:""}${hasD?`<td>${v.dpi!=null?xs(v.dpi):"—"}</td>`:""}</tr>`).join("")}</table>`:"";
  const mo=f.monthly&&f.monthly.length?f.monthly:null;
  const monthlyBlock=mo?`<button class="mo-thumb" type="button" onclick="openMonthly('${f.id}')">${monthlyThumb(mo)}<span><b>${t(moKind(mo))}</b><small>${mo[0].y}${mo.length>1?" – "+mo.at(-1).y:""} · ${t("monthlyOpen")}</small></span>
      <svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 7h10M8 3l4 4-4 4"/></svg></button>`:"";
  const cls=classesOf(f);
  const liqText=`<h4>${t("liqTerms")}</h4><p>${f.liqFull?R(f,L(f.liqFull)):t("dailyFull")}</p>`;
  const liqBlock=cls?`<h4>${t(f.classesKeepText?"clHeadFees":"clHead")}</h4><div class="cls-scroll"><table class="cls"><tr>${cls.head.map(h=>`<th>${R(f,h)}</th>`).join("")}</tr>${
      cls.rows.map(r=>`<tr>${r.map(c=>`<td>${R(f,c)||"—"}</td>`).join("")}</tr>`).join("")}</table></div>${f.classesKeepText?liqText:""}`
    :liqText;
  const notesBlock=notes.length?`<h4>${t("trackRecord")}</h4><p>${notes.map(x=>R(f,x)).join("<br>")}</p>`:"";
  drawer.innerHTML=`<div class="d-head"><button class="close" onclick="closeD()" aria-label="Close">✕</button>${FundStore.isFeatured(f.id)?`<span class="pick-wrap">${PICK_STAR}<em>${t("pickLabel")}</em></span>`:""}${anon()?"":`<span class="tag">${L(f.tag)}</span>`}<h3>${title(f)}</h3>${anon()?"":`<p>${L(f.mgr)} · ${veh(f)}</p>`}</div>
  <div class="d-body">
    <h4>${t("overview")}</h4><p>${R(f,L(f.strategy))}</p>
    <h4>${t("facts")}</h4>
    <div class="facts">
      <div><span>${t("inception")}</span><b>${incShown(f)}</b></div><div><span>${t("aum")}</span><b>${aumText?R(f,aumText):f.aum!=null?money(f.aum):"—"}</b></div>
      <div><span>${t("vehicle")}</span><b>${veh(f)}</b></div><div><span>${t("dealing")}</span><b>${liqTxt(f)}</b></div>
      ${LX(f.minInit)?`<div class="wide"><span>${t("minInit")}</span><b>${R(f,LX(f.minInit))}</b></div>`:""}
    </div>
    ${ddBlock}
    ${liqBlock}
    ${sib?perfBlock+monthlyBlock+vintBlock:vintBlock+perfBlock+monthlyBlock}${notesBlock}
    ${Auth.isAdmin()&&f.adminNote?`<div class="d-anote"><h4>${t("adminNoteHead")} <small>${t("adminNoteTag")}</small></h4><p>${f.adminNote}</p></div>`:""}
    <p class="note">${f.note&&!anon()?L(f.note)+" ":""}${t("past")}</p>
    <div class="d-save"><button class="btn ghost${MyFocus.has(f.id)?" on":""}" onclick="toggleSave('${f.id}')"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 3.5h11v17L12 16.6 6.5 20.5z"/></svg> ${t(MyFocus.has(f.id)?"saveRemove":"saveAdd")}</button></div>
    ${Auth.isAdmin()?`<div class="d-admin"><button class="btn ghost" onclick="openEdit('${f.id}')">${t("edit")}</button><button class="btn ghost" onclick="togglePick('${f.id}')">${t(FundStore.isFeatured(f.id)?"pickRemove":"pickAdd")}</button><button class="btn ghost" onclick="toggleMock('${f.id}')">${t(FundStore.inMock(f.id)?"mkRemove":"mkAdd")}</button>${f.custom?`<button class="btn ghost" onclick="translateNow('${f.id}')">${t(f.translated?"retranslate":"translate")}</button>`:""}<button class="btn danger" onclick="deleteFund('${f.id}')">${t("del")}</button></div>`:""}
  </div>`;
  drawer.classList.add("on");scrim.classList.add("on");drawer.setAttribute("aria-hidden","false");drawer.scrollTop=keep;
}
function closeD(){closeMonthly();openFund=null;drawer.classList.remove("on");scrim.classList.remove("on");drawer.setAttribute("aria-hidden","true")}
scrim.onclick=closeD;

/* nav: highlight the link for the section currently in view */
const navLinks=[...document.querySelectorAll(".links a[data-sec]")];
function spy(){
  const line=innerHeight*0.4;
  let cur="about";
  for(const a of navLinks){const el=document.getElementById(a.dataset.sec); if(el&&!el.hidden&&el.getBoundingClientRect().top<=line) cur=a.dataset.sec}
  if(innerHeight+scrollY>=document.documentElement.scrollHeight-4) cur="disclosure";
  navLinks.forEach(a=>a.classList.toggle("on",a.dataset.sec===cur));
}
addEventListener("scroll",spy,{passive:true}); addEventListener("resize",spy);
navLinks.forEach(a=>a.addEventListener("click",e=>{
  e.preventDefault();
  const el=document.getElementById(a.dataset.sec);
  const y=a.dataset.sec==="about"?0:el.getBoundingClientRect().top+scrollY+(a.dataset.sec==="funds"?10:0);   // lands "Featured Strategies" just below the nav
  window.scrollTo({top:Math.min(y,document.documentElement.scrollHeight-innerHeight),behavior:"smooth"});
}));
document.querySelector(".logo").addEventListener("click",e=>{e.preventDefault();window.scrollTo({top:0,behavior:"smooth"})});

/* nav + reveal */
addEventListener("scroll",()=>document.getElementById("nav").classList.toggle("solid",scrollY>40));
const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add("in");io.unobserve(e.target)}}),{threshold:.15});
document.querySelectorAll(".reveal").forEach(el=>io.observe(el));

/* ---------- cover and scrolling ----------
   The cover builds itself on load (CSS): the curves draw in, the eyebrow line extends, the headline is wiped in from
   below, then the text and the three figures follow, and the figures count up. While scrolling, the cover drifts
   away at its own pace: its text sinks and fades, and the curves rise and turn a little. Further down, the fund
   cards rise one after another the first time they come into view. All of it is skipped for reduced motion. */
const heroEl=document.querySelector(".hero");
function heroScroll(){
  if(calmMotion.matches||scrollY>heroEl.offsetHeight+200&&heroEl.style.getPropertyValue("--p")==="1.0000") return;   // nothing to do once the cover is out of sight
  heroEl.style.setProperty("--p",Math.min(1,scrollY/Math.max(1,heroEl.offsetHeight)).toFixed(4));   // 0 at the top, 1 once the cover has left
}
addEventListener("scroll",heroScroll,{passive:true});
heroScroll();                                                 // a page reloaded part-way down starts in the right place

/** The three cover figures count up from zero ("130+" keeps its "+"). */
function countStats(){
  if(calmMotion.matches) return;
  const items=statEls.filter(b=>!b.isContentEditable).map(b=>{const m=b.textContent.trim().match(/^(\d[\d,]*)(.*)$/);return m?{b,n:+m[1].replace(/,/g,""),tail:m[2]}:null}).filter(Boolean);
  if(!items.length) return;
  const start=performance.now()+1150, length=1500;
  let done=false;
  const finish=()=>{if(done)return;done=true;renderStats()};   // puts back the exact text, including an admin's edit loaded meanwhile
  items.forEach(x=>x.b.textContent="0"+x.tail);
  (function step(now){
    if(done) return;
    const k=Math.min(1,Math.max(0,(now-start)/length)), eased=1-Math.pow(1-k,3);
    items.forEach(x=>x.b.textContent=Math.round(x.n*eased)+x.tail);
    if(k<1) requestAnimationFrame(step); else finish();
  })(performance.now());
  setTimeout(finish,5000);                                    // a tab opened in the background never runs the frames
}
addEventListener("load",()=>setTimeout(countStats,150));

/* the fund cards rise in one after another the first time the row is scrolled into view */
const rowSeen=new IntersectionObserver(es=>es.forEach(e=>{
  if(!e.isIntersecting) return;
  rowSeen.disconnect();
  scroller.classList.add("seen");
  if(calmMotion.matches) return;
  track.classList.add("enter");
  setTimeout(()=>track.classList.remove("enter"),1700);
}),{threshold:.08});
rowSeen.observe(scroller);

applyLang();
spy();
