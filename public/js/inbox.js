import { api, store, toast, countryName, MSG_ERRORS, mountHeader } from "./api.js";
import { mascotSVG } from "./mascot.js";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
mountHeader();

const where = (c) => (countryName(c) ? `a stranger in ${countryName(c)}` : "a stranger");
function ago(t) {
  const s = Math.max(1, Math.round((Date.now() - t) / 1000));
  if (s < 60) return "now"; if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`; return `${Math.round(s / 86400)}d`;
}

let timer = null, threads = [];

async function loadList() {
  const { ok, data } = await api("/api/inbox", { method: "POST", body: { booths: store.booths() } });
  if (!ok) return;
  threads = data.threads;
  if (location.hash.startsWith("#t=")) return;            // a chat is open
  if (!threads.length) {
    $("#root").innerHTML = `<div class="card center" style="margin-top:30px"><div class="big-mascot">${mascotSVG(-2, 110)}</div>
      <h2>Nothing here yet.</h2><p>When you confess, you can let strangers message you. When you judge, you can message confessors who allow it.</p>
      <a class="btn yellow" href="/">Confess something</a></div>`;
    return;
  }
  $("#root").innerHTML = `<h2 style="margin:6px 0 14px">Inbox</h2><div class="thread-list">${threads.map((t) => `
    <button class="card thread ${t.unread && !t.blocked ? "unread" : ""}" data-id="${t.id}">
      <div class="who"><span>${t.side === "owner" ? `<b>${esc(where(t.otherCountry))}</b> · about your confession` : `you → <b>${esc(where(t.otherCountry))}</b>`}</span>
        <span>${t.blocked ? "closed" : ago(t.lastAt)}${t.unread && !t.blocked ? ` · <b style="color:var(--red)">${t.unread} new</b>` : ""}</span></div>
      <div class="last">${esc(t.last)}</div>
      <div class="re">re: “${esc(t.confession)}”</div>
    </button>`).join("")}</div>`;
  document.querySelectorAll(".thread").forEach((b) => (b.onclick = () => { location.hash = "t=" + b.dataset.id; }));
}

function tokenFor(t) {
  return t && t.side === "owner" ? store.tokenFor(t.publicId) : null;
}

async function openChat(id) {
  clearInterval(timer);
  if (!threads.length) await loadList();
  const meta = threads.find((t) => t.id === id);
  const token = tokenFor(meta);
  let lastCount = -1;

  async function pull(first) {
    const { ok, data } = await api(`/api/threads/${id}`, { token });
    if (!ok) { $("#root").innerHTML = `<div class="card center"><h2>Conversation not found.</h2><a class="btn" href="/inbox">Back</a></div>`; clearInterval(timer); return; }
    if (first) render(data);
    else if (data.messages.length !== lastCount || data.blocked) renderMessages(data);
    lastCount = data.messages.length;
  }

  function renderMessages(d) {
    const chat = $("#chat");
    const atBottom = window.innerHeight + window.scrollY >= document.body.scrollHeight - 80;
    chat.innerHTML = d.messages.map((m, i) => `<div class="bubble ${m.mine ? "mine" : "theirs"}" ${lastCount >= 0 && i < lastCount ? 'style="animation:none"' : ""}>${esc(m.body)}<time>${ago(m.at)}</time></div>`).join("");
    if (d.blocked) { $("#composer")?.remove(); $("#closed").classList.remove("hidden"); }
    if (atBottom || lastCount < 0) window.scrollTo(0, document.body.scrollHeight);
  }

  function render(d) {
    const other = where(d.otherCountry);
    $("#root").innerHTML = `
      <div class="row" style="margin:4px 0 12px"><a class="chip-link" href="/inbox">← inbox</a>
        ${d.blocked ? "" : `<button class="linkish" id="block">block & close</button>`}</div>
      <div class="card" style="padding:14px 18px">
        <div class="small">${d.side === "owner" ? `You're talking to <b>${esc(other)}</b> about your confession:` : `You're talking to <b>${esc(other)}</b>, who confessed:`}</div>
        <div style="font:500 18px Lora,serif;margin-top:4px">“${esc(d.confession)}”</div>
      </div>
      <div class="chat" id="chat"></div>
      <div class="card center hidden" id="closed" style="padding:12px"><span class="small">This conversation is closed. Nobody can send more messages.</span></div>
      ${d.blocked ? "" : `<div class="composer" id="composer">
        <textarea id="msg" rows="1" maxlength="300" placeholder="say something…" aria-label="Message"></textarea>
        <button class="btn yellow" id="send" disabled>Send</button></div>
        <div class="error hidden" id="msg-err"></div>
        <p class="small center">Anonymous.</p>`}`;
    renderMessages(d);
    if (!d.blocked) {
      const ta = $("#msg"), send = $("#send");
      ta.addEventListener("input", () => {
        ta.style.height = "auto"; ta.style.height = Math.min(140, ta.scrollHeight) + "px";
        const n = ta.value.trim().length; send.disabled = n < 2 || n > 280;
      });
      ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (!send.disabled) send.click(); } });
      send.onclick = async () => {
        send.disabled = true; $("#msg-err").classList.add("hidden");
        const { ok, data } = await api(`/api/threads/${id}`, { method: "POST", token, body: { text: ta.value } });
        if (ok && data.status === "ok") { ta.value = ""; ta.style.height = "auto"; await pull(false); window.scrollTo(0, document.body.scrollHeight); return; }
        const e = $("#msg-err");
        e.textContent = data.status === "blocked" ? "Nothing sexual involving minors. It wasn't sent."
          : MSG_ERRORS[data.error] || "Couldn't send. Try again.";
        e.classList.remove("hidden"); send.disabled = false;
      };
      $("#block").onclick = async () => {
        if (!confirm("Close this conversation for both of you? Nobody will be able to send more messages.")) return;
        await api(`/api/threads/${id}/block`, { method: "POST", token });
        toast("Closed"); pull(false);
      };
    }
  }

  await pull(true);
  timer = setInterval(() => document.visibilityState === "visible" && pull(false), 4000);
}

async function route() {
  const m = location.hash.match(/^#t=([A-Za-z0-9]{12})$/);
  if (m) openChat(m[1]);
  else { clearInterval(timer); await loadList(); timer = setInterval(() => document.visibilityState === "visible" && loadList(), 10000); }
}
window.addEventListener("hashchange", route);
route();
