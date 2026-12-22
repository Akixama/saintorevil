import { api, store, toast, mountHeader, strangerFrom, splitBar, xButton } from "./api.js";
import { mascotSVG } from "./mascot.js";
import { mountJudge } from "./judge.js";
import { ALL_REACTS, fmtScore, scaleLabel } from "./shared.js";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const id = location.pathname.split("/")[2];

// owner token: from the #k= fragment (never sent to the server in the URL), else from this browser
const frag = new URLSearchParams(location.hash.slice(1));
let token = frag.get("k") || store.tokenFor(id);
if (frag.get("k")) { store.addBooth(id, frag.get("k")); history.replaceState(null, "", location.pathname); }

mountHeader();

const regionName = (() => { try { const d = new Intl.DisplayNames(["en"], { type: "region" }); return (c) => (c ? d.of(c) : null); } catch { return (c) => c; } })();
const flag = (c) => (c && /^[A-Z]{2}$/.test(c) ? String.fromCodePoint(...[...c].map((ch) => 0x1f1a5 + ch.charCodeAt(0))) : "");
function ago(t) {
  const s = Math.max(1, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s}s ago`; if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`; return `${Math.round(s / 86400)}d ago`;
}
function describe(v, owner) {
  const you = owner ? "you" : "them";
  const who = v.country && v.country !== "XX" && v.country !== "T1" ? `a stranger in ${esc(regionName(v.country))}` : "a stranger";
  if (v.kind === "rate") { const n = Number(v.val); return `${who} rated ${you} <b>${n > 0 ? "+" + n : n}</b> · ${scaleLabel(n)}`; }
  if (v.kind === "judge") return v.val === "forgive" ? `${who} <b>forgave ${you}</b>` : `${who} <b>did not forgive ${you}</b>`;
  if (v.kind === "react") return `${who} said <b>“${esc(ALL_REACTS[v.val] || v.val)}”</b>`;
  return who;
}

let lastSig = "", judgeMounted = false, shown = 0;

function countUp() {
  const el = document.querySelector(".count-up");
  if (!el) return;
  const to = Number(el.dataset.to), from = shown;
  if (to === from) return;
  const t0 = performance.now(), dur = Math.min(1200, 300 + Math.abs(to - from) * 40);
  const step = (t) => {
    const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    const v = Math.round(from + (to - from) * e);
    el.textContent = v.toLocaleString();
    if (k < 1) requestAnimationFrame(step); else shown = to;
  };
  requestAnimationFrame(step);
  el.animate([{ transform: "scale(1)" }, { transform: "scale(1.08)" }, { transform: "scale(1)" }], { duration: 450, delay: dur - 200, easing: "ease-out" });
}

function render(d) {
  const sig = JSON.stringify([d.responders, d.recent[0]?.at, d.showBody, d.status, d.needs, d.allowMessages, d.threads]);
  if (sig === lastSig) return; lastSig = sig;
  const judged = d.judge.forgive + d.judge.condemn;
  const reacts = Object.entries(d.reacts).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const maxH = Math.max(1, ...d.rate.hist);
  const histColors = ["#FFF1C2", "#FFEBAA", "#FFE592", "#FFE08A", "#FFDB95", "#FFD9A0", "#FFC28F", "#FFA97E", "#FF8B6A", "#F2604A", "#E2382B"];

  const blocks = [];

  if (d.isOwner && d.status === "pending") {
    blocks.push(`<div class="card" style="background:var(--gold-soft)"><h2>Not live yet</h2>
      <p>Judge <b>${d.needs}</b> more stranger${d.needs === 1 ? "" : "s"} and your confession goes into the booth.</p>
      <a class="btn yellow block" href="/?resume=${d.id}">Finish judging</a></div>`);
  }
  if (d.status === "quarantined") {
    blocks.push(`<div class="card" style="background:var(--red-soft)"><h2>Under review</h2><p>Strangers reported this confession, so it's out of the booth while it's checked.</p></div>`);
  }

  if (d.body) {
    blocks.push(`<div class="card confession" style="min-height:0">${esc(d.body)}</div>`);
  }

  // headline number
  const head = d.isOwner
    ? `<div class="booth-head"><span class="small">you have been judged by</span><span class="n count-up" data-to="${d.responders}">${shown.toLocaleString()}</span><span class="small">stranger${d.responders === 1 ? "" : "s"}</span></div>`
    : `<div class="booth-head"><span class="n count-up" data-to="${d.responders}">${shown.toLocaleString()}</span><span class="small">stranger${d.responders === 1 ? " has" : "s have"} judged this confession<br>${strangerFrom(d.country)} wrote it</span></div>`;
  blocks.unshift(head);

  if (d.selfRating !== null && d.selfRating !== undefined) {
    const sv = d.selfRating, who = d.isOwner ? "You" : "They";
    let gap = "";
    if (d.rate.count) {
      const diff = d.rate.avg - sv;
      gap = Math.abs(diff) < 1 ? (d.isOwner ? "You know yourself." : "They know themselves.")
        : diff < 0 ? (d.isOwner ? "Strangers think you're better than you think." : "Strangers think they're better than they think.")
        : (d.isOwner ? "Strangers think you're worse than you think." : "Strangers think they're worse than they think.");
    }
    blocks.push(`<div class="card"><div class="label">${who.toUpperCase()} VS THE STRANGERS</div>
      <div class="compare">
        <div class="side"><div class="mascot">${mascotSVG(sv)}</div><div class="v">${sv > 0 ? "+" + sv : sv}</div><div class="l">${who.toLowerCase()} said</div></div>
        <div class="vs">vs</div>
        <div class="side"><div class="mascot">${mascotSVG(d.rate.count ? d.rate.avg : 0)}</div><div class="v">${d.rate.count ? fmtScore(d.rate.avg) : "?"}</div><div class="l">strangers said</div></div>
      </div>${gap ? `<div class="gap-line">${gap}</div>` : `<div class="small center" style="margin-top:8px">waiting for strangers to rate</div>`}</div>`);
  }

  if (d.rate.count) {
    const pct = d.moreEvilThan;
    const cmp = pct === null ? "" : pct >= 50 ? `more evil than <b>${pct}%</b> of confessions` : `more saintly than <b>${100 - pct}%</b> of confessions`;
    blocks.push(`<div class="card">
      <div class="label">THE RATING · ${d.rate.count.toLocaleString()} VOTE${d.rate.count === 1 ? "" : "S"}</div>
      <div class="score"><div class="mascot">${mascotSVG(d.rate.avg)}</div>
        <div><div class="num">${fmtScore(d.rate.avg)}</div><div class="lbl">${esc(d.rate.label)}</div>${cmp ? `<div class="small">${cmp}</div>` : ""}</div></div>
      ${splitBar(d.rate.split)}
      <div class="hist">${d.rate.hist.map((n, i) => `<div title="${i - 5}: ${n}" style="height:${Math.max(4, (n / maxH) * 100)}%;background:${histColors[i]}"></div>`).join("")}</div>
      <div class="hist-ends"><span style="color:var(--yellow-2)">saint</span><span style="color:var(--red)">evil</span></div></div>`);
  }
  if (judged) {
    const f = Math.round((d.judge.forgive / judged) * 100);
    blocks.push(`<div class="card"><div class="label">MERCY · ${judged.toLocaleString()} VERDICT${judged === 1 ? "" : "S"}</div>
      <div class="row"><b style="font:700 28px Fredoka">${f}% forgave ${d.isOwner ? "you" : "them"}</b><span class="small">${100 - f}% didn't</span></div>
      <div class="bar"><div style="width:${f}%"></div></div></div>`);
  }
  if (reacts.length) {
    blocks.push(`<div class="card"><div class="label">WHAT STRANGERS SAID</div><div class="react-list">${
      reacts.map(([k, n]) => `<span>“${esc(ALL_REACTS[k] || k)}” · ${n}</span>`).join("")}</div></div>`);
  }
  if (!d.responders && d.status === "live" && (d.isOwner || !d.body)) {
    blocks.push(`<div class="card center"><p style="margin:0">No verdicts yet. Strangers are on their way.</p></div>`);
  }
  if (d.recent.length) {
    blocks.push(`<div class="card"><div class="label">LIVE</div><ul class="ticker">${
      d.recent.map((v) => `<li><span>${describe(v, d.isOwner)}</span><time>${ago(v.at)}</time></li>`).join("")}</ul></div>`);
  }
  if (d.skips) blocks.push(`<p class="small center">${d.skips.toLocaleString()} stranger${d.skips === 1 ? "" : "s"} read it and said nothing.</p>`);

  if (d.isOwner) {
    blocks.push(`<div class="card">
      <div class="toggle"><div><b>Show my confession publicly</b><div class="small">On your share card and to anyone with the link. Off = a mystery. Mysteries get more clicks.</div></div>
        <label class="switch"><input type="checkbox" id="vis" ${d.showBody ? "checked" : ""}><span></span></label></div>
      ${`<div class="toggle" style="margin-top:16px"><div><b>Let strangers message me</b><div class="small">${d.threads?.n ? `${d.threads.n} conversation${d.threads.n === 1 ? "" : "s"}${d.threads.u ? ` · <b style="color:var(--red)">${d.threads.u} new</b>` : ""} · <a href="/inbox">open inbox</a>` : "Anonymous, text only. You can block anyone."}</div></div>
        <label class="switch"><input type="checkbox" id="msgs" ${d.allowMessages ? "checked" : ""}><span></span></label></div>`}</div>
      <div class="actions" style="margin-top:16px">
        ${xButton(d.rate.count
          ? `I confessed something anonymously and ${d.responders} strangers judged me. They said I'm ${fmtScore(d.rate.avg)}, "${d.rate.label}". saint or evil?`
          : "I confessed something anonymously. strangers decide if I'm a saint or evil. you decide too", `${location.origin}/b/${d.id}`)}
        <button class="btn yellow" id="share">Share my verdict</button>
        <a class="btn" href="/og/${d.id}.png?v=${Date.now()}" target="_blank" rel="noopener">See my card</a></div>
      <p class="center" style="margin-top:16px"><a class="chip-link" href="/me">my dashboard →</a></p>
      <p class="center small" style="margin-top:10px">Disappears on ${new Date(d.expiresAt).toLocaleDateString(undefined, { month: "long", day: "numeric" })}.
        <button class="linkish" id="del">Delete it forever now</button></p>`);
  } else {
    blocks.splice(1, 0, `<div id="judge-here"></div>`);
    blocks.push(`<div class="center" style="margin-top:18px"><a class="btn yellow block" href="/">Confess something yourself</a>
      <p class="small">Anonymous. Strangers decide if you're a saint or evil.</p>
      <div style="margin-top:12px">${xButton(d.rate.count
        ? `a stranger confessed something and ${d.rate.split ? d.rate.split.evil + "% of people said evil" : "people are judging"}. saint or evil? you decide`
        : "a stranger confessed something. saint or evil? you decide", `${location.origin}/b/${d.id}`)}</div></div>`);
  }

  // keep an open judging card intact across polls
  const keep = judgeMounted ? $("#judge-here") : null;
  $("#root").innerHTML = blocks.join("");
  if (keep) $("#judge-here").replaceWith(keep);
  wire(d);
  countUp();
  requestAnimationFrame(() => setTimeout(() => document.body.classList.add("settled"), 600));
}

function wire(d) {
  if (d.isOwner) {
    $("#vis").onchange = async (e) => {
      const r = await api(`/api/booth/${id}/visibility`, { method: "POST", token, body: { show: e.target.checked } });
      toast(r.ok ? (e.target.checked ? "Your confession is visible" : "Your confession is hidden") : "Couldn't save");
      lastSig = ""; refresh();
    };
    if ($("#msgs")) $("#msgs").onchange = async (e) => {
      const r = await api(`/api/booth/${id}/messages`, { method: "POST", token, body: { allow: e.target.checked } });
      toast(r.ok ? (e.target.checked ? "Strangers can message you" : "Messages are off") : "Couldn't save");
      lastSig = ""; refresh();
    };
    $("#share").onclick = async () => {
      const url = `${location.origin}/b/${id}`;
      const text = d.responders ? `I confessed to ${d.responders} strangers. This is what they think of me.` : "I confessed. Saint or evil? You decide.";
      if (navigator.share) { try { await navigator.share({ title: "Saint or Evil", text, url }); return; } catch {} }
      try { await navigator.clipboard.writeText(`${text} ${url}`); toast("Link copied. Go post it."); } catch { prompt("Copy this:", url); }
    };
    $("#del").onclick = async () => {
      if (!confirm("Delete your confession and every verdict on it? This can't be undone.")) return;
      const r = await api(`/api/booth/${id}`, { method: "DELETE", token });
      if (r.ok) { store.removeBooth(id); location.href = "/"; } else toast("Couldn't delete. Try again.");
    };
  } else if (d.body && d.status === "live" && !judgeMounted && !store.seen().includes(id)) {
    judgeMounted = true;
    mountJudge($("#judge-here"), { id: d.id, body: d.body, sensitive: d.sensitive, country: d.country, allowMessages: d.allowMessages }, () => {
      $("#judge-here").innerHTML = `<div class="card center"><b>Your verdict is in.</b></div>`;
      lastSig = ""; refresh();
    });
    // the confession is already shown inside the judging card
    document.querySelector("#root > .confession")?.remove();
  }
}

async function refresh() {
  const { ok, status, data } = await api(`/api/booth/${id}`, { token });
  if (!ok) {
    if (status === 404) { $("#root").innerHTML = `<div class="card center" style="margin-top:40px"><h2>This booth is empty.</h2><p>It was deleted, expired, or never existed.</p><a class="btn yellow" href="/">Confess something</a></div>`; return false; }
    return true;
  }
  if (!data.isOwner && token) { token = null; } // stale token
  render(data);
  return true;
}

refresh().then((alive) => {
  if (!alive) return;
  setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 6000);
});
