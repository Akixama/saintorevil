import { api, store, mountHeader, splitBar, miniBar, strangerFrom } from "./api.js";
import { mascotSVG } from "./mascot.js";
import { fmtScore, scaleLabel, ALL_REACTS } from "./shared.js";

mountHeader();
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const sideOf = (x) => (x <= -0.5 ? "saint" : x >= 0.5 ? "evil" : "neutral");
const signed = (v) => (v > 0 ? "+" + v : String(v));

let data = null;
let tab = location.hash === "#votes" ? "votes" : null;

function showTab(t) {
  tab = t;
  $("#tab-me").setAttribute("aria-selected", String(t === "me"));
  $("#tab-votes").setAttribute("aria-selected", String(t === "votes"));
  history.replaceState(null, "", t === "votes" ? "#votes" : location.pathname);
  $("#root").innerHTML = t === "me" ? renderMe(data) : renderVotes(data);
}
$("#tab-me").onclick = () => showTab("me");
$("#tab-votes").onclick = () => showTab("votes");

function renderMe(d) {
  if (!d.confessions.length) {
    return `<div class="card center"><div class="big-mascot">${mascotSVG(0, 110)}</div><h2>You haven't confessed yet.</h2>
      <p>Confess something and this is where you'll see what strangers think of you.</p><a class="btn yellow" href="/">Confess</a></div>`;
  }
  const y = d.you;
  const overall = y.avg === null
    ? `<p class="small">No ratings yet. Strangers are on their way.</p>`
    : `<div class="score"><div class="mascot">${mascotSVG(y.avg)}</div><div><div class="num">${fmtScore(y.avg)}</div><div class="lbl">${esc(scaleLabel(y.avg))}</div></div></div>${splitBar(y.split)}`;
  const list = d.confessions.map((c) => `
    <a class="card" style="display:block;text-decoration:none;margin-top:12px" href="/b/${c.id}#k=${c.token}">
      <div style="font:500 18px/1.4 Lora,serif">“${esc(c.body)}”</div>
      ${c.split ? splitBar(c.split) : ""}
      <div class="row small" style="margin-top:6px">
        <span>${c.responders} stranger${c.responders === 1 ? "" : "s"}${c.avg !== null ? ` · <b>${fmtScore(c.avg)}</b> ${esc(scaleLabel(c.avg))}` : ""}${c.forgivePct !== null ? ` · ${c.forgivePct}% forgave` : ""}</span>
        <span>${c.status === "pending" ? "<b>not live yet</b>" : "open →"}</span>
      </div>
    </a>`).join("");
  return `
    <div class="card"><div class="label">YOU, AS A PERSON · ALL YOUR CONFESSIONS</div>${overall}</div>
    <div class="stat-row" style="margin-top:14px">
      <div class="stat"><b>${y.confessions}</b><span>confession${y.confessions === 1 ? "" : "s"}</span></div>
      <div class="stat"><b>${y.responders}</b><span>strangers judged you</span></div>
      <div class="stat"><b>${y.forgivePct === null ? "–" : y.forgivePct + "%"}</b><span>forgave you</span></div>
    </div>
    <h2 style="margin:22px 0 0">Each confession</h2>${list}`;
}

function voteLine(v) {
  if (v.kind === "rate") {
    const mine = Number(v.val);
    const crowd = v.crowd.avg === null
      ? `<span class="small">nobody else has rated it yet</span>`
      : `<span>everyone else:</span> <span class="tag ${sideOf(v.crowd.avg)}">${sideOf(v.crowd.avg)} ${fmtScore(v.crowd.avg)}</span><span class="small">(${v.crowd.n})</span>`;
    return `<span>you:</span> <span class="tag ${sideOf(mine)}">${sideOf(mine)} ${signed(mine)}</span> ${crowd}`
      + (v.crowd.split ? `<div style="width:100%">${splitBar(v.crowd.split)}</div>` : "");
  }
  if (v.kind === "judge") {
    const you = v.val === "forgive" ? "forgave" : "didn't forgive";
    const crowd = v.crowd.forgivePct === null ? `<span class="small">nobody else has judged it yet</span>` : `<span>${v.crowd.forgivePct}% of everyone else forgave</span>`;
    return `<span>you</span> <span class="tag">${you}</span> ${crowd}`;
  }
  const crowd = v.crowd.top ? (v.crowd.sameAsTop ? `<span class="small">most people said the same</span>` : `<span>most said</span> <span class="tag">“${esc(v.crowd.top)}”</span>`) : "";
  return `<span>you said</span> <span class="tag">“${esc(ALL_REACTS[v.val] || v.val)}”</span> ${crowd}`;
}

function renderVotes(d) {
  const j = d.judge;
  if (!d.votes.length) {
    return `<div class="card center"><div class="big-mascot">${mascotSVG(3, 110)}</div><h2>You haven't judged anyone.</h2>
      <p>Judge strangers and you'll see if the crowd agrees with you.</p><a class="btn yellow" href="/?judge">Judge strangers</a></div>`;
  }
  let harsh = "";
  if (j.harsherThan !== null) harsh = j.harsherThan >= 50 ? `You're harsher than <b>${j.harsherThan}%</b> of judges.` : `You're softer than <b>${100 - j.harsherThan}%</b> of judges.`;
  else if (j.avgGiven !== null && j.everyoneAvg !== null) harsh = j.avgGiven > j.everyoneAvg + 0.3 ? "You're harsher than most." : j.avgGiven < j.everyoneAvg - 0.3 ? "You're softer than most." : "You judge like everyone else.";
  const list = d.votes.map((v) => `
    <div class="card vote" style="margin-top:12px">
      <div class="row small"><span>${esc(strangerFrom(v.country))}</span>${v.verdict ? `<span class="tag ${v.verdict}">${v.verdict === "agree" ? "you agreed" : "odd one out"}</span>` : ""}</div>
      <div class="q">“${esc(v.body)}”</div>
      <div class="vs-line">${voteLine(v)}</div>
    </div>`).join("");
  return `
    <div class="stat-row">
      <div class="stat"><b>${j.votes}</b><span>votes cast</span></div>
      <div class="stat"><b>${j.agreePct === null ? "–" : j.agreePct + "%"}</b><span>agreed with the crowd</span></div>
      <div class="stat"><b>${j.avgGiven === null ? "–" : fmtScore(j.avgGiven)}</b><span>your average rating</span></div>
    </div>
    ${harsh || j.everyoneAvg !== null ? `<div class="card center" style="margin-top:14px"><b style="font:700 22px Fredoka">${harsh}</b>${j.everyoneAvg !== null ? `<div class="small">Everyone's average rating: ${fmtScore(j.everyoneAvg)}</div>` : ""}</div>` : ""}
    <h2 style="margin:22px 0 0">Your votes vs everyone</h2>${list}`;
}

(async () => {
  const { ok, data: d } = await api("/api/me", { method: "POST", body: { booths: store.booths() } });
  if (!ok) { $("#root").innerHTML = `<p class="center">Couldn't load. Refresh to try again.</p>`; return; }
  data = d;
  showTab(tab || (d.confessions.length ? "me" : "votes"));
})();
