import { moderate, moderateMessage } from "./moderate.js";
import { renderCard } from "./card.js";
import { me as meStats, world as worldStats, split } from "./stats.js";
import { ALL_REACTS, ID_RE, scaleLabel } from "../public/js/shared.js";

const DAY = 86400_000;
const RETENTION_DAYS = 30;

// ---------- helpers ----------
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });

const enc = new TextEncoder();
async function sha256(s) {
  const buf = await crypto.subtle.digest("SHA-256", enc.encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const B62 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
function randomId(n) {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return [...bytes].map((b) => B62[b % 62]).join("");
}
function cookie(req, name) {
  const m = (req.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? m[1] : null;
}

/** Anonymous browser identity. Returns { bid (hashed), setCookie|null } */
async function identity(req) {
  let raw = cookie(req, "sor_bid");
  let setCookie = null;
  if (!raw || !/^[A-Za-z0-9]{24}$/.test(raw)) {
    raw = randomId(24);
    setCookie = `sor_bid=${raw}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax; Secure`;
  }
  return { bid: await sha256("bid:" + raw), setCookie };
}

const ipHash = (req, env) => sha256("ip:" + (req.headers.get("cf-connecting-ip") || "local") + (env.IP_SALT || ""));
const country = (req) => (req.cf && req.cf.country) || null;
const gate = (env) => Math.max(0, parseInt(env.JUDGE_GATE || "3", 10));

async function readJson(req) {
  try { return await req.json(); } catch { return {}; }
}

async function intakeOpen(env) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key='intake_open'").first();
  return !row || row.value === "1";
}

async function verifyTurnstile(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return true;
  if (!token) return false;
  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
  const d = await r.json().catch(() => ({}));
  return !!d.success;
}

async function remainingNeeds(env, bid) {
  const row = await env.DB.prepare("SELECT MAX(needs) AS n FROM confessions WHERE author_bid=? AND status='pending'").bind(bid).first();
  return row?.n ?? 0;
}

// ---------- routes ----------
async function stats(env) {
  const since = Date.now() - DAY;
  const [v, c, open] = await Promise.all([
    env.DB.prepare("SELECT COUNT(*) AS n FROM verdicts WHERE at > ? AND kind != 'skip'").bind(since).first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM confessions WHERE status='live'").first(),
    intakeOpen(env),
  ]);
  return json({ verdictsToday: v.n, live: c.n, intakeOpen: open, gate: gate(env), turnstileSiteKey: env.TURNSTILE_SITE_KEY || "" });
}

async function confess(req, env, me) {
  if (!(await intakeOpen(env))) return json({ error: "closed" }, 503);
  const body = await readJson(req);
  const ip = req.headers.get("cf-connecting-ip");
  if (!(await verifyTurnstile(env, body.turnstile, ip))) return json({ error: "turnstile" }, 403);

  const ipKey = "confess:" + (await ipHash(req, env));
  const limit = parseInt(env.CONFESS_PER_HOUR || "1", 10);
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM ratelimit WHERE key=? AND at > ?").bind(ipKey, Date.now() - 3600_000).first();
  if (recent.n >= limit) return json({ error: "rate_limited" }, 429);

  const m = await moderate(env, body.text);
  if (m.outcome === "REJECT") return json({ error: m.reason }, 400);
  if (m.outcome === "UNAVAILABLE") return json({ error: "unavailable" }, 503);
  await env.DB.prepare("INSERT INTO ratelimit (key, at) VALUES (?, ?)").bind(ipKey, Date.now()).run();
  if (m.outcome === "BLOCK") return json({ status: "blocked" });

  const publicId = randomId(8);
  const ownerToken = randomId(32);
  const now = Date.now();
  const needs = gate(env);
  const self = Number(body.selfRating);
  const selfRating = Number.isInteger(self) && self >= -5 && self <= 5 ? self : null;
  const allowMsgs = body.allowMessages === true ? 1 : 0;
  await env.DB.prepare(
    `INSERT INTO confessions (public_id, owner_hash, author_bid, body, class, status, needs, country, created_at, expires_at, allow_msgs, self_rating)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(publicId, await sha256("owner:" + ownerToken), me.bid, m.text, m.outcome, needs > 0 ? "pending" : "live",
         needs, country(req), now, now + RETENTION_DAYS * DAY, allowMsgs, selfRating).run();

  return json({ status: "ok", publicId, ownerToken, needs, class: m.outcome });
}

async function next(req, env, me) {
  const url = new URL(req.url);
  const seen = new Set((url.searchParams.get("seen") || "").split(",").filter((s) => ID_RE.test(s)).slice(-200));
  const { results } = await env.DB.prepare(
    `SELECT public_id, body, class, country, allow_msgs FROM confessions c
     WHERE status='live' AND author_bid != ?1
       AND NOT EXISTS (SELECT 1 FROM verdicts v WHERE v.public_id=c.public_id AND v.bid=?1)
     ORDER BY total ASC LIMIT 60`
  ).bind(me.bid).all();
  const pool = results.filter((r) => !seen.has(r.public_id)).slice(0, 20);
  if (!pool.length) {
    // Nothing left to judge: don't hold the author's confession hostage.
    await env.DB.prepare("UPDATE confessions SET status='live', needs=0 WHERE author_bid=? AND status='pending'").bind(me.bid).run();
    return json({ empty: true, needs: 0 });
  }
  const pick = pool[Math.floor(Math.random() * pool.length)];
  return json({ id: pick.public_id, body: pick.body, sensitive: false, country: pick.country,
                allowMessages: !!pick.allow_msgs, needs: await remainingNeeds(env, me.bid) });
}

async function verdict(req, env, me) {
  const { id, kind, val } = await readJson(req);
  if (!ID_RE.test(id || "")) return json({ error: "bad_id" }, 400);
  const c = await env.DB.prepare("SELECT class, author_bid, status FROM confessions WHERE public_id=?").bind(id).first();
  if (!c || c.status !== "live") return json({ error: "gone" }, 404);
  if (c.author_bid === me.bid) return json({ error: "own" }, 400);

  let update, storedVal = null;
  if (kind === "rate") {
    const v = Number(val);
    if (!Number.isInteger(v) || v < -5 || v > 5) return json({ error: "bad_val" }, 400);
    storedVal = String(v);
    update = `rate_count=rate_count+1, rate_sum=rate_sum+${v}, hist=json_set(hist,'$[${v + 5}]',json_extract(hist,'$[${v + 5}]')+1)`;
  } else if (kind === "judge") {
    if (val !== "forgive" && val !== "condemn") return json({ error: "bad_val" }, 400);
    storedVal = val;
    update = val === "forgive" ? "forgive_count=forgive_count+1" : "condemn_count=condemn_count+1";
  } else if (kind === "react") {
    if (!Object.hasOwn(ALL_REACTS, val)) return json({ error: "bad_val" }, 400);
    storedVal = val;
    update = `reacts=json_set(reacts,'$.${val}',coalesce(json_extract(reacts,'$.${val}'),0)+1)`;
  } else if (kind === "skip") {
    update = "skip_count=skip_count+1";
  } else {
    return json({ error: "bad_kind" }, 400);
  }

  const ins = await env.DB.prepare(
    "INSERT INTO verdicts (public_id, bid, kind, val, country, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING"
  ).bind(id, me.bid, kind, storedVal, country(req), Date.now()).run();
  if (!ins.meta.changes) return json({ error: "already" }, 409);

  await env.DB.batch([
    env.DB.prepare(`UPDATE confessions SET total=total+1, ${update} WHERE public_id=?`).bind(id),
    env.DB.prepare("UPDATE confessions SET needs=needs-1 WHERE author_bid=? AND status='pending'").bind(me.bid),
    env.DB.prepare("UPDATE confessions SET status='live' WHERE author_bid=? AND status='pending' AND needs<=0").bind(me.bid),
  ]);
  return json({ ok: true, needs: await remainingNeeds(env, me.bid) });
}

export async function boothData(env, id, ownerToken) {
  if (!ID_RE.test(id || "")) return null;
  const c = await env.DB.prepare("SELECT * FROM confessions WHERE public_id=?").bind(id).first();
  if (!c) return null;
  const isOwner = !!ownerToken && (await sha256("owner:" + ownerToken)) === c.owner_hash;
  if (c.status === "quarantined" && !isOwner) return null;

  const responders = c.total - c.skip_count;
  const avg = c.rate_count ? c.rate_sum / c.rate_count : null;
  let moreEvilThan = null;
  if (avg !== null && c.rate_count >= 3) {
    const r = await env.DB.prepare(
      `SELECT SUM(CASE WHEN rate_sum*1.0/rate_count < ? THEN 1 ELSE 0 END) AS below, COUNT(*) AS n
       FROM confessions WHERE status='live' AND rate_count >= 3`
    ).bind(avg).first();
    if (r.n >= 5) moreEvilThan = Math.round((r.below / r.n) * 100);
  }
  const { results: recent } = await env.DB.prepare(
    "SELECT kind, val, country, at FROM verdicts WHERE public_id=? AND kind != 'skip' ORDER BY at DESC LIMIT 10"
  ).bind(id).all();

  return {
    id: c.public_id,
    isOwner,
    status: c.status,
    needs: c.needs,
    sensitive: false,
    showBody: !!c.show_body,
    body: isOwner || c.show_body ? c.body : null,
    responders,
    skips: c.skip_count,
    rate: { count: c.rate_count, avg, label: avg === null ? null : scaleLabel(avg), hist: JSON.parse(c.hist), split: split(c.hist) },
    judge: { forgive: c.forgive_count, condemn: c.condemn_count },
    reacts: JSON.parse(c.reacts),
    moreEvilThan,
    recent,
    createdAt: c.created_at,
    expiresAt: c.expires_at,
    country: c.country,
    allowMessages: !!c.allow_msgs,
    selfRating: c.self_rating,
    threads: isOwner ? (await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN blocked=0 THEN owner_unread ELSE 0 END),0) AS u FROM threads WHERE public_id=?").bind(id).first()) : null,
  };
}

async function booth(req, env, id) {
  const d = await boothData(env, id, req.headers.get("x-owner-token"));
  return d ? json(d) : json({ error: "not_found" }, 404);
}

async function ownerOnly(req, env, id) {
  const token = req.headers.get("x-owner-token");
  if (!token || !ID_RE.test(id)) return null;
  const c = await env.DB.prepare("SELECT owner_hash FROM confessions WHERE public_id=?").bind(id).first();
  return c && (await sha256("owner:" + token)) === c.owner_hash ? c : null;
}

async function setVisibility(req, env, id) {
  if (!(await ownerOnly(req, env, id))) return json({ error: "forbidden" }, 403);
  const { show } = await readJson(req);
  await env.DB.prepare("UPDATE confessions SET show_body=? WHERE public_id=?").bind(show ? 1 : 0, id).run();
  return json({ ok: true, showBody: !!show });
}

async function deleteConfession(req, env, id) {
  if (!(await ownerOnly(req, env, id))) return json({ error: "forbidden" }, 403);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM confessions WHERE public_id=?").bind(id),
    env.DB.prepare("DELETE FROM verdicts WHERE public_id=?").bind(id),
    env.DB.prepare("DELETE FROM reports WHERE public_id=?").bind(id),
    env.DB.prepare("DELETE FROM messages WHERE thread_id IN (SELECT id FROM threads WHERE public_id=?)").bind(id),
    env.DB.prepare("DELETE FROM threads WHERE public_id=?").bind(id),
  ]);
  return json({ ok: true });
}

async function report(req, env, me) {
  const { id, reason } = await readJson(req);
  if (!ID_RE.test(id || "")) return json({ error: "bad_id" }, 400);
  const ins = await env.DB.prepare("INSERT INTO reports (public_id, bid, reason, at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING")
    .bind(id, me.bid, String(reason || "").slice(0, 40), Date.now()).run();
  if (ins.meta.changes) {
    await env.DB.batch([
      env.DB.prepare("UPDATE confessions SET report_count=report_count+1 WHERE public_id=?").bind(id),
      env.DB.prepare("UPDATE confessions SET status='quarantined' WHERE public_id=? AND report_count>=2").bind(id),
    ]);
  }
  return json({ ok: true });
}

// ---------- messaging ----------
const TID_RE = /^[A-Za-z0-9]{12}$/;
const snippet = (s) => (s.length > 90 ? s.slice(0, 87) + "…" : s);

async function limited(env, key, max, windowMs) {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM ratelimit WHERE key=? AND at > ?").bind(key, Date.now() - windowMs).first();
  if (r.n >= max) return true;
  await env.DB.prepare("INSERT INTO ratelimit (key, at) VALUES (?, ?)").bind(key, Date.now()).run();
  return false;
}

function messageOutcome(req, m) {
  if (m.outcome === "REJECT") return json({ error: m.reason }, 400);
  if (m.outcome === "UNAVAILABLE") return json({ error: "unavailable" }, 503);
  if (m.outcome === "BLOCK") return json({ status: "blocked" });
  return null;
}

async function setMessages(req, env, id) {
  if (!(await ownerOnly(req, env, id))) return json({ error: "forbidden" }, 403);
  const { allow } = await readJson(req);
  await env.DB.prepare("UPDATE confessions SET allow_msgs=? WHERE public_id=?").bind(allow ? 1 : 0, id).run();
  return json({ ok: true, allowMessages: !!allow });
}

/** Stranger opens (or continues) a conversation with a confessor. */
async function startThread(req, env, me) {
  const { id, text } = await readJson(req);
  if (!ID_RE.test(id || "")) return json({ error: "bad_id" }, 400);
  const c = await env.DB.prepare("SELECT author_bid, allow_msgs, status FROM confessions WHERE public_id=?").bind(id).first();
  if (!c || c.status !== "live") return json({ error: "gone" }, 404);
  if (!c.allow_msgs) return json({ error: "closed" }, 403);
  if (c.author_bid === me.bid) return json({ error: "own" }, 400);

  let t = await env.DB.prepare("SELECT id, blocked FROM threads WHERE public_id=? AND stranger_bid=?").bind(id, me.bid).first();
  if (t?.blocked) return json({ error: "blocked_by_other" }, 403);
  if (!t && (await limited(env, "thread:" + me.bid, 10, 3600_000))) return json({ error: "rate_limited" }, 429);

  const m = await moderateMessage(env, text);
  const stop = messageOutcome(req, m);
  if (stop) return stop;

  const now = Date.now();
  if (!t) {
    t = { id: randomId(12) };
    await env.DB.prepare("INSERT INTO threads (id, public_id, stranger_bid, stranger_country, created_at, last_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(t.id, id, me.bid, country(req), now, now).run();
  }
  await env.DB.batch([
    env.DB.prepare("INSERT INTO messages (thread_id, from_owner, body, at) VALUES (?, 0, ?, ?)").bind(t.id, m.text, now),
    env.DB.prepare("UPDATE threads SET last_at=?, owner_unread=owner_unread+1 WHERE id=?").bind(now, t.id),
  ]);
  return json({ status: "ok", threadId: t.id });
}

/** Works out whether the caller is the confessor (owner token) or the stranger (cookie) in a thread. */
async function threadAuth(req, env, me, tid) {
  if (!TID_RE.test(tid)) return null;
  const t = await env.DB.prepare(
    `SELECT t.*, c.owner_hash, c.body AS cbody, c.country AS ccountry FROM threads t JOIN confessions c ON c.public_id=t.public_id WHERE t.id=?`
  ).bind(tid).first();
  if (!t) return null;
  const token = req.headers.get("x-owner-token");
  if (token && (await sha256("owner:" + token)) === t.owner_hash) return { t, owner: true };
  if (t.stranger_bid === me.bid) return { t, owner: false };
  return null;
}

async function readThread(req, env, me, tid) {
  const a = await threadAuth(req, env, me, tid);
  if (!a) return json({ error: "not_found" }, 404);
  const { results } = await env.DB.prepare("SELECT from_owner, body, at FROM messages WHERE thread_id=? ORDER BY at ASC LIMIT 300").bind(tid).all();
  await env.DB.prepare(`UPDATE threads SET ${a.owner ? "owner_unread" : "stranger_unread"}=0 WHERE id=?`).bind(tid).run();
  return json({
    id: tid,
    side: a.owner ? "owner" : "stranger",
    blocked: !!a.t.blocked,
    publicId: a.t.public_id,
    confession: snippet(a.t.cbody),
    otherCountry: a.owner ? a.t.stranger_country : a.t.ccountry,
    messages: results.map((r) => ({ mine: !!r.from_owner === a.owner, body: r.body, at: r.at })),
  });
}

async function sendInThread(req, env, me, tid) {
  const a = await threadAuth(req, env, me, tid);
  if (!a) return json({ error: "not_found" }, 404);
  if (a.t.blocked) return json({ error: "blocked" }, 403);
  if (await limited(env, `msg:${tid}:${a.owner ? 1 : 0}`, 20, 600_000)) return json({ error: "rate_limited" }, 429);
  const { text } = await readJson(req);
  const m = await moderateMessage(env, text);
  const stop = messageOutcome(req, m);
  if (stop) return stop;
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO messages (thread_id, from_owner, body, at) VALUES (?, ?, ?, ?)").bind(tid, a.owner ? 1 : 0, m.text, now),
    env.DB.prepare(`UPDATE threads SET last_at=?, ${a.owner ? "stranger_unread" : "owner_unread"}=${a.owner ? "stranger_unread" : "owner_unread"}+1 WHERE id=?`).bind(now, tid),
  ]);
  return json({ status: "ok", at: now });
}

async function blockThread(req, env, me, tid) {
  const a = await threadAuth(req, env, me, tid);
  if (!a) return json({ error: "not_found" }, 404);
  await env.DB.prepare("UPDATE threads SET blocked=1 WHERE id=?").bind(tid).run();
  return json({ ok: true });
}

/** Every conversation this browser is in: as a stranger (cookie) and as a confessor (owner tokens it holds). */
async function inbox(req, env, me) {
  const { booths } = await readJson(req);
  const out = [];
  const last = "(SELECT body FROM messages m WHERE m.thread_id=t.id ORDER BY at DESC LIMIT 1) AS last";
  const { results: asStranger } = await env.DB.prepare(
    `SELECT t.*, c.body AS cbody, c.country AS ccountry, ${last} FROM threads t JOIN confessions c ON c.public_id=t.public_id
     WHERE t.stranger_bid=? ORDER BY t.last_at DESC LIMIT 50`
  ).bind(me.bid).all();
  for (const t of asStranger) out.push({ id: t.id, side: "stranger", confession: snippet(t.cbody), otherCountry: t.ccountry, last: t.last, lastAt: t.last_at, unread: t.stranger_unread, blocked: !!t.blocked });

  for (const b of (Array.isArray(booths) ? booths : []).slice(0, 20)) {
    if (!b || !ID_RE.test(b.id || "") || typeof b.token !== "string") continue;
    const c = await env.DB.prepare("SELECT owner_hash, body FROM confessions WHERE public_id=?").bind(b.id).first();
    if (!c || (await sha256("owner:" + b.token)) !== c.owner_hash) continue;
    const { results } = await env.DB.prepare(`SELECT t.*, ${last} FROM threads t WHERE t.public_id=? ORDER BY t.last_at DESC LIMIT 50`).bind(b.id).all();
    for (const t of results) out.push({ id: t.id, side: "owner", publicId: b.id, confession: snippet(c.body), otherCountry: t.stranger_country, last: t.last, lastAt: t.last_at, unread: t.owner_unread, blocked: !!t.blocked });
  }
  out.sort((x, y) => y.lastAt - x.lastAt);
  return json({ threads: out, unread: out.reduce((n, t) => n + (t.blocked ? 0 : t.unread), 0) });
}

// ---------- booth page with share tags ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));

async function boothPage(req, env, id) {
  const page = await env.ASSETS.fetch(new Request(new URL("/booth", req.url)));
  const d = await boothData(env, id, null);
  if (!d) return page;
  const origin = new URL(req.url).origin;
  const title = d.responders
    ? `I confessed to ${d.responders.toLocaleString("en-US")} strangers.`
    : "I confessed. Now you judge.";
  const desc = d.rate.avg !== null ? `Verdict: ${d.rate.label}. Saint or evil? You decide.` : "Saint or evil? You decide.";
  const img = `${origin}/og/${id}.png?v=${Math.floor(d.responders / 5)}-${d.showBody ? 1 : 0}`;
  const meta = `
    <meta property="og:title" content="${esc(title)}">
    <meta property="og:description" content="${esc(desc)}">
    <meta property="og:image" content="${esc(img)}">
    <meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
    <meta property="og:url" content="${esc(origin + "/b/" + id)}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${esc(title)}">
    <meta name="twitter:description" content="${esc(desc)}">
    <meta name="twitter:image" content="${esc(img)}">`;
  return new HTMLRewriter()
    .on("head", { element(el) { el.append(meta, { html: true }); } })
    .transform(page);
}

async function homePage(req, env) {
  const page = await env.ASSETS.fetch(req);
  const img = new URL("/og/default.png", req.url).href;
  return new HTMLRewriter()
    .on('meta[property="og:image"]', { element(el) { el.setAttribute("content", img); } })
    .on("head", { element(el) { el.append(`<meta name="twitter:image" content="${esc(img)}">`, { html: true }); } })
    .transform(page);
}

async function ogImage(req, env, ctx, id) {
  const cache = caches.default;
  const cacheKey = new Request(req.url);
  const hit = await cache.match(cacheKey);
  if (hit) return hit;
  const d = id === "default" ? null : await boothData(env, id, null);
  const res = await renderCard(env, req, d);
  const out = new Response(res.body, res);
  out.headers.set("cache-control", "public, max-age=600");
  ctx.waitUntil(cache.put(cacheKey, out.clone()));
  return out;
}

// ---------- entry ----------
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;
    const me = await identity(req);
    let res;
    try {
      let m;
      if (p === "/api/stats" && req.method === "GET") res = await stats(env);
      else if (p === "/api/confess" && req.method === "POST") res = await confess(req, env, me);
      else if (p === "/api/next" && req.method === "GET") res = await next(req, env, me);
      else if (p === "/api/verdict" && req.method === "POST") res = await verdict(req, env, me);
      else if (p === "/api/report" && req.method === "POST") res = await report(req, env, me);
      else if (p === "/api/inbox" && req.method === "POST") res = await inbox(req, env, me);
      else if (p === "/api/me" && req.method === "POST") res = await meStats(req, env, me.bid);
      else if (p === "/api/world" && req.method === "GET") res = await worldStats(req, env, ctx);
      else if (p === "/api/threads" && req.method === "POST") res = await startThread(req, env, me);
      else if ((m = p.match(/^\/api\/threads\/([A-Za-z0-9]{12})$/))) {
        if (req.method === "GET") res = await readThread(req, env, me, m[1]);
        else if (req.method === "POST") res = await sendInThread(req, env, me, m[1]);
      } else if ((m = p.match(/^\/api\/threads\/([A-Za-z0-9]{12})\/block$/)) && req.method === "POST") res = await blockThread(req, env, me, m[1]);
      else if ((m = p.match(/^\/api\/booth\/([A-Za-z0-9]{8})\/messages$/)) && req.method === "POST") res = await setMessages(req, env, m[1]);
      else if ((m = p.match(/^\/api\/booth\/([A-Za-z0-9]{8})$/))) {
        if (req.method === "GET") res = await booth(req, env, m[1]);
        else if (req.method === "DELETE") res = await deleteConfession(req, env, m[1]);
      } else if ((m = p.match(/^\/api\/booth\/([A-Za-z0-9]{8})\/visibility$/)) && req.method === "POST") res = await setVisibility(req, env, m[1]);
      else if ((m = p.match(/^\/b\/([A-Za-z0-9]{8})\/?$/))) res = await boothPage(req, env, m[1]);
      else if ((m = p.match(/^\/og\/([A-Za-z0-9]{8}|default)\.png$/))) return await ogImage(req, env, ctx, m[1]);
      else if (p === "/" && req.method === "GET") res = await homePage(req, env);
      if (!res) res = p.startsWith("/api/") ? json({ error: "not_found" }, 404) : await env.ASSETS.fetch(req);
    } catch (err) {
      console.error(err);
      res = json({ error: "server" }, 500);
    }
    if (me.setCookie) {
      res = new Response(res.body, res);
      res.headers.append("set-cookie", me.setCookie);
    }
    return res;
  },

  async scheduled(_event, env) {
    const now = Date.now();
    const { results } = await env.DB.prepare("SELECT public_id FROM confessions WHERE expires_at < ?").bind(now).all();
    for (const { public_id } of results) {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM verdicts WHERE public_id=?").bind(public_id),
        env.DB.prepare("DELETE FROM reports WHERE public_id=?").bind(public_id),
        env.DB.prepare("DELETE FROM messages WHERE thread_id IN (SELECT id FROM threads WHERE public_id=?)").bind(public_id),
        env.DB.prepare("DELETE FROM threads WHERE public_id=?").bind(public_id),
        env.DB.prepare("DELETE FROM confessions WHERE public_id=?").bind(public_id),
      ]);
    }
    await env.DB.prepare("DELETE FROM ratelimit WHERE at < ?").bind(now - 7200_000).run();
  },
};
