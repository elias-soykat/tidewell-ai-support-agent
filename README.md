# Tidewell Appliance Repair — AI Support Agent

AI customer support web app and office inbox built for **Tidewell Appliance Repair** (Harlow Bay), based strictly on `Candidate_Brief_Take_Home_Assignment.md` and the original client data pack (`docs/` and `orders.csv`).

## Features

- **Customer Chat (`/` and `/chat/[conversationId]`)**: Streaming web assistant powered by Google Gemini (`gemini-3.5-flash-lite` default) and Vercel AI SDK, grounded in all 24 original client docs (sanitized, allowlisted, no vector RAG) with source citation pills, structured booking/refund/handoff cards (restored from `tool_runs` on reload), inline Retry on stream errors without duplicate user messages, and ChatGPT-style shareable/refreshable conversation URLs backed by Postgres (no `localStorage`).
- **Deterministic Business Rules**: Privacy-verified order lookup (phone last-4, email fallback when phone is missing, deterministic `scheduledWeekday`), zone/appliance/brand/holiday/capacity-locked atomic booking (`orders` + `bookings` in one Postgres transaction with sorted `pg_advisory_xact_lock` and `idempotencyKey`), safety emergency backstop (`safety-handoff.ts`), transactional duplicate open-handoff prevention, March 2026 quote calculator, and policy-strict refund handling (auto-approves itemized `<= $150`, escalates unitemized legacy orders and `> $150` cases without guessing).
- **Protected Staff View (`/staff`)**: Env-authenticated inbox for Lena & Marta showing all real conversations (`eval_run_id IS NULL`), full Markdown-formatted transcripts with direct `/chat/<id>` link, failed-tool badges, and collapsible color-coded Tool & Cost Trace drawer, handoff queue with resolution controls, agent bookings, refund decisions, and a numerically sorted read-only Orders & Data Quality audit view.
- **25-Scenario Eval Suite (`pnpm eval`)**: Deterministic checks as the primary pass/fail gate (**25/25 = 100.0%** in latest run `681b21a4-db18-4b63-853f-fb92983eeb61`, **25/25** advisory judge `5/5`, `$0.1090` total) plus an optional advisory LLM-as-a-judge rubric, strictly isolated via `EVAL_DATABASE_URL`.

## Tech Stack

- **App:** Next.js (App Router), React 19, TypeScript (`strict`), Tailwind CSS v4
- **AI:** Vercel AI SDK (`ai`) + `@ai-sdk/google` (`gemini-3.5-flash-lite` default; `gemini-3-flash-preview` or other models via env)
- **Database:** Neon Postgres (`node-postgres` / `pg` Pool for reliable TCP transactions) + Drizzle ORM
- **Auth & Safety:** `jose` signed `HttpOnly` cookie session, SHA-256 timing-safe credential check, Zod request/tool validation, server-loaded chat history, load-time HTML comment & technician mobile stripping
- **Testing & CI:** Vitest, `tsx evals/run.ts`, GitHub Actions CI

## Run Locally on a New Machine

1. **Install dependencies:**
   ```bash
   pnpm install
   ```
2. **Configure environment variables:**
   Copy `.env.example` to `.env.local` and fill in:
   - `GOOGLE_GENERATIVE_AI_API_KEY`
   - `DATABASE_URL` (Neon Postgres URL — prefer `?sslmode=verify-full` for `pg` v8/v9 compatibility)
   - `EVAL_DATABASE_URL` (separate Neon branch/DB for safe eval runs — prefer `?sslmode=verify-full`)
   - `STAFF_EMAIL`, `STAFF_PASSWORD`, `STAFF_SESSION_SECRET` (min 16 chars)
   - `APP_FIXED_NOW=2026-12-01T09:00:00Z` (keeps the assignment demo deterministic; leave unset in real production to use live wall-clock time in `BUSINESS_TIMEZONE`)
   - `BUSINESS_TIMEZONE=UTC` (documented temporary assumption; Harlow Bay is fictional and no timezone is specified)
   - Optional Phase 3 extras (commented out in `.env.example`): `UPSTASH_REDIS_REST_*`, `LANGFUSE_*`

3. **Push schema & seed the 70 cleaned orders:**
   ```bash
   pnpm db:push
   pnpm db:seed
   ```
   *(Pass `pnpm db:seed -- --reset` to wipe and re-import `csv_import` rows while preserving agent-booked orders.)*

4. **Start the app:**
   ```bash
   pnpm dev
   ```
   - Customer chat: `http://localhost:3000`
   - Staff view: `http://localhost:3000/staff` (sign in with `STAFF_EMAIL` / `STAFF_PASSWORD`)

5. **Run unit tests, typecheck, lint, and build:**
   ```bash
   pnpm typecheck
   pnpm lint
   pnpm test
   pnpm build
   ```

6. **Run the 25-scenario eval suite (one command):**
   ```bash
   pnpm eval
   ```
   - Requires `EVAL_DATABASE_URL` distinct from `DATABASE_URL` (aborts otherwise to protect real customer data).
   - For single-DB local testing only, pass `pnpm eval -- --allow-shared-db` (scopes every row to a unique `evalRunId` and deletes only that run inside `try/finally`).
   - Pass `--no-judge` to skip the optional advisory LLM-as-a-judge step.
   - Writes `evals/reports/latest.md` and `evals/reports/latest.json`.

## Original Client Data Pack

- `docs/` contains the 24 original company documents (unmodified). Only those 24 explicitly allowlisted files are loaded into the agent.
- `orders.csv` contains the original 72-row export (unmodified), normalized idempotently to 70 unique orders during `pnpm db:seed`.
- See [DECISIONS.md](./DECISIONS.md) for all ambiguities, data anomalies, cuts, and cost estimates.
