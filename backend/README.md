# Anti-Scammer Backend

Backend API for the **Palestinian User Protection Platform from Digital Fraud**
(منصة حماية المستخدم الفلسطيني من الاحتيال الرقمي).

A Cloudflare Worker written in TypeScript with [Hono](https://hono.dev), on a
D1 (SQLite) database, with Workers AI for the optional LLM second opinion.
The same Worker serves the web app from `../web/dist` as static assets, so the
site and the API share one origin. See [`../PROJECT_PLAN.md`](../PROJECT_PLAN.md)
for the full spec.

## Setup

```bash
npm install
cp .dev.vars.example .dev.vars   # then set ADMIN_TOKEN (openssl rand -hex 24)
npm run db:migrate:local         # creates the local D1 database
npm run db:seed:local            # articles, quiz questions, sample reports
npm run dev                      # http://localhost:8787/api
```

`npm run dev` serves whatever is in `../web/dist`. For work on the web app,
run Vite in `../web` instead; it proxies `/api` to this server.

| Script | What it does |
|---|---|
| `npm run dev` | `wrangler dev`, with a local D1 and the real Workers AI |
| `npm test` | Vitest inside workerd, against a migrated and seeded local D1 |
| `npm run typecheck` | Checks the generated binding types are current, then `tsc` |
| `npm run types` | Regenerates `worker-configuration.d.ts` after a config change |
| `npm run deploy` | Builds the web app and deploys the Worker |
| `npm run db:migrate:local` / `:remote` | Applies `migrations/` to D1 |
| `npm run db:seed:local` / `:remote` | Replaces all data with the seed in `seed/data.ts` |

`db:seed:remote` empties every table before inserting, so run it once on a
fresh production database and never after real reports arrive.

Under `wrangler dev`, the AI binding calls the real Workers AI and counts
against the account's usage. Set `LLM_ENABLED` to `"false"` in
`wrangler.jsonc` to work without it.

## Configuration

Bindings and variables live in [`wrangler.jsonc`](./wrangler.jsonc). The one
secret is set with `wrangler secret put ADMIN_TOKEN` in production and in
`.dev.vars` locally.

| Name | Kind | Meaning |
|---|---|---|
| `DB` | D1 binding | The `aman` database |
| `AI` | Workers AI binding | Runs the LLM second opinion |
| `ASSETS` | Static assets | The built web app |
| `DOWNLOADS` | R2 bucket | `aman-downloads`, holding the Android APK |
| `ADMIN_TOKEN` | Secret | Shared secret for `/api/admin/*`. Unset or under 16 characters, moderation answers 503 |
| `LLM_ENABLED` | Variable | `"true"` or `"false"` |
| `LLM_MODEL` | Variable | Workers AI model id, `@cf/google/gemma-4-26b-a4b-it` by default |

### LLM second opinion

`POST /analyze-message` is rules-first: the weighted pattern engine always
produces the base score. When the LLM layer is on, the message also goes to
the Workers AI model as a bounded **second opinion**: the score shifts by
`round(±confidence × 25)` and never more, a bilingual `AI_ANALYSIS` reason is
appended, the model's category is added if new, and the response gains
`llm: { used, model, isScam, confidence }`. The LLM cannot push a message the
rules scored 60 or more below `suspicious`: the adjusted score is clamped to
at least 35 in that case. If the call fails, takes longer than 12 seconds or
returns something unparseable, the analysis falls back to rules only and the
`llm` key is left out.

The model is asked for JSON matching a schema, with reasoning turned off.
Gemma 4 reasons by default, and with reasoning on it spent its whole token
budget thinking, returned no answer, and took 7 to 9 seconds. With reasoning
off it answers in about 2 seconds.

Tests never call Workers AI: `LLM_ENABLED` is `"false"` in `vitest.config.ts`,
and the LLM tests replace `env.AI` with a stub.

## API Endpoints

Base URL: `/api` on the Worker's origin (`http://localhost:8787/api` locally). All errors return
`{ "error": { "code", "message" } }` with an appropriate HTTP status.

### Detection

- `POST /check-url` — body `{ "url": "..." }`. Heuristic risk analysis
  (brand lookalikes of Palestinian brands, punycode, IP hosts, suspicious
  TLDs, shorteners, missing HTTPS, scam keywords, `@` tricks, excessive
  subdomains) + community-report and check-frequency signals. Returns
  `{ url, verdict, score, reasons[], communityReports }` where verdict is
  `safe` (<30), `suspicious` (30–59) or `dangerous` (>=60). Reasons are
  bilingual (`message` Arabic, `messageEn` English).
- `POST /analyze-message` — body `{ "text": "...", "sender": "JAWWAL"? }`.
  Weighted Arabic/English scam-pattern engine; URLs found in the text are run
  through the URL checker. With the optional `sender` (§4.2c) the sender is
  checked too: `official` → −25 (`OFFICIAL_SENDER`) unless the message asks
  for OTP/credentials or carries a dangerous link (then `SPOOFING_WARNING`
  and no reduction); `reported` → +40 (`REPORTED_SENDER`). Score clamped
  0–100. When the LLM layer is on (see above) an `AI_ANALYSIS`
  reason and an `llm` object are added. Returns
  `{ verdict, score, categories[], reasons[], extractedUrls[], sender?, llm? }`.
- `POST /check-social` — body `{ "input": "facebook.com/jawwal.prizes2026" }`
  (profile URL or bare `@handle`). Detects the platform
  (`FACEBOOK|INSTAGRAM|TIKTOK|TELEGRAM|X|WHATSAPP|UNKNOWN`), extracts the
  handle, and scores brand impersonation (shared Palestinian brand list +
  Levenshtein), scam keywords in the handle (prize/وكيل/official…),
  digit-suffix pattern (`…2026`), approved `SOCIAL_ACCOUNT` reports and
  check frequency. Returns
  `{ input, platform, handle, verdict, score, reasons[], communityReports }`.
- `GET /check-sender?value=<phone-or-senderId>` — classifies the value as
  `PHONE` (normalized to `+970…`) or `SENDER_ID`, then resolves trust:
  `official` (curated registry: JAWWAL, OOREDOO, PALTEL, Bank of Palestine,
  PalPay, Jawwal Pay, Reflect, banks/gov IDs — verdict `safe`), `reported`
  (approved PHONE reports — verdict `dangerous`) or `unknown` (score 0,
  verdict `safe`, `UNKNOWN_SENDER` reason). Returns
  `{ value, normalizedValue, type, trust, verdict, score, communityReports, reasons[] }`.

### Community reports

- `GET /reports?query=&type=PHONE|URL|SOCIAL_ACCOUNT&page=1` — search
  APPROVED reports. Phone queries are normalized (`0599...`, `00970...`,
  `+970 599-...` all match).
- `POST /reports` — body `{ type, value, description, scamCategory, reporterName? }`.
  New reports start `PENDING` (moderation).
- `GET /reports/stats` — `{ total, byType, byCategory }` (approved only).
- `GET /flagged-urls?page=1` — "active scams" feed merging flagged URL checks
  and approved URL reports:
  `{ url, verdict, score, timesChecked, lastSeenAt, source: "check"|"report" }`.
- `GET /blocklist/phones?since=<iso>` — public sync feed for on-device call
  screening. Aggregates APPROVED `PHONE` reports by normalized number:
  `{ updatedAt, count, totalCount, entries: [{ number, reports, category }] }`
  (category = most frequent for that number; entries sorted by `reports`
  desc). With `since`, only numbers whose latest report is newer are returned
  (`reports` still counts all approved reports); `totalCount` always reflects
  the full list so clients can detect drift and re-sync.

### Moderation (admin)

Reports are submitted `PENDING` and only `APPROVED` ones are public, so these
routes are what make community reports work at all. They require the
`x-admin-token` header to match `ADMIN_TOKEN` (compared timing-safely) and
**fail closed**: with no token configured, or one under 16 characters, they
answer `503 ADMIN_DISABLED` instead of opening up.

- `GET /admin/reports?status=PENDING&type=&page=1` — moderation queue,
  oldest-first (FIFO). Returns any status and includes `description`,
  `reporterName`, `normalizedValue`, `status` — the fields the public search
  hides but a moderator needs.
- `GET /admin/stats` — `{ byStatus, pendingByType, total }`, with every
  status and type key always present.
- `PATCH /admin/reports/:id` — body `{ "status": "APPROVED" | "REJECTED" }`.
  The only path that can publish a report. Returns the updated report plus
  `previousStatus`. Any other status is a 400; an unknown id is a 404.

Approving a `PHONE` report also lands it in `GET /blocklist/phones`, which the
mobile app syncs for offline call and SMS screening.

### Awareness hub

- `GET /articles` — bilingual article list (metadata only).
- `GET /articles/:slug` — full article with markdown `bodyAr` / `bodyEn`.
- `GET /quiz` — bilingual quiz questions with options, correct answer and
  explanations.

### Android app

The APK is about 55 MB, over the 25 MiB limit for a static asset, so it lives
in the `aman-downloads` R2 bucket. Each release uploads
`android/aman-<version>.apk` and then rewrites `android/latest.json` to point
at it; older APKs stay in the bucket, so rolling back is an edit to that file.

- `GET /app/android`: `{ version, size, sha256, publishedAt, url }` for the
  latest build, or `404 APP_NOT_AVAILABLE` before the first release.
- `GET /download/aman.apk` (outside `/api`): the file, as an attachment named
  `aman-<version>.apk`. Supports `Range`, so a phone can resume a dropped
  download, and `HEAD`.

### Misc

- `GET /health`: `{ status: "ok", timestamp }`.
- `GET /llm-status`: `{ enabled, reachable, model }` for the LLM layer.
  `reachable` means the AI binding is present.

## Project layout

```
wrangler.jsonc              # Worker config: D1, Workers AI, static assets, vars
migrations/                 # D1 schema: Report, Article, QuizQuestion, CheckLog
seed/data.ts                # bilingual seed content
seed/sql.ts                 # seed data as SQL, for wrangler and for the tests
src/index.ts                # Worker entry point
src/app.ts                  # Hono app wiring (CORS, body limit, /api routes)
src/lib/db.ts               # D1 access helpers
src/services/urlChecker.ts  # URL heuristic engine
src/services/messageAnalyzer.ts  # message rule engine (sender-aware)
src/services/llmAnalyzer.ts      # Workers AI second-opinion layer
src/services/socialChecker.ts    # social-account impersonation checker
src/services/senderChecker.ts    # sender/caller trust resolution
src/routes/                 # check, reports, flagged-urls, articles, quiz, admin
src/lib/normalize.ts        # phone/URL/account normalization
src/lib/brands.ts           # shared Palestinian brand list + impersonation match
src/middleware/errorHandler.ts   # { error: { code, message } }
src/middleware/adminAuth.ts      # x-admin-token guard (fails closed)
tests/                      # vitest, run inside workerd
```

## Scam categories

`PRIZE_SCAM`, `DELIVERY_SCAM`, `JOB_SCAM`, `BANK_PHISHING`, `OTP_THEFT`,
`FAKE_SHOP`, `CHARITY_SCAM`, `CRYPTO_SCAM`, `OTHER`
