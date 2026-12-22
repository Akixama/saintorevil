# Saint or Evil

Confess anonymously. Strangers decide if you're a saint or evil.

Cloudflare Worker + static assets + D1. Moderation by Claude Haiku 5.5.

## Run locally

```
npm install
npm run db:init
npm run db:seed      # sample confessions, local only
npx wrangler d1 execute saintorevil --local --file=seed.world.dev.sql   # fake votes from 8 countries, local only
npm run dev          # http://localhost:8787
```

Without `ANTHROPIC_API_KEY (optional: without it the free Cloudflare Workers AI check is used)` in `.dev.vars`, local runs skip the minors check entirely. Add a key to test it.

## Deploy (first time)

1. `npx wrangler login`
2. `npx wrangler d1 create saintorevil` → paste the `database_id` into `wrangler.jsonc`
3. `npx wrangler d1 execute saintorevil --remote --file=schema.sql`   (never run the seed*.dev.sql files remotely)
4. Secrets:
   - `npx wrangler secret put ANTHROPIC_API_KEY`  (an API key from the Claude Console, used by the moderation)
   - `npx wrangler secret put IP_SALT`  (any long random string)
   - optional: `TURNSTILE_SECRET` secret + `TURNSTILE_SITE_KEY` var for bot protection
5. `npm run deploy`

Needs the Workers Paid plan ($5/mo) once traffic passes D1's free write limit.
Without the API key in production, every confession and message is refused (fails closed).

## Kill switch

Stop new confessions instantly:

```
npx wrangler d1 execute saintorevil --remote --command "UPDATE settings SET value='0' WHERE key='intake_open'"
```

Set back to `'1'` to reopen.

## Rules

- One content rule: no sexual content involving minors. Checked by Claude Haiku 5.5 on every confession and message. Everything else posts.
- In production, if the check can't run (no API key, API down), posting is refused rather than unchecked.
- Users can report; 2 reports pulls a confession. Either side can close a conversation.
- Rate limits (1 confession per hour per IP, 10 new conversations per hour) are there for bots, not content.
- Everything auto-deletes after 30 days.
