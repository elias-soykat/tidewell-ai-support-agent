# Tidewell Appliance Repair — AI Support Agent

AI customer support chat and protected office inbox for **Tidewell Appliance Repair** (Harlow Bay), grounded strictly in the client's 24 policy/operations docs (`docs/`) and `orders.csv`.

## What It Does

- **Customer Chat (`/` and `/chat/[conversationId]`)**: Streaming Gemini assistant (`gemini-3.5-flash-lite`) with source citation pills, persistent shareable URLs in Postgres, structured booking/refund/handoff cards, and inline retry on stream errors.
- **Deterministic Business Rules**: Privacy-verified order lookup, zone/brand/holiday/capacity-locked atomic bookings, safety-emergency backstop, duplicate handoff prevention, March 2026 pricing calculator, and policy-strict refund decisions (escalating unclear or unitemized cases rather than guessing).
- **Staff View (`/staff`)**: Protected inbox for Lena & Marta with transcripts, tool/cost trace drawer, handoff resolution controls, bookings, refund decisions, and an Orders & Data Quality audit view.
- **Eval Suite (`pnpm eval`)**: 25 deterministic end-to-end scenarios (**25/25 = 100%** in latest run `681b21a4-db18-4b63-853f-fb92983eeb61`, **25/25** advisory judge `5/5`, `$0.1090` total), isolated from production via `EVAL_DATABASE_URL`.

## Tech Stack

- **App:** Next.js (App Router), React 19, TypeScript (`strict`), Tailwind CSS v4
- **AI:** Vercel AI SDK (`ai`) + `@ai-sdk/google`
- **Database:** Neon Postgres (`pg` Pool) + Drizzle ORM
- **Auth & Safety:** `jose` signed `HttpOnly` sessions, timing-safe credential check, Zod validation, load-time sanitization of HTML comments and technician mobile numbers
- **Testing & CI:** Vitest, `tsx evals/run.ts`, GitHub Actions

## Quick Start

1. **Install dependencies:**
   ```bash
   pnpm install
   ```

2. **Set up environment variables:**
   Copy `.env.example` to `.env.local` and fill in:
   - `GOOGLE_GENERATIVE_AI_API_KEY`
   - `DATABASE_URL` (Postgres connection string; prefer `?sslmode=verify-full`)
   - `EVAL_DATABASE_URL` (separate DB/branch for running `pnpm eval`)
   - `STAFF_EMAIL`, `STAFF_PASSWORD`, `STAFF_SESSION_SECRET` (min 16 chars)
   - `APP_FIXED_NOW=2026-12-01T09:00:00Z` *(deterministic demo clock; unset in production to use live time in `BUSINESS_TIMEZONE=UTC`)*

3. **Push schema & seed orders (72 raw rows → 70 cleaned orders):**
   ```bash
   pnpm db:push
   pnpm db:seed
   ```
   *(Use `pnpm db:seed -- --reset` to re-import `csv_import` rows while keeping agent-created bookings.)*

4. **Run the app:**
   ```bash
   pnpm dev
   ```
   - Customer chat: `http://localhost:3000`
   - Staff view: `http://localhost:3000/staff` (login with `STAFF_EMAIL` / `STAFF_PASSWORD`)

## Verify & Evaluate

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

Run the 25-scenario eval suite (writes `evals/reports/latest.md` and `latest.json`):

```bash
pnpm eval
```

- Requires `EVAL_DATABASE_URL` distinct from `DATABASE_URL`.
- For single-DB local testing: `pnpm eval -- --allow-shared-db` (deletes only that run's rows in `try/finally`).
- Skip optional LLM-as-a-judge rubric: `pnpm eval -- --no-judge`.

## Data & Engineering Decisions

- `docs/` — 24 unmodified client documents loaded via an explicit allowlist (no vector RAG).
- `orders.csv` — unmodified 72-row export, normalized idempotently to 70 orders on seed.
- [DECISIONS.md](./DECISIONS.md) — ambiguities, data anomalies, scope trade-offs, and cost estimates.
