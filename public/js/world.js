import { api, mountHeader, miniBar, countryName } from "./api.js";
import { fmtScore, scaleLabel } from "./shared.js";

mountHeader();
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const color = (v) => (v >= 0.5 ? "var(--red)" : v <= -0.5 ? "var(--yellow-2)" : "var(--muted)");
let data = null;

function show(t) {
  $("#tab-from").setAttribute("aria-selected", String(t === "from"));
  $("#tab-judges").setAttribute("aria-selected", String(t === "judges"));
  history.replaceState(null, "", t === "judges" ? "#judges" : location.pathname);
  $("#root").innerHTML = t === "from" ? from(data) : judges(data);
}
$("#tab-from").onclick = () => show("from");
$("#tab-judges").onclick = () => show("judges");

const empty = (d, what) => `<div class="card center"><h2>Not enough ${what} yet.</h2>
  <p>A country shows up here once it has ${d.minConfessions} confession${d.minConfessions === 1 ? "" : "s"} and ${d.minVotes} vote${d.minVotes === 1 ? "" : "s"}. Put yours on the map.</p>
  <a class="btn yellow" href="/">Confess</a></div>`;

function from(d) {
  if (!d.from.length) return empty(d, "confessions");
  const rows = d.from.map((r, i) => `<li style="animation-delay:${i * 40}ms">
      <div class="c">${esc(countryName(r.country) || r.country)}<small>${r.confessions} confession${r.confessions === 1 ? "" : "s"} · ${r.votes} votes${r.split ? ` · ${r.split.evil}% evil` : ""}</small>${miniBar(r.split)}</div>
      <div class="score" style="color:${color(r.avg)}">${fmtScore(r.avg)}<div class="small" style="font:600 13px Nunito">${esc(scaleLabel(r.avg))}</div></div></li>`).join("");
  return `<div class="card"><div class="label">MOST EVIL AT THE TOP · MOST SAINTLY AT THE BOTTOM</div>
    <p class="small" style="margin:0 0 6px">How strangers rated the confessions written in each country.</p><ol class="rank">${rows}</ol></div>`;
}

function judges(d) {
  if (!d.judges.length) return empty(d, "votes");
  const rows = d.judges.map((r, i) => `<li style="animation-delay:${i * 40}ms">
      <div class="c">${esc(countryName(r.country) || r.country)}<small>${r.votes} ratings${r.forgivePct !== null ? ` · forgives ${r.forgivePct}%` : ""}</small></div>
      <div class="score" style="color:${color(r.avgGiven)}">${fmtScore(r.avgGiven)}<div class="small" style="font:600 13px Nunito">average given</div></div></li>`).join("");
  const forgiving = d.judges.filter((r) => r.forgivePct !== null).sort((a, b) => b.forgivePct - a.forgivePct);
  const frows = forgiving.map((r, i) => `<li style="animation-delay:${i * 40}ms">
      <div class="c">${esc(countryName(r.country) || r.country)}<small>${r.judged} verdicts</small></div>
      <div class="score">${r.forgivePct}%<div class="small" style="font:600 13px Nunito">forgive</div></div></li>`).join("");
  return `<div class="card"><div class="label">HARSHEST AT THE TOP</div>
      <p class="small" style="margin:0 0 6px">How hard people in each country rate other people's confessions.</p><ol class="rank">${rows}</ol></div>
    ${frows ? `<div class="card"><div class="label">MOST FORGIVING</div><ol class="rank">${frows}</ol></div>` : ""}`;
}

(async () => {
  const { ok, data: d } = await api("/api/world");
  if (!ok) { $("#root").innerHTML = `<p class="center">Couldn't load. Refresh to try again.</p>`; return; }
  data = d;
  $("#totals").textContent = `${d.totals.confessions.toLocaleString()} confessions · ${d.totals.votes.toLocaleString()} ratings · ${d.totals.countries} countr${d.totals.countries === 1 ? "y" : "ies"}`;
  show(location.hash === "#judges" ? "judges" : "from");
})();
