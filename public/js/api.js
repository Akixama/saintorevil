import { mascotSVG } from "./mascot.js";

export async function api(path, { method = "GET", body, token } = {}) {
  const headers = {};
  if (body) headers["content-type"] = "application/json";
  if (token) headers["x-owner-token"] = token;
  const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined, credentials: "same-origin" });
  let data = {};
  try { data = await res.json(); } catch {}
  return { ok: res.ok, status: res.status, data };
}

const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

export const store = {
  booths: () => read("sor_booths", []),
  addBooth(id, token) { const b = store.booths().filter((x) => x.id !== id); b.unshift({ id, token, at: Date.now() }); write("sor_booths", b.slice(0, 20)); },
  removeBooth(id) { write("sor_booths", store.booths().filter((x) => x.id !== id)); },
  tokenFor: (id) => store.booths().find((x) => x.id === id)?.token || null,
  seen: () => read("sor_seen", []),
  addSeen(id) { const s = store.seen().filter((x) => x !== id); s.push(id); write("sor_seen", s.slice(-200)); },
};

export function toast(msg, ms = 1400) {
  const t = document.createElement("div");
  t.className = "toast"; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

export const boothUrl = (id, token) => `${location.origin}/b/${id}${token ? "#k=" + token : ""}`;

export async function liveCounter(el) {
  const { ok, data } = await api("/api/stats");
  if (ok && el) el.textContent = `${data.verdictsToday.toLocaleString()} verdict${data.verdictsToday === 1 ? "" : "s"} today`;
  return ok ? data : null;
}

/** Shows the inbox chip (with an unread badge) once this browser has any conversation. */
export async function inboxBadge(el, every = 15000) {
  if (!el) return;
  const tick = async () => {
    const { ok, data } = await api("/api/inbox", { method: "POST", body: { booths: store.booths() } });
    if (!ok) return;
    if (!data.threads.length) return el.classList.add("hidden");
    el.classList.remove("hidden");
    el.innerHTML = "inbox" + (data.unread ? `<span class="badge">${data.unread}</span>` : "");
  };
  await tick();
  setInterval(() => document.visibilityState === "visible" && tick(), every);
}

let _region = null;
export function countryName(code) {
  if (!code || code === "XX" || code === "T1") return null;
  try { _region ||= new Intl.DisplayNames(["en"], { type: "region" }); return _region.of(code); } catch { return code; }
}
export const strangerFrom = (code) => (countryName(code) ? `a stranger in ${countryName(code)}` : "a stranger");

export const MSG_ERRORS = {
  too_short: "Say something first.",
  too_long: "Keep it under 280 characters.",
  no_links: "No links in messages.",
  no_contact: "No phone numbers, emails, @handles or socials. Keep it in the booth.",
  rate_limited: "Slow down a little.",
  blocked: "This conversation was closed.",
  blocked_by_other: "They closed this conversation.",
  closed: "They aren't taking messages.",
  unavailable: "Couldn't check that message right now. Try again in a minute.",
};

/** Same header on every page: brand, live count, inbox (when you have chats), menu. */
export function mountHeader() {
  const el = document.getElementById("top");
  if (!el) return;
  const here = location.pathname;
  const link = (href, label) => `<a href="${href}"${here === href ? ' aria-current="page"' : ""}>${label}</a>`;
  el.innerHTML = `
    <a class="brand" href="/">${mascotSVG(0, 34)}<span>Saint or Evil</span></a>
    <div class="top-right">
      <span class="live" id="live">…</span>
      <a class="chip-link hidden" href="/inbox" id="inbox-link">inbox</a>
      <details class="menu"><summary class="chip-link">menu</summary>
        <nav>${link("/", "Confess")}${link("/?judge", "Judge strangers")}${link("/me", "My dashboard")}${link("/world", "Countries")}${link("/inbox", "Inbox")}${link("/about", "About")}</nav>
      </details>
    </div>`;
  const menu = el.querySelector(".menu");
  document.addEventListener("click", (e) => { if (!menu.contains(e.target)) menu.open = false; });
  liveCounter(document.getElementById("live"));
  inboxBadge(document.getElementById("inbox-link"));
}

/** Saint / neutral / evil bar. sp = { saint, neutral, evil } percentages. */
export function splitBar(sp, { legend = true } = {}) {
  if (!sp) return "";
  const seg = (cls, w) => (w > 0 ? `<div class="${cls}" style="width:${w}%"></div>` : "");
  return `<div class="split" role="img" aria-label="${sp.saint}% saint, ${sp.neutral}% neutral, ${sp.evil}% evil">${seg("s", sp.saint)}${seg("n", sp.neutral)}${seg("e", sp.evil)}</div>` +
    (legend ? `<div class="split-legend"><span class="s">${sp.saint}% saint</span><span class="n">${sp.neutral}% neutral</span><span class="e">${sp.evil}% evil</span></div>` : "");
}
export function miniBar(sp) {
  if (!sp) return "";
  return `<div class="mini">${sp.saint ? `<div class="s" style="width:${sp.saint}%"></div>` : ""}${sp.neutral ? `<div class="n" style="width:${sp.neutral}%"></div>` : ""}${sp.evil ? `<div class="e" style="width:${sp.evil}%"></div>` : ""}</div>`;
}

/** "Share on X" link. Opens X's post composer with the text and link filled in. */
const X_LOGO = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>`;
export function xButton(text, url, label = "Share on X") {
  const href = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
  return `<a class="btn x" href="${href}" target="_blank" rel="noopener">${X_LOGO}<span>${label}</span></a>`;
}
