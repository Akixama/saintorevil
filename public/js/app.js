import { api, store, toast, boothUrl, liveCounter, mountHeader, xButton } from "./api.js";
import { scaleLabel } from "./shared.js";
import { mascotSVG } from "./mascot.js";
import { mountJudge } from "./judge.js";

const $ = (id) => document.getElementById(id);
const VIEWS = ["confess", "vanish", "judge", "done", "blocked"];
const show = (v) => { VIEWS.forEach((x) => $("v-" + x).classList.toggle("hidden", x !== v)); window.scrollTo(0, 0); };

const ERRORS = {
  too_short: "Say a little more than that.",
  too_long: "Keep it under 280 characters.",
  no_links: "No links allowed. Not even disguised ones.",
  no_contact: "No phone numbers, emails or @handles.",
  rate_limited: "One confession an hour. The booth needs a breather.",
  closed: "The booth is closed for a bit. Come back soon.",
  unavailable: "The booth couldn't check that right now. Try again in a minute.",
  turnstile: "Couldn't verify you're human. Refresh and try again.",
};

let stats = null, pending = null, gate = 3, turnstileId = null;

// ---------- header + hero ----------
mountHeader();
const hero = $("hero-mascot");
let t0 = performance.now();
(function wobble(t) {
  if (!$("v-confess").classList.contains("hidden")) hero.innerHTML = mascotSVG(Math.sin((t - t0) / 1100) * 5, 112);
  setTimeout(() => requestAnimationFrame(wobble), 90);
})(t0);

api("/api/stats").then(({ ok, data: s }) => {
  if (!ok) return;
  stats = s;
  gate = s.gate;
  if (!s.intakeOpen) { $("confess-btn").disabled = true; err("closed"); }
  if (s.turnstileSiteKey) loadTurnstile(s.turnstileSiteKey);
});
setInterval(() => liveCounter($("live")), 30000);

// self-rating
const selfIn = $("self");
function paintSelf() {
  const v = Number(selfIn.value);
  $("self-mascot").innerHTML = mascotSVG(v, 64);
  $("self-mascot").firstElementChild.style.transform = `rotate(${v * 2}deg)`;
  $("self-label").textContent = `${scaleLabel(v)} (${v > 0 ? "+" + v : v})`;
}
selfIn.addEventListener("input", paintSelf);
paintSelf();

function loadTurnstile(key) {
  const s = document.createElement("script");
  s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  s.onload = () => { turnstileId = window.turnstile.render("#turnstile", { sitekey: key, size: "flexible", appearance: "interaction-only" }); };
  document.head.appendChild(s);
}

// ---------- my booths ----------
function renderMyBooths() {
  const b = store.booths();
  const box = $("my-booths");
  if (!b.length) return box.classList.add("hidden");
  box.classList.remove("hidden");
  box.innerHTML = `<div class="label center">YOUR CONFESSIONS</div><div class="center" style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center">${
    b.map((x, i) => `<a class="chip-link" href="/b/${x.id}#k=${x.token}">booth #${b.length - i}</a>`).join("")}</div>`;
}
renderMyBooths();

// ---------- confess ----------
const text = $("text"), btn = $("confess-btn"), count = $("count"), adult = $("adult");
function validate() {
  const n = text.value.trim().length;
  count.textContent = `${n} / 280`;
  count.classList.toggle("over", n > 280);
  btn.disabled = !(n >= 2 && n <= 280 && adult.checked && (!stats || stats.intakeOpen));
}
text.addEventListener("input", validate);
adult.addEventListener("change", validate);
function err(code) { const e = $("confess-error"); e.textContent = ERRORS[code] || "Something went wrong. Try again."; e.classList.remove("hidden"); }

function vanish(str) {
  const box = $("vanish-text");
  box.innerHTML = "";
  [...str].forEach((ch, i) => {
    const s = document.createElement("span");
    s.textContent = ch;
    s.style.animationDelay = `${(i / str.length) * 600 + Math.random() * 250}ms`;
    s.style.setProperty("--r", `${(Math.random() - 0.5) * 30}deg`);
    box.appendChild(s);
  });
  return new Promise((r) => setTimeout(r, 1300));
}

btn.addEventListener("click", async () => {
  $("confess-error").classList.add("hidden");
  const body = text.value.trim();
  btn.disabled = true;
  const turnstile = turnstileId !== null ? window.turnstile.getResponse(turnstileId) : undefined;
  show("vanish");
  const [res] = await Promise.all([api("/api/confess", { method: "POST", body: { text: body, turnstile, selfRating: Number(selfIn.value), allowMessages: $("allow-msgs").checked } }), vanish(body)]);
  if (turnstileId !== null) window.turnstile.reset(turnstileId);
  const d = res.data;

  if (!res.ok) { show("confess"); err(d.error); validate(); return; }
  if (d.status === "blocked") { text.value = ""; validate(); return show("blocked"); }

  text.value = ""; validate();
  store.addBooth(d.publicId, d.ownerToken);
  pending = { id: d.publicId, token: d.ownerToken };
  if (d.needs > 0) startJudging(d.needs);
  else showDone();
});

$("blocked-back").onclick = () => { show("confess"); text.focus(); };

// ---------- judging ----------
let needsLeft = 0, judged = 0;
function renderGate() {
  const g = $("gatebar");
  if (pending && needsLeft > 0) {
    const done = gate - needsLeft;
    g.innerHTML = `<span>Judge <b>${needsLeft}</b> more stranger${needsLeft === 1 ? "" : "s"} to unlock your booth</span>
      <span class="dots">${Array.from({ length: gate }, (_, i) => `<i class="${i < done ? "on" : ""}"></i>`).join("")}</span>`;
  } else {
    g.innerHTML = `<span>${judged ? `You've judged <b>${judged}</b> stranger${judged === 1 ? "" : "s"}` : "Judging strangers"}</span><a class="chip-link" href="/">confess →</a>`;
  }
}

async function nextOne() {
  const { ok, data } = await api("/api/next?seen=" + store.seen().join(","));
  if (!ok) { toast("Couldn't load. Retrying…"); return setTimeout(nextOne, 2000); }
  if (data.empty) {
    if (pending) return showDone();
    $("judge-root").innerHTML = `<div class="card center"><h2>You've heard everyone.</h2><p>No strangers left to judge right now. Come back in a bit, or confess something yourself.</p><a class="btn yellow" href="/">Confess</a></div>`;
    return;
  }
  if (pending) needsLeft = data.needs;
  renderGate();
  mountJudge($("judge-root"), data, ({ kind, needs }) => {
    if (kind !== "report") judged++;
    if (pending && needs !== null) {
      needsLeft = needs;
      if (needs <= 0) return setTimeout(showDone, 700);
    }
    setTimeout(nextOne, kind === "skip" ? 0 : 600);
  });
}

function startJudging(needs) {
  needsLeft = needs ?? 0;
  renderGate();
  show("judge");
  nextOne();
}
$("just-judge").onclick = () => { pending = null; startJudging(0); history.replaceState(null, "", "/?judge"); };
$("keep-judging").onclick = () => { pending = null; startJudging(0); };

function showDone() {
  const url = boothUrl(pending.id, pending.token);
  $("done-mascot").innerHTML = mascotSVG(0, 140);
  $("booth-link").value = url;
  $("go-booth").href = url;
  // public link only: the #k= owner key never goes in a tweet
  $("x-share").innerHTML = xButton("I just confessed something anonymously. strangers decide if I'm a saint or evil. judge me",
    `${location.origin}/b/${pending.id}`, "Tell X you confessed");
  $("x-share").firstElementChild.classList.add("block");
  show("done");
  renderMyBooths();
}
$("copy-link").onclick = async () => {
  try { await navigator.clipboard.writeText($("booth-link").value); toast("Copied"); }
  catch { $("booth-link").select(); }
};

// deep links: /?judge  or  /?resume=<id> (finish the gate for a pending confession)
const q = new URLSearchParams(location.search);
if (q.has("resume")) {
  const id = q.get("resume"), token = store.tokenFor(id);
  if (token) { pending = { id, token }; startJudging(gate); }
} else if (q.has("judge")) startJudging(0);
