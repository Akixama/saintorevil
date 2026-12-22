// Dashboard (/api/me) and countries (/api/world).
import { ID_RE, ALL_REACTS } from "../public/js/shared.js";

const enc = new TextEncoder();
async function sha256(s) {
  const buf = await crypto.subtle.digest("SHA-256", enc.encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });

/** hist is 11 buckets for -5..+5 → percentages saint / neutral / evil */
export function split(hist) {
  const h = typeof hist === "string" ? JSON.parse(hist) : hist;
  const total = h.reduce((a, b) => a + b, 0);
  if (!total) return null;
  const saint = h.slice(0, 5).reduce((a, b) => a + b, 0), evil = h.slice(6).reduce((a, b) => a + b, 0);
  return { saint: Math.round((saint / total) * 100), neutral: Math.round((h[5] / total) * 100), evil: Math.round((evil / total) * 100), total };
}
const side = (x) => (x <= -0.5 ? "saint" : x >= 0.5 ? "evil" : "neutral");
const snippet = (s) => (s.length > 120 ? s.slice(0, 117) + "…" : s);

export async function me(req, env, bid) {
  let body = {};
  try { body = await req.json(); } catch {}

  // ---- your confessions, added together
  const mine = [];
  const sumHist = Array(11).fill(0);
  let rateSum = 0, rateCount = 0, forgive = 0, condemn = 0, responders = 0;
  for (const b of (Array.isArray(body.booths) ? body.booths : []).slice(0, 20)) {
    if (!b || !ID_RE.test(b.id || "") || typeof b.token !== "string") continue;
    const c = await env.DB.prepare("SELECT * FROM confessions WHERE public_id=?").bind(b.id).first();
    if (!c || (await sha256("owner:" + b.token)) !== c.owner_hash) continue;
    const h = JSON.parse(c.hist);
    h.forEach((n, i) => (sumHist[i] += n));
    rateSum += c.rate_sum; rateCount += c.rate_count; forgive += c.forgive_count; condemn += c.condemn_count;
    responders += c.total - c.skip_count;
    mine.push({
      id: c.public_id, token: b.token, body: snippet(c.body), status: c.status, selfRating: c.self_rating,
      responders: c.total - c.skip_count, avg: c.rate_count ? c.rate_sum / c.rate_count : null,
      split: split(h), forgivePct: c.forgive_count + c.condemn_count ? Math.round((c.forgive_count / (c.forgive_count + c.condemn_count)) * 100) : null,
      createdAt: c.created_at,
    });
  }
  mine.sort((a, b) => b.createdAt - a.createdAt);

  // ---- your votes vs the crowd (your own vote is taken out of the crowd)
  const { results: rows } = await env.DB.prepare(
    `SELECT v.kind, v.val, v.at, c.public_id, c.body, c.country, c.rate_sum, c.rate_count, c.hist, c.forgive_count, c.condemn_count, c.reacts, c.total, c.skip_count
     FROM verdicts v JOIN confessions c ON c.public_id = v.public_id
     WHERE v.bid = ? AND v.kind != 'skip' ORDER BY v.at DESC LIMIT 100`
  ).bind(bid).all();

  let rated = 0, agreedRate = 0, judged = 0, agreedJudge = 0, givenSum = 0, givenCount = 0;
  const votes = rows.map((r) => {
    const out = { id: r.public_id, body: snippet(r.body), country: r.country, kind: r.kind, val: r.val, at: r.at, verdict: null };
    if (r.kind === "rate") {
      const v = Number(r.val);
      givenSum += v; givenCount++;
      const h = JSON.parse(r.hist); h[v + 5] -= 1;                       // others only
      const n = r.rate_count - 1;
      out.crowd = { n, avg: n ? (r.rate_sum - v) / n : null, split: split(h) };
      if (n) {
        rated++;
        const agree = side(v) === side(out.crowd.avg);
        if (agree) agreedRate++;
        out.verdict = agree ? "agree" : "odd";
        out.mySide = side(v); out.crowdSide = side(out.crowd.avg);
      }
    } else if (r.kind === "judge") {
      const f = r.forgive_count - (r.val === "forgive" ? 1 : 0), c = r.condemn_count - (r.val === "condemn" ? 1 : 0);
      out.crowd = { n: f + c, forgivePct: f + c ? Math.round((f / (f + c)) * 100) : null };
      if (f + c && f !== c) {
        judged++;
        const majority = f > c ? "forgive" : "condemn";
        const agree = majority === r.val;
        if (agree) agreedJudge++;
        out.verdict = agree ? "agree" : "odd";
      }
    } else if (r.kind === "react") {
      const reacts = JSON.parse(r.reacts);
      const top = Object.entries(reacts).sort((a, b) => b[1] - a[1])[0];
      out.crowd = { n: Object.values(reacts).reduce((a, b) => a + b, 0) - 1, top: top ? ALL_REACTS[top[0]] : null, sameAsTop: top ? top[0] === r.val : false };
    }
    return out;
  });

  const g = await env.DB.prepare("SELECT AVG(CAST(val AS INTEGER)) AS avg, COUNT(*) AS n FROM verdicts WHERE kind='rate'").first();
  let harsherThan = null;
  if (givenCount >= 3) {
    const r = await env.DB.prepare(
      `SELECT SUM(CASE WHEN a < ? THEN 1 ELSE 0 END) AS below, COUNT(*) AS n FROM
       (SELECT AVG(CAST(val AS INTEGER)) AS a FROM verdicts WHERE kind='rate' GROUP BY bid HAVING COUNT(*) >= 3)`
    ).bind(givenSum / givenCount).first();
    if (r.n >= 5) harsherThan = Math.round((r.below / r.n) * 100);
  }

  return json({
    you: {
      confessions: mine.length, responders, avg: rateCount ? rateSum / rateCount : null, split: split(sumHist),
      forgivePct: forgive + condemn ? Math.round((forgive / (forgive + condemn)) * 100) : null,
    },
    confessions: mine,
    judge: {
      votes: votes.length,
      agreePct: rated + judged ? Math.round(((agreedRate + agreedJudge) / (rated + judged)) * 100) : null,
      compared: rated + judged,
      avgGiven: givenCount ? givenSum / givenCount : null,
      everyoneAvg: g.n ? g.avg : null,
      harsherThan,
    },
    votes,
  });
}

export async function world(req, env, ctx) {
  const cache = caches.default;
  const key = new Request(new URL("/api/world?v=1", req.url));
  const hit = await cache.match(key);
  if (hit) return hit;

  const dev = env.ENVIRONMENT === "dev";
  const MIN_CONF = dev ? 1 : 5, MIN_VOTES = dev ? 1 : 20;

  const { results: from } = await env.DB.prepare(
    `SELECT country, COUNT(*) AS confessions, SUM(rate_count) AS votes, SUM(rate_sum)*1.0/SUM(rate_count) AS avg
     FROM confessions WHERE status='live' AND rate_count > 0 AND country IS NOT NULL AND country NOT IN ('XX','T1')
     GROUP BY country HAVING COUNT(*) >= ?1 AND SUM(rate_count) >= ?2 ORDER BY avg DESC`
  ).bind(MIN_CONF, MIN_VOTES).all();

  // evil % for each country = share of all its rating votes on the evil side
  const { results: hists } = await env.DB.prepare(
    `SELECT country, hist FROM confessions WHERE status='live' AND rate_count > 0 AND country IS NOT NULL`
  ).all();
  const byC = {};
  for (const r of hists) { const h = JSON.parse(r.hist); byC[r.country] ||= Array(11).fill(0); h.forEach((n, i) => (byC[r.country][i] += n)); }
  for (const r of from) r.split = split(byC[r.country]);

  const { results: judges } = await env.DB.prepare(
    `SELECT country,
            SUM(CASE WHEN kind='rate' THEN 1 ELSE 0 END) AS votes,
            AVG(CASE WHEN kind='rate' THEN CAST(val AS INTEGER) END) AS avgGiven,
            SUM(CASE WHEN kind='judge' AND val='forgive' THEN 1 ELSE 0 END) AS forgive,
            SUM(CASE WHEN kind='judge' THEN 1 ELSE 0 END) AS judged
     FROM verdicts WHERE country IS NOT NULL AND country NOT IN ('XX','T1') AND kind IN ('rate','judge')
     GROUP BY country HAVING SUM(CASE WHEN kind='rate' THEN 1 ELSE 0 END) >= ?1 ORDER BY avgGiven DESC`
  ).bind(MIN_VOTES).all();
  for (const j of judges) j.forgivePct = j.judged ? Math.round((j.forgive / j.judged) * 100) : null;

  const totals = await env.DB.prepare(
    "SELECT COUNT(*) AS confessions, COUNT(DISTINCT country) AS countries, COALESCE(SUM(rate_count),0) AS votes FROM confessions WHERE status='live'"
  ).first();

  const res = json({ from, judges, totals, minConfessions: MIN_CONF, minVotes: MIN_VOTES }, 200, { "cache-control": "public, max-age=60" });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}
