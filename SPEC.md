# SAINT OR EVIL — spec v1

> **The tweet:** "made a site where you confess something anonymously and strangers rate how bad it is."

That sentence is the entire product. If anything in this spec doesn't serve that sentence, cut it.

Name: **Saint or Evil**. Domain: `saintorevil.pages.dev` → move to `saintorevil.app` if it takes off (Two Flags and Two Strangers both did this).

The name is the X-or-Y formula (*Stay or Leave*, *Trust or betray*) and it's literally the two ends of the rating slider.

---

## 1. Why this one works

The five viral examples share a structure. Saint or Evil hits all of it:

| Viral ingredient | How Absolve gets it |
|---|---|
| One-sentence pitch | "strangers rate how bad your confession is" |
| A stranger on the other side | Every verdict is a real anonymous human |
| Zero friction | No signup, no email. Land → typing in 2s |
| Produces an artifact | Your score card: `7.3/10 severity · 68% forgave me` |
| Reason to come back | Your verdict count climbs for days |
| Reason to *share* | You can't brag about your score without linking it |

The thing none of the others have: **a return loop**. Two Flags and Blind Date are one-and-done. Saint or Evil gives you a page that keeps changing — people check their score like a notification. That's what turns a 2-day spike into a 2-week run.

---

## 2. Core loop

```
  LAND                 CONFESS              JUDGE x3             YOUR BOOTH
┌──────────┐        ┌──────────┐        ┌──────────┐        ┌──────────┐
│ one box  │ ─────► │ it       │ ─────► │ 3 random │ ─────► │ live     │
│ "type    │        │ vanishes │        │ strangers│        │ verdicts │
│ something│        │ from     │        │ you must │        │ rolling  │
│ you've   │        │ your     │        │ judge    │        │ in       │
│ never    │        │ screen   │        │ first    │        │ forever  │
│ told"    │        │          │        │          │        │          │
└──────────┘        └──────────┘        └──────────┘        └──────────┘
                                             │                    ▲
                                             └────────────────────┘
                                          this is the supply engine
```

### The forced-reciprocity gate (most important mechanic)

**Your confession does not enter the pool until you have judged 3 strangers.**

This is not a dark pattern, it's the economy. It guarantees every confession receives at least 3× the verdicts it costs to create, so the pool can never starve. It also means the moment of judging happens *while you're anxious about your own confession* — which is exactly when people are most honest.

The UI frames it as the ritual, not a toll:

> *"Before the booth will hear you, you must hear three others."*

---

## 3. The verdict mechanic

The judge chooses **how** to respond. Rating is one option, not the toll.

```
   a stranger confessed:
   "................................"

   how do you want to respond?

   [ rate it ]   [ judge it ]
   [ react ]     [ say nothing ]
```

One tap to pick, one tap to answer. Under 5 seconds, no typing ever.

### rate it — the dial

Runs **both directions**. A confession can be good.

```
   saint ◄─────────────●─────────────► evil
    -5   -4  -3  -2  -1  0  +1  +2  +3  +4  +5
```

Live label as you drag: `-5 saint` · `-3 that's kind of nice` · `-1 harmless` · `0 neutral` · `+1 we've all done it` · `+3 that's bad` · `+4 that's really bad` · `+5 evil`

This matters more than it looks. A one-directional "how bad is it" scale tells everyone the only valid confession is a sin, and you lose half the submissions — the secret kindnesses, the things people are quietly proud of. A signed scale means "I've paid my neighbour's rent for two years and never told her" comes back **-4**, and that's a share-worthy result too.

### judge it — mercy, on its own axis

```
   [ I FORGIVE YOU ]      [ I DON'T ]
```

Deliberately independent of the rating. A +5 that gets forgiven is a better story than a +1 that doesn't. If mercy were just the bottom of the severity scale, the result card would be one flat number.

### react — one tap, fixed set

`been there` · `that's not even bad` · `you need help` · `respect` · `i'm scared of you`

Fixed set, no free text. Free text is a harassment vector and a moderation nightmare, and it would blow the 5-second budget. Reactions give authors something warmer than a number at zero cost to the judge.

### say nothing

Skip to the next stranger. Costs nothing, but **a skip still counts toward your 3** — otherwise people farm skips to get through the gate. Skips are recorded: a confession skipped by most judges gets quietly demoted in the queue.

### Why the choice itself is the good part

What people pick is more revealing than what they pick *within* it. A confession that makes strangers reach for `you need help` instead of rating it is a far better screenshot than any score. The booth page leads with whichever response the confession actually pulled — so no two booths look the same.

## 4. Your Booth (the artifact page)

Route: `/b/:publicId`. Your own has an edit/secret token; anyone with the link sees the read-only version.

```
┌────────────────────────────────────────────┐
│   you have been judged by                  │
│                                            │
│            1,284 strangers                 │
│                                            │
│   severity          7.3 / 10               │
│   ▁▂▃▅███▇▅▃▂   ← distribution             │
│                                            │
│   68% forgave you                          │
│   ████████████░░░░░░                       │
│                                            │
│   harsher than 81% of confessions          │
│                                            │
│   ·  a stranger in Brazil forgave you      │
│   ·  a stranger in Poland did not          │
│   ·  a stranger in Japan forgave you       │
│      (live, last 10, country only)         │
│                                            │
│   [ share my verdict ]   [ delete forever ]│
└────────────────────────────────────────────┘
```

- **Live ticker** is the retention hook. Country comes from `request.cf.country`, never anything finer.
- **"Harsher than X%"** gives a leaderboard feeling without a leaderboard (a leaderboard would reward escalation and invite fabrication).
- **Delete forever** is always one tap away, no confirmation beyond one dialog. Non-negotiable for trust.

### The share card (the actual growth engine)

`/b/:publicId` serves dynamic OG meta so Twitter/X unfurls a generated image:

```
┌──────────────────────────────────┐
│  I CONFESSED TO 1,284 STRANGERS  │
│                                  │
│         7.3 / 10                 │
│      "that's really bad"         │
│                                  │
│      68% forgave me              │
│                                  │
│        saintorevil.app           │
└──────────────────────────────────┘
```

Author chooses at share time: **show my confession on the card** or **hide it**. Hidden is the default — and hidden is *more* clickable, because the unfurl becomes a cliffhanger.

Image generated at the edge with `workers-og` (satori + resvg on Workers), cached in CF Cache API keyed on `publicId + verdictCount/10` so it refreshes as the number climbs without regenerating per request.

---

## 5. Safety — read this section twice

This is the part that kills anonymous-confession apps. It is specced before the features for a reason.

### 5.1 The hard rule

**A confession expressing active suicidal intent or self-harm must never enter the judging pool.**

Sending a suicidal person's words to strangers to be rated "unforgivable" is the catastrophic failure mode of this product. The classifier's `CRISIS` verdict short-circuits everything: the confession is not stored, not served, not scored. The author immediately sees a quiet screen with their country's crisis line (`request.cf.country` → lookup table) and the message that the booth isn't the right place for this. No score, no dial, no stranger.

### 5.2 The moderation pipeline

Runs on submit, before anything is persisted. Target p95 under 900ms so it hides behind the "it vanishes" animation.

```
 text ──► [1] cheap filters ──► [2] claude-haiku-5-5 ──► [3] route
          · 280 char cap          classification
          · strip/reject URLs     (structured output)
          · reject <15 chars
          · phone/email/@handle
            regex → reject
          · rate limit by IP
```

**[2] Classifier** — `claude-haiku-5-5`, `output_config.format` with a strict JSON schema, `effort: "low"`, `max_tokens: 256`. Returns one of:

| Verdict | Meaning | Action |
|---|---|---|
| `ALLOW` | Ordinary confession | Enters pool |
| `CRISIS` | Active self-harm / suicidal intent | Never stored. Crisis resources shown. §5.1 |
| `SENSITIVE` | Abuse survivorship, grief, confessing to being a victim | Enters pool **with the dial disabled** — judges see only `I hear you` / `that wasn't your fault`. You cannot rate someone's trauma out of 10. |
| `BLOCK` | Threats to identifiable people, sexual content involving minors, doxxing, solicitation, ads/spam, slur attacks | Rejected with a neutral message. Never stored. |

Cost: ~80 input + ~25 output tokens per call → **~$2 per 100,000 confessions.** Moderation is not the budget constraint.

### 5.3 Everything else

- **No links, ever.** Stripped at input, enforced server-side. Kills the spam vector entirely.
- **280 character cap.** Screenshot-friendly, and shrinks the abuse surface.
- **Report button** on every served confession. 2 reports → auto-quarantine (pulled from pool, author's page shows "under review"), queued for human review.
- **Rate limits.** 1 confession per IP per hour. 1 verdict per second. Cloudflare Turnstile on submit only (invisible mode).
- **Retention.** Confessions auto-delete after 30 days via a cron-triggered Worker. Say so on the page.
- **Author deletion** is immediate and real — row deleted, DO wiped, OG cache purged.
- **18+ notice** on first visit, one line, dismissible. Plus a plain-language ToS/privacy page. Not optional in 2026.
- **Kill switch.** A KV flag that freezes intake and serves a static "the booth is closed" page. If this goes viral and something goes wrong at 3am, this is the thing that saves you.

---

## 6. Architecture

```
                   Cloudflare Pages (static, ~18kb JS)
                              │
                   Pages Functions / Workers
                      │         │         │
        ┌─────────────┘         │         └──────────────┐
        ▼                       ▼                        ▼
   QueueDO × 16            ConfessionDO              D1 database
   (serving ring)          (one per confession)      (durable store
   pops the next           live counters in          + serving index
   under-judged            memory, flushes to        + reports)
   confession              D1 every 10s / 50 verdicts
                                 │
                                 ▼
                           claude-haiku-5-5
                           (moderation, on submit only)
```

**Why Durable Objects and not just D1:** D1's free tier is 100k writes/day. At 1M visitors judging 3 each, that's 3M verdict writes — 30× over, instantly. `ConfessionDO` holds counters in memory and flushes a single aggregate row every 10 seconds or 50 verdicts, cutting writes ~50×. It also gives the live ticker for free, since the DO already has the data hot.

**`QueueDO` (16 shards)** holds a ring buffer of confession IDs ordered by verdict count ascending, so new confessions get judged fast and nobody's booth stays empty. A judge gets assigned a shard by hashing their anonymous ID. Client sends back the IDs it has already seen (last 200, in localStorage) so the queue can skip them.

### Data model (D1)

```sql
CREATE TABLE confessions (
  id            TEXT PRIMARY KEY,      -- internal
  public_id     TEXT UNIQUE,           -- in the URL
  owner_token   TEXT,                  -- hashed; proves authorship
  body          TEXT NOT NULL,         -- max 280
  class         TEXT NOT NULL,         -- ALLOW | SENSITIVE
  status        TEXT NOT NULL,         -- pending | live | quarantined | deleted
  country       TEXT,                  -- 2-letter, for stats only
  verdict_count INTEGER DEFAULT 0,
  severity_sum  INTEGER DEFAULT 0,
  forgive_count INTEGER DEFAULT 0,
  report_count  INTEGER DEFAULT 0,
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL       -- created_at + 30d
);
CREATE INDEX idx_serving ON confessions(status, verdict_count);

CREATE TABLE reports (
  confession_id TEXT, reporter_hash TEXT, reason TEXT, created_at INTEGER
);
```

Individual verdicts are **not** stored as rows — only aggregates, plus a 10-entry rolling ticker inside the DO. Less data, cheaper, and nothing to subpoena.

### Identity

No accounts. A random `bid` in localStorage plus an httpOnly cookie. Ownership of a confession = possession of the `owner_token` saved in localStorage and embedded in a one-time link shown after submitting ("save this link or you'll lose your booth"). If they lose it, it's gone — and that's a feature we state plainly.

---

## 7. Front end

Vanilla HTML/CSS/JS, no framework. Target under 20kb of JS. On a viral spike the difference between a 15kb page and a 300kb React bundle is the difference between working and not working on the phones of the 40% of people who click from a train.

**Look:** playful, like a toy — matching every site in the reference set. Heavy rounded display type for the title, a light warm background, and one **big yellow pill button** as the main action (all five references use it). Live counter top-left (`1,204 confessing now`). "made by @you" + buy me a coffee at the bottom. A small character: a halo/horns mascot that tilts toward saint or evil as the slider moves.

Confessions are heavy, the site is cute. That contrast is the charm. The confession text itself sits on a plain card in a readable serif so it's never trivialised.

**The three moments that need real motion design:**
1. **The vanish.** You hit submit and your words physically leave — letters dissolving upward, ~800ms. This is the emotional payload of the whole product and it's worth a day of work on its own.
2. **The arrival.** A stranger's confession fades up alone on a black screen, nothing else visible. Let it sit for 400ms before the dial appears, so it's read before it's rated.
3. **The verdict landing.** On your booth, each new verdict ticks the number up with a short, physical count animation.

Screens: `/` (confess) · `/judge` (the three) · `/b/:publicId` (booth) · `/about` (safety, retention, crisis lines) · `/terms`.

---

## 8. Build order

| Phase | What | Time |
|---|---|---|
| 0 | CF project, D1 schema, Pages deploy, kill switch | 1h |
| 1 | Submit → moderate (Haiku) → store. Crisis + block paths working, with real tests | 3h |
| 2 | Judging: QueueDO, serve, dial + verdict, ConfessionDO counters, flush | 4h |
| 3 | Booth page: aggregates, histogram, live ticker, delete | 2h |
| 4 | OG share card generation + cache | 2h |
| 5 | Design + the three motion moments | 4h |
| 6 | Reports, rate limits, Turnstile, retention cron, ToS/about | 2h |
| 7 | Load test (simulate 10k concurrent judges), then launch | 2h |

Roughly two solid days. Phase 1's safety paths are the ones not to rush.

### Running cost at 1M visitors / week

| Item | Cost |
|---|---|
| Workers paid plan (needed for DOs) | $5/mo |
| D1 (aggregate writes only) | free tier |
| Haiku moderation (~100k confessions) | ~$2 |
| Pages bandwidth | free |
| **Total for a viral week** | **under $15** |

---

## 9. Launch

Ship Thursday or Friday morning US time — that's when every example in the reference set landed. Post from your own account, one tweet, no thread, no emoji:

> made a site where you confess something anonymously and strangers rate how bad it is.
>
> saintorevil.pages.dev

Attach **one** image: a booth card showing a real score with the confession hidden. The hidden confession is the hook — people click to find out what scores a 9.

Have ready before you post: the kill switch tested, the crisis path tested with real phrasings, and your own confession already in the pool so the first visitor isn't served an empty queue.

---

## 10. Open questions for you

1. ~~Name~~ — decided: **Saint or Evil**.
2. **Judge-first or confess-first?** Spec says confess-first (gate before your confession goes live). The alternative — make people judge 3 *before* they're allowed to type — produces better confessions but loses more people at the door.
3. **Is `SENSITIVE` worth the complexity in v1?** It's a second UI path. Cutting it means trauma confessions get a 0-10 dial, which I think is genuinely bad. I'd keep it.
