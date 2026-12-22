// The verdict component: pick how to respond, then respond. Two taps.
import { api, store, toast, strangerFrom, MSG_ERRORS } from "./api.js";
import { mascotSVG } from "./mascot.js";
import { scaleLabel, ALL_REACTS } from "./shared.js";

const h = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/** Mounts a judging card for `c` = { id, body, sensitive } into `root`.
 *  onDone({ kind, needs }) fires after the verdict is saved (or skipped). */
export function mountJudge(root, c, onDone) {
  root.innerHTML = "";
  const el = h(`
  <div>
    <div class="card confession">${esc(c.body)}</div>
    <div class="confession-meta"><span class="small">${strangerFrom(c.country)} confessed</span><button class="linkish" data-report>report</button></div>
    <div class="ask">${c.sensitive ? "This one isn't for rating." : "How do you want to respond?"}</div>
    <div class="choices">
      ${c.sensitive ? "" : `
      <button class="choice" data-k="rate">rate it<small>saint ↔ evil</small></button>
      <button class="choice" data-k="judge">judge it<small>forgive or not</small></button>`}
      <button class="choice" data-k="react">${c.sensitive ? "support" : "react"}<small>${c.sensitive ? "say something kind" : "one tap"}</small></button>
      <button class="choice" data-k="skip">say nothing<small>next stranger</small></button>
      ${c.allowMessages && !c.sensitive ? `<button class="choice" data-k="message" style="grid-column:1/-1">message them<small>they said strangers can text them · anonymous</small></button>` : ""}
    </div>
    <div class="panel-slot"></div>
  </div>`);
  root.appendChild(el);
  const slot = el.querySelector(".panel-slot");
  let busy = false;

  async function send(kind, val, label) {
    if (busy) return; busy = true;
    const { ok, status, data } = await api("/api/verdict", { method: "POST", body: { id: c.id, kind, val } });
    store.addSeen(c.id);
    if (!ok && status !== 409 && status !== 404) { busy = false; toast("Something went wrong. Try again."); return; }
    if (label) toast(label);
    onDone({ kind, needs: data.needs ?? 0 });
  }

  const panels = {
    message() {
      const p = h(`
      <div class="card panel msg-box">
        <textarea maxlength="300" placeholder="ask them something, or tell them something…" aria-label="Message to the confessor"></textarea>
        <div class="row"><span class="small">anonymous</span><span class="count">0 / 280</span></div>
        <div class="error hidden"></div>
        <button class="btn yellow block" style="margin-top:12px" disabled>Send anonymously</button>
        <p class="small center" style="margin:10px 0 0">Replies land in your inbox. You can still rate them after.</p>
      </div>`);
      const ta = p.querySelector("textarea"), btn = p.querySelector("button"), cnt = p.querySelector(".count"), err = p.querySelector(".error");
      ta.addEventListener("input", () => { const n = ta.value.trim().length; cnt.textContent = `${n} / 280`; btn.disabled = n < 2 || n > 280; });
      btn.onclick = async () => {
        btn.disabled = true; err.classList.add("hidden");
        const { ok, data } = await api("/api/threads", { method: "POST", body: { id: c.id, text: ta.value } });
        if (ok && data.status === "ok") {
          toast("Sent. Check your inbox for replies.", 2200);
          document.getElementById("inbox-link")?.classList.remove("hidden");
          el.querySelector('[data-k="message"]').outerHTML = `<div class="small center" style="grid-column:1/-1;padding:8px">message sent ✓ — now give your verdict</div>`;
          slot.innerHTML = "";
          return;
        }
        err.textContent = data.status === "blocked" ? "Nothing sexual involving minors. It wasn't sent."
          : MSG_ERRORS[data.error] || "Couldn't send. Try again.";
        err.classList.remove("hidden"); btn.disabled = false;
      };
      setTimeout(() => ta.focus(), 50);
      return p;
    },
    rate() {
      const p = h(`
      <div class="card panel dial-wrap">
        <div class="mascot">${mascotSVG(0)}</div>
        <div class="dial-label">neutral</div>
        <input class="dial" type="range" min="-5" max="5" step="1" value="0" aria-label="saint to evil">
        <div class="dial-ends"><span class="s">saint</span><span class="dial-num">0</span><span class="e">evil</span></div>
        <button class="btn yellow block" style="margin-top:12px">That's my verdict</button>
      </div>`);
      const range = p.querySelector("input"), m = p.querySelector(".mascot"), lbl = p.querySelector(".dial-label"), num = p.querySelector(".dial-num");
      range.addEventListener("input", () => {
        const v = Number(range.value);
        m.innerHTML = mascotSVG(v);
        m.firstElementChild.style.transform = `rotate(${v * 2}deg)`;
        lbl.textContent = scaleLabel(v);
        num.textContent = v > 0 ? "+" + v : String(v);
      });
      p.querySelector("button").onclick = () => send("rate", Number(range.value), `${scaleLabel(Number(range.value))} · counted`);
      return p;
    },
    judge() {
      const p = h(`<div class="panel mercy">
        <button class="btn yellow" data-v="forgive">I forgive you</button>
        <button class="btn red" data-v="condemn">I don't</button></div>`);
      p.querySelectorAll("button").forEach((b) => (b.onclick = () => send("judge", b.dataset.v, b.dataset.v === "forgive" ? "forgiven" : "not forgiven")));
      return p;
    },
    react() {
      const set = ALL_REACTS;
      const p = h(`<div class="panel reacts">${Object.entries(set).map(([k, v]) => `<button class="btn" data-v="${k}">${v}</button>`).join("")}</div>`);
      p.querySelectorAll("button").forEach((b) => (b.onclick = () => send("react", b.dataset.v, `“${set[b.dataset.v]}” sent`)));
      return p;
    },
  };

  el.querySelectorAll(".choice").forEach((btn) => {
    btn.onclick = () => {
      const k = btn.dataset.k;
      if (k === "skip") return send("skip", null, null);
      el.querySelectorAll(".choice").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      slot.innerHTML = "";
      slot.appendChild(panels[k]());
      slot.scrollIntoView({ behavior: "smooth", block: "nearest" });
    };
  });

  el.querySelector("[data-report]").onclick = async () => {
    if (!confirm("Report this confession? It will be hidden if others report it too.")) return;
    await api("/api/report", { method: "POST", body: { id: c.id, reason: "user" } });
    store.addSeen(c.id);
    toast("Reported. Thanks.");
    onDone({ kind: "report", needs: null });
  };
}
