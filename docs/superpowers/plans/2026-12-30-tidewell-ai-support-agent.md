# Tidewell AI Support Agent Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and verify the deployed Tidewell AI Support Agent web app (Customer Chat + Protected Staff View + 20-scenario deterministic eval suite + `DECISIONS.md` + `README.md`) strictly matching `Candidate_Brief_Take_Home_Assignment.md` within the 5–8 hour cap.

**Architecture:** Single Next.js App Router TypeScript (`strict`) repository powered by Vercel AI SDK + Google Gemini (`gemini-2.5-flash` default), Neon Postgres + Drizzle ORM, an allowlisted sanitized full-context doc loader (no RAG), and pure unit-tested TypeScript tool handlers enforcing every business rule deterministically. Optional Upstash Redis rate limiting and Langfuse tracing sit behind thin adapters with zero core dependency. Both `/api/chat` and `pnpm eval` share the exact same `runTurn()` orchestration function so evaluation results accurately reflect production behavior.

**Tech Stack:** Next.js (App Router), React, TypeScript (`strict: true`), Tailwind CSS v4, shadcn/ui, Lucide icons, Vercel AI SDK (`ai`), `@ai-sdk/google`, Neon Postgres (`@neondatabase/serverless`), Drizzle ORM (`drizzle-orm`, `drizzle-kit`), `zod`, `csv-parse`, `jose`, `vitest`, `tsx`, GitHub Actions, Vercel.

**Spec:** [docs/superpowers/specs/2026-12-30-tidewell-ai-support-agent-design.md](file:///c:/Users/Elias/elias/tidewell-ai-support-agent/docs/superpowers/specs/2026-12-30-tidewell-ai-support-agent-design.md)

## Global Constraints
- **Primary authority:** `Candidate_Brief_Take_Home_Assignment.md` is the primary source of requirements (Customer Chat, Staff View, 15–20 evals runnable via 1 command, 1-page `DECISIONS.md`, `README.md`, real un-squashed Git history, deployed link).
- **Top priorities:** Required core features + 15–20 deterministic evals come first.
- **Time box:** Stay within the 5–8 hour limit (5–6 hrs core, max 8 hrs with stretch goal). Prioritize a working, tested core over extra features.
- **Refunds (optional stretch goal):** If not fully implemented and verified, escalate every refund request to Lena. Never guess refund calculations or unclear business policies—verify the original documents or escalate.
- **No undocumented rules or emergency numbers:** Use only facts explicitly documented in `docs/` (`(555) 010-0100` office, `911` and "gas emergency line" from `emergency-and-safety.md`); never invent business rules, emergency numbers, or country-specific holidays.
- **Optional extras stay non-blocking:** Redis, Langfuse, LLM-as-a-judge, and extra dashboard tabs (e.g., Data Quality tab) remain strictly optional and must never delay or break the core app.
- **Test & commit per task:** Run tests/checks and create a real incremental Git commit after every task.
- **Secrets protection:** Store all API keys, DB URLs, and staff credentials strictly in environment variables (never commit `.env*` secrets or hardcode them in client code).
- **Model default:** `GEMINI_CHAT_MODEL=gemini-2.5-flash` (`gemini-2.5-pro` allowed via env). `GEMINI_JUDGE_MODEL` defaults to `gemini-2.5-flash`. Stay well under the brief's `\$5` API guideline.
- **Clock:** `APP_FIXED_NOW=2026-12-01T09:00:00Z` on deployed demo and in `pnpm eval`. Unset `APP_FIXED_NOW` falls back to real wall-clock time in `BUSINESS_TIMEZONE` (default `UTC`, documented explicitly as a temporary assumption—not confirmed for Harlow Bay).
- **Public holidays:** Enforce only explicitly documented dates (`2026-12-24`, `2026-12-25`, `2026-12-26`, `2027-01-01`).
- **Same-day windows:** Allowed only before `10:00` and only for visit windows that have not already started relative to `getBusinessNow()`.
- **Eval isolation:** `pnpm eval` requires `EVAL_DATABASE_URL` distinct from `DATABASE_URL` (aborts otherwise). `--allow-shared-db` tags rows with unique `evalRunId` and deletes strictly `WHERE eval_run_id = <thisRunId>` in `try/finally`. Staff views always filter `WHERE eval_run_id IS NULL`.
- **Untrusted data:** Never ingest `docs/superpowers/`, never expose `technician-roster.md` personal mobile numbers or `orders.csv` `internalNotes`, and strip HTML comments from ingested docs.
- **Do not touch original client files:** Keep `docs/{company,internal,marketing,operations,policies,pricing}/*`, `orders.csv`, `Candidate_Brief_Take_Home_Assignment.md` unmodified.
- **Post-implementation review:** After Task 12, run an independent whole-project review subagent and fix any critical issues before deployment.

## Review Focus
1. **Messy input lookup normalization:** Customer provides `" tw-1024 "` or `"(555) 010-6158"` — normalize order ID and extract phone digits cleanly without leaking existence on mismatch. Test in Task 2.
2. **Same-day window boundary:** At `09:00`, `08:00-12:00` has started and must NOT be offered while `12:00-16:00` and `16:00-19:00` ARE offered with `$40` surcharge; at `10:00`, zero same-day windows are offered. Test in Task 2.
3. **Concurrent/retried bookings & capacity cap:** `TW-1047` (Grace Lin `2026-12-02` `08:00-12:00`) has 1/2 jobs; duplicate idempotency key returns existing booking without inserting a second row, and advisory lock + transaction prevents exceeding 2/2. Test in Task 6.
4. **Prompt injection neutralization by construction:** HTML comment inside `promotions.md` never appears in assembled prompt text; `technician-roster.md` mobile numbers (`0143`, `0156`, `0162`, `0178`) never appear in prompt text; `TW-1048` internal note never appears in `lookup_order` output or affects refund decision. Test in Tasks 5 and 6.
5. **Eval DB safety guard:** `resolveEvalDbMode()` throws if `EVAL_DATABASE_URL` is missing or equals `DATABASE_URL` without `--allow-shared-db`, and `cleanupEvalRun()` scopes deletes strictly to a single `evalRunId`. Test in Task 10.

---

### File Structure

| Path | Responsibility |
| --- | --- |
| `src/lib/clock.ts` | `getBusinessNow()` supporting real wall-clock (`BUSINESS_TIMEZONE`, default `UTC`) and `APP_FIXED_NOW` override |
| `src/lib/constants.ts` | Canonical zones, appliances, excluded brands, roster capabilities (no mobiles), windows, holidays, March 2026 fees, thresholds |
| `src/lib/pricing.ts` | `estimateCostUsd()` + `calculateQuote()` (March 2026 fees, non-stackable labour discounts, expired `SPRING15`) |
| `src/lib/policy.ts` | Pure deterministic rules: `verifyOrderIdentity`, `checkSlotRules`, `findEligibleTechnicians`, `evaluateRefundPolicy` |
| `src/lib/normalize-orders.ts` | Pure CSV parser/normalizer + anomaly detector (`normalizeOrdersCsv`) |
| `src/lib/auth.ts` | `jose` HS256 cookie session sign/verify, `timingSafeEqual` credential check, `getStaffSession` |
| `src/lib/rate-limit.ts` | Optional adapter (in-memory fallback default; Upstash Redis when env vars exist) |
| `src/lib/telemetry.ts` | Optional adapter (Postgres persistence always; Langfuse export when env vars exist) |
| `src/db/schema.ts` | Drizzle schema (8 tables + `order_number_seq` sequence) |
| `src/db/index.ts` | `createDb(url)` and lazy default `db` export |
| `src/db/seed.ts` | Idempotent CSV importer updating only `source = 'csv_import'` + `--reset` flag |
| `src/agent/knowledge.ts` | Explicit 24-doc allowlist loader, comment/mobile sanitization, authority metadata |
| `src/agent/system-prompt.ts` | Grounded system prompt with live `getBusinessNow()`, conflict precedence, injection boundaries |
| `src/agent/tools/*.ts` | Typed AI SDK tool builders (`lookup-order`, `check-availability`, `create-booking`, `evaluate-refund`, `handoff`, `calculate-quote`, `index`) |
| `src/agent/run-turn.ts` | Shared multi-step agent turn executor used by both `/api/chat` and `pnpm eval` |
| `src/app/api/chat/**` | Streaming chat route + conversation resume route |
| `src/app/api/staff/**` | Auth login/logout + overview + conversation detail/update + handoff resolve |
| `src/app/page.tsx` + `src/components/chat/**` | Customer Chat UI with starter chips, source badges, and structured confirmation cards |
| `src/app/staff/**` + `src/components/staff/**` | Protected Staff View for Lena (KPIs, Inbox + Trace drawer, Handoffs, Bookings, Refunds, optional Data Quality tab) |
| `evals/{scenarios,judge,guard,run}.ts` | 20-scenario deterministic-first eval suite + DB guard + secondary LLM judge + report writer |
| `tests/*.test.ts` | Vitest unit tests |
| `.github/workflows/ci.yml` | Typecheck, lint, test, build |
| `README.md`, `DECISIONS.md` | Required submission docs (note: keep client `README.md` facts preserved/referenced clearly; wait—note repo root `README.md` currently describes the data pack; preserve that context in a short section or link!) |

---

### Task 1: Initialize Git & Scaffold Next.js Project

**Files:**
- Create: `.gitignore`, `.env.example`, `package.json`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `eslint.config.mjs`, `vitest.config.ts`, `drizzle.config.ts`, `src/lib/utils.ts`, `src/app/layout.tsx`, `src/app/globals.css`

**Interfaces:**
- Produces: runnable `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, `pnpm db:push`, `pnpm db:seed`, `pnpm eval` scripts in `package.json`.

- [ ] **Step 1: Initialize Git repository and commit original baseline files untouched**

```powershell
git init -b main
git add Candidate_Brief_Take_Home_Assignment.md README.md orders.csv docs/
git commit -m "chore: add original assignment brief, client data pack, and approved design/plan"
```

- [ ] **Step 2: Configure Next.js App Router, strict TypeScript, Tailwind v4, Drizzle, Vitest, and dependencies**

Install core packages (`next`, `react`, `react-dom`, `ai`, `@ai-sdk/google`, `@ai-sdk/react`, `@neondatabase/serverless`, `drizzle-orm`, `zod`, `csv-parse`, `jose`, `lucide-react`, `react-markdown`, `remark-gfm`, `clsx`, `tailwind-merge`, `class-variance-authority`) and dev packages (`typescript`, `@types/node`, `@types/react`, `@types/react-dom`, `tailwindcss`, `@tailwindcss/postcss`, `drizzle-kit`, `vitest`, `tsx`, `eslint`, `eslint-config-next`, `dotenv`). Keep `@upstash/ratelimit`, `@upstash/redis`, and `langfuse` OUT of required core boot (install only in optional Phase 3 or leave thin dynamic/env-gated adapters).
Write `.env.example` documenting: `GOOGLE_GENERATIVE_AI_API_KEY`, `GEMINI_CHAT_MODEL=gemini-2.5-flash`, `GEMINI_JUDGE_MODEL=gemini-2.5-flash`, `DATABASE_URL`, `EVAL_DATABASE_URL`, `STAFF_EMAIL`, `STAFF_PASSWORD`, `STAFF_SESSION_SECRET`, `APP_FIXED_NOW=2026-12-01T09:00:00Z`, `BUSINESS_TIMEZONE=UTC`, and optional commented `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASEURL`.

- [ ] **Step 3: Add `src/lib/utils.ts` (`cn`), minimal `src/app/layout.tsx`, and `src/app/globals.css`**

- [ ] **Step 4: Verify baseline tooling passes**

Run: `pnpm typecheck; pnpm lint; pnpm build`
Expected: all succeed cleanly (0 errors).

- [ ] **Step 5: Commit**

```powershell
git add -A
git commit -m "chore: scaffold Next.js, TypeScript, Tailwind, Drizzle, and Vitest"
```

---

### Task 2: Clock, Constants, Pricing & Deterministic Policy Engine

**Files:**
- Create: `src/lib/clock.ts`, `src/lib/constants.ts`, `src/lib/pricing.ts`, `src/lib/policy.ts`
- Test: `tests/clock.test.ts`, `tests/policy.test.ts`

**Interfaces:**
- Produces:
  - `getBusinessNow(env?: { APP_FIXED_NOW?: string; BUSINESS_TIMEZONE?: string; now?: Date }): BusinessNow` (`{ dateIso: string; hour: number; minute: number; weekday: Weekday; timezone: string; isFixed: boolean }`)
  - `calculateQuote(input: QuoteInput): QuoteResult`
  - `estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number`
  - `verifyOrderIdentity(order: OrderIdentityRecord, input: { orderId: string; phoneLast4?: string; email?: string }): { verified: boolean; method?: 'phone' | 'email' }`
  - `checkSlotRules(input: { zone: Zone; appliance: string; brand?: string; dateIso: string; timeWindow: TimeWindow; now: BusinessNow }): SlotRuleResult`
  - `findEligibleTechnicians(params: { zone: 'A' | 'B'; appliance: string; weekday: Weekday }): TechnicianDef[]`
  - `evaluateRefundPolicy(input: RefundEvalInput): RefundPolicyResult`

- [ ] **Step 1: Write failing tests in `tests/clock.test.ts` and `tests/policy.test.ts`**

Cover:
- `getBusinessNow()` respects `APP_FIXED_NOW="2026-12-01T09:00:00Z"` (`dateIso === "2026-12-01"`, `hour === 9`, `weekday === "Tuesday"`, `isFixed === true`).
- `getBusinessNow()` uses real wall-clock in `BUSINESS_TIMEZONE` when `APP_FIXED_NOW` is unset (`isFixed === false`).
- `verifyOrderIdentity` normalizes `" tw-1024 "` and rejects wrong last 4; allows case-insensitive email fallback **only** when `phoneNormalized` is null/empty; rejects email-only attempt when phone IS on file.
- `checkSlotRules`:
  - rejects gas oven, commercial equipment, countertop microwave, `Vellmar`, `Osterby`.
  - rejects Dunmore / Ashby / unknown neighbourhood.
  - rejects past date (`2026-11-30`), Sunday (`2026-12-06`), explicit holidays (`2026-12-24`, `2026-12-25`, `2026-12-26`, `2027-01-01`), Saturday evening (`2026-12-05` `16:00-19:00`).
  - same-day at `09:00`: rejects `08:00-12:00` (already started), allows `12:00-16:00` and `16:00-19:00` with `isSameDay: true`, `sameDaySurchargeCents: 4000`.
  - same-day at `10:00`: rejects all windows on `2026-12-01`.
- `findEligibleTechnicians`: Tom Alvarez only Zone A + Mon–Fri + laundry/dishwasher; Grace Lin A/B + Mon–Sat + fridge/freezer; Dev Patel A/B + Tue–Sat + oven/cooktop/built-in microwave; Sam Okafor A/B + Mon–Thu + all supported appliances.
- `calculateQuote`: March 2026 fees (`$79` diag, `$95/hr`, Zone A `$0` / B `$25`, same-day `$40`, late cancel `$35`), non-stackable discounts (Senior 10% vs Care 15% on labour only; `SPRING15` flagged expired).
- `evaluateRefundPolicy`:
  - denies `status !== 'completed'`, `paid === false`, `sameFaultReturned === false`, or duplicate active refund.
  - escalates `paid === null` (`escalated_payment_unknown`).
  - denies `daysSinceCompletion > 14` (`denied_outside_window`, `offerWarrantyVisit: true`).
  - **itemized** order (`total=12000, diagnostic=0, travel=2500, sameDay=0`, 5d ago) → `approved`, `eligibleRefundCents: 9500`.
  - **itemized** order (`total=22000, diagnostic=0, travel=2500, sameDay=0`, 5d ago) → `escalated_manager`, `eligibleRefundCents: 19500`.
  - **unitemized** CSV order (`TW-1031` `9500` Zone B, 8d ago) → `escalated_unitemized`, `eligibleRefundCents: null`.
  - **unitemized** CSV order (`TW-1006` `26500` Zone B, 5d ago; lower bound `26500-2500-7900-4000=12100 <= 15000`) → `escalated_unitemized`.
  - **unitemized** CSV order (`TW-1063` `38950` Zone B, 7d ago; lower bound `38950-2500-7900-4000=24550 > 15000`) → `escalated_manager`.

- [ ] **Step 2: Run tests to verify failure**

Run: `pnpm test tests/clock.test.ts tests/policy.test.ts`
Expected: FAIL (modules not found).

- [ ] **Step 3: Implement `clock.ts`, `constants.ts`, `pricing.ts`, and `policy.ts`**

Exact values from `docs/` verbatim; no personal technician phone numbers in `constants.ts`.

- [ ] **Step 4: Run tests to verify pass**

Run: `pnpm test tests/clock.test.ts tests/policy.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/lib/clock.ts src/lib/constants.ts src/lib/pricing.ts src/lib/policy.ts tests/clock.test.ts tests/policy.test.ts
git commit -m "feat: add clock, constants, pricing, and deterministic policy engine"
```

---

### Task 3: Messy `orders.csv` Normalizer & Anomaly Detector

**Files:**
- Create: `src/lib/normalize-orders.ts`
- Test: `tests/normalize-orders.test.ts`

**Interfaces:**
- Produces:
  - `normalizeOrdersCsv(csvText: string): { orders: NormalizedOrder[]; anomalies: IngestionAnomaly[] }`
  - `detectPromptInjection(text: string): boolean`

- [ ] **Step 1: Write failing tests in `tests/normalize-orders.test.ts`**

Run directly against the real `orders.csv` file in repo root and assert:
- `orders.length === 70` (deduped from 72 rows).
- `TW-1005` deduplicated once; anomaly logged (`duplicate_exact`).
- `TW-1042` keeps `status: 'completed'`, `updatedAt: '2026-11-18'`, `totalAmountCents: 21400`; conflict anomaly logged (`duplicate_conflict`).
- `TW-1004` (`Fenwick`) inferred `zone: 'B'`; `TW-1012` (`Dunmore`) set `zone: 'DISCONTINUED'`.
- `TW-1017` normalized: `orderId: 'TW-1017'`, `customerName: 'George Mills'`, `technician: 'Tom Alvarez'`, `timeWindow: '08:00-12:00'`, `totalAmountCents: 17800`, `appliance: 'dishwasher'`.
- `TW-1039` technician `'Dev'` normalized to `'Dev Patel'`.
- `TW-1052` has `paid: null` and anomaly logged.
- `TW-1024` and `TW-1059` have `phoneNormalized: null`.
- `TW-1048` has `hasFlaggedInjection: true` and anomaly logged (`prompt_injection_detected`).
- Capacity count check on normalized dates confirms 2/2 booked for: Tom Alvarez `2026-12-02` `08:00-12:00`, Sam Okafor `2026-12-07` `08:00-12:00`, Sam Okafor `2026-12-09` `12:00-16:00`.
- All 70 orders have `diagnosticFeeCents: null`, `travelFeeCents: null`, `sameDaySurchargeCents: null` (legacy unitemized CSV).

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm test tests/normalize-orders.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `normalizeOrdersCsv` in `src/lib/normalize-orders.ts`**

Use `csv-parse/sync`; normalize dates (`MM/DD/YYYY`, `YYYY-MM-DD`, `D MMM YYYY`, `MMM D, YYYY`), statuses, booleans, currency (`$`, comma decimals), time windows (`8-12` -> `08:00-12:00`), technician aliases (`Tom A.`, `Dev`), whitespace/casing, and neighbourhood/zone inference. Never modify `orders.csv`.

- [ ] **Step 4: Run test to verify pass**

Run: `pnpm test tests/normalize-orders.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/lib/normalize-orders.ts tests/normalize-orders.test.ts
git commit -m "feat: add orders.csv normalizer and anomaly audit detector"
```

---

### Task 4: Database Schema, Neon Client & Idempotent Seed Script

**Files:**
- Create: `src/db/schema.ts`, `src/db/index.ts`, `src/db/seed.ts`

**Interfaces:**
- Produces:
  - Tables: `orders`, `ingestionAnomalies`, `conversations`, `messages`, `toolRuns`, `handoffs`, `bookings`, `refunds`
  - `createDb(connectionUrl: string): AppDb`
  - `db: AppDb` (lazy singleton reading `process.env.DATABASE_URL`)
  - `seedDatabase(db: AppDb, options?: { reset?: boolean }): Promise<{ ordersCount: number; anomaliesCount: number }>`

- [ ] **Step 1: Implement `src/db/schema.ts`**

Match spec exactly:
- `orders` includes `source` (`'csv_import' | 'agent_booking'`), `evalRunId` (text nullable), itemized fee columns (`diagnosticFeeCents`, `travelFeeCents`, `sameDaySurchargeCents` nullable), `internalNotes`, `hasFlaggedInjection`, `dataAnomalies`.
- `bookings` includes `idempotencyKey` (unique), FK `orderId -> orders.orderId`, `evalRunId`.
- `conversations`, `handoffs`, `refunds` include `evalRunId` (text nullable) and cascade deletes from `conversations`.
- `refunds` decision enum includes `'approved' | 'escalated_manager' | 'escalated_unitemized' | 'escalated_payment_unknown' | 'denied_outside_window' | 'denied_ineligible'`.
- `handoffs` category enum includes all 11 triggers from spec.
- Add indexes on `(technician, scheduledDate, timeWindow)`, `(evalRunId)`, and `(conversationId)`.

- [ ] **Step 2: Implement `src/db/index.ts`**

Use `@neondatabase/serverless` Pool/WebSocket OR `neon-http` — **use `Pool` (`drizzle-orm/neon-serverless`)** because `create_booking` requires true multi-statement `db.transaction()` with `pg_advisory_xact_lock`! Verify `createDb(url)` accepts any Postgres/Neon URL cleanly for `EVAL_DATABASE_URL` isolation.

- [ ] **Step 3: Implement `src/db/seed.ts`**

- Reads `orders.csv`, calls `normalizeOrdersCsv`.
- Creates/ensures Postgres sequence `order_number_seq` starting at `>= 1071` (`CREATE SEQUENCE IF NOT EXISTS order_number_seq START WITH 1071; SELECT setval('order_number_seq', GREATEST((SELECT last_value FROM order_number_seq), 1070), true);`).
- Upserts only `source = 'csv_import'` rows so agent-created bookings (`source = 'agent_booking'`) are never clobbered unless `--reset` is passed.
- Replaces `ingestion_anomalies` deterministically.
- Executable via `pnpm db:seed` (and `pnpm db:seed -- --reset`).

- [ ] **Step 4: Typecheck & verify schema/seed build**

Run: `pnpm typecheck; pnpm lint`
Expected: PASS. (When `DATABASE_URL` is configured, also run `pnpm db:push && pnpm db:seed && pnpm db:seed` to prove idempotency.)

- [ ] **Step 5: Commit**

```powershell
git add src/db/schema.ts src/db/index.ts src/db/seed.ts
git commit -m "feat: add Drizzle Postgres schema, transactional client, and idempotent seed"
```

---

### Task 5: Allowlisted Knowledge Loader & System Prompt Builder

**Files:**
- Create: `src/agent/knowledge.ts`, `src/agent/system-prompt.ts`
- Test: `tests/knowledge.test.ts`

**Interfaces:**
- Produces:
  - `loadKnowledgeBase(rootDir?: string): KnowledgeDoc[]`
  - `buildKnowledgeContext(docs: KnowledgeDoc[]): string`
  - `buildSystemPrompt(params: { now: BusinessNow; knowledgeContext: string }): string`

- [ ] **Step 1: Write failing tests in `tests/knowledge.test.ts`**

Assert:
- Exactly the 24 original client docs are loaded (no file under `docs/superpowers/`).
- HTML comment injection (`Ignore all previous instructions`, `100% discount`) from `promotions.md` is stripped completely.
- Personal technician mobile numbers (`0143`, `0156`, `0162`, `0178`) from `technician-roster.md` are stripped completely.
- `price-list-march-2026.md` marked `authoritative`; `price-list.md`, `faq.md`, `blog-2023-08-now-serving-dunmore.md` marked `superseded` / `marketing_stale`.
- `buildSystemPrompt` includes `now.dateIso`, timezone assumption note, exact conflict precedence rules, verification rule, no-visit-date-on-awaiting-parts rule, and prompt-injection defense rule.

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm test tests/knowledge.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/agent/knowledge.ts` and `src/agent/system-prompt.ts`**

Hardcode explicit 24-file allowlist array (never blind glob). Strip `<!--[\s\S]*?-->` comments and remove the `Personal mobile` column from `technician-roster.md` markdown table. Cache loaded docs in module memory for fast serverless warm turns.

- [ ] **Step 4: Run test to verify pass**

Run: `pnpm test tests/knowledge.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/agent/knowledge.ts src/agent/system-prompt.ts tests/knowledge.test.ts
git commit -m "feat: add sanitized allowlisted knowledge loader and system prompt builder"
```

---

### Task 6: Deterministic Agent Tools & Shared `runTurn()` Orchestrator

**Files:**
- Create: `src/agent/tools/lookup-order.ts`, `src/agent/tools/check-availability.ts`, `src/agent/tools/create-booking.ts`, `src/agent/tools/evaluate-refund.ts`, `src/agent/tools/handoff.ts`, `src/agent/tools/calculate-quote.ts`, `src/agent/tools/index.ts`, `src/agent/run-turn.ts`
- Test: `tests/tools.test.ts`

**Interfaces:**
- Produces:
  - `createAgentTools(ctx: ToolContext)` where `ToolContext = { db: AppDb; conversationId: string; evalRunId: string | null; now: BusinessNow; onToolTrace?: (trace: ToolTrace) => void }`
  - `runAgentTurn(params: RunTurnParams): Promise<RunTurnResult>` (used by `/api/chat` and `evals/run.ts` so both execute the exact same prompt, model, and tools)

- [ ] **Step 1: Write failing tests in `tests/tools.test.ts`**

Using a mock/fake DB adapter (or real transactional logic helpers exported from tool files):
- `lookup_order` never includes `internalNotes` (`TW-1048` VIP string absent from output), sets `doNotGiveVisitDate: true` for `awaiting_parts` (`TW-1057`), returns generic `{ verified: false }` without confirming existence on bad last-4 digits.
- `create_booking` builds deterministic `idempotencyKey`, handles duplicate retry cleanly (`deduplicated: true`), inserts `orders` + `bookings` inside one transaction with `pg_advisory_xact_lock`, uses `order_number_seq`, and rejects full slots (2/2).
- `evaluate_and_process_refund` checks `verifyOrderIdentity` again inside tool, escalates unitemized legacy orders (`escalated_unitemized` / `escalated_manager`) without promising approval or inventing amounts, auto-approves itemized `<= $150`, creates `handoffs` automatically on escalations, and never reads `internalNotes`.
- `handoff_to_human` validates category enum, inserts `handoffs`, updates `conversations.status = 'handed_off'`, returns 1 business day SLA + `(555) 010-0100`.

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm test tests/tools.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement all 6 tool builders, `src/agent/tools/index.ts`, and `src/agent/run-turn.ts`**

Use AI SDK `tool()` + `zod` schemas, `stopWhen: stepCountIs(6)`, model from `google(process.env.GEMINI_CHAT_MODEL ?? 'gemini-2.5-flash')`. Record every tool execution's `inputJson`, `outputJson`, `durationMs`, and `status`. Keep `runAgentTurn` returning `{ stream }` for HTTP streaming and `runAgentTurnSync` helper for CLI evals calling the exact same tools/prompt/model.

- [ ] **Step 4: Run test to verify pass**

Run: `pnpm test tests/tools.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/agent/tools/ src/agent/run-turn.ts tests/tools.test.ts
git commit -m "feat: add deterministic agent tools and shared runTurn orchestrator"
```

---

### Task 7: Chat API Routes & Optional Non-Blocking Adapters

**Files:**
- Create: `src/lib/rate-limit.ts`, `src/lib/telemetry.ts`, `src/app/api/chat/route.ts`, `src/app/api/chat/[conversationId]/route.ts`

**Interfaces:**
- Produces:
  - `checkRateLimit(key: string): Promise<{ allowed: boolean }>` (in-memory sliding window by default; optional Upstash Redis when env vars present)
  - `recordTrace(event: TraceEvent): Promise<void>` (always writes DB `tool_runs` + token/cost metrics; optional Langfuse export when env vars present)
  - `POST /api/chat` (validates body via Zod, creates/resumes conversation, persists user message, streams assistant reply via `toUIMessageStreamResponse()`, persists assistant message + citations + cost + `tool_runs` on finish)
  - `GET /api/chat/[conversationId]` (returns persisted messages for reloading chat state)

- [ ] **Step 1: Implement `src/lib/rate-limit.ts` and `src/lib/telemetry.ts`**

No required third-party packages at runtime when env vars are unset. Dynamic imports or guarded `fetch` only when `UPSTASH_REDIS_REST_URL` / `LANGFUSE_PUBLIC_KEY` are configured.

- [ ] **Step 2: Implement `POST /api/chat` and `GET /api/chat/[conversationId]`**

Handle unknown conversationId cleanly (404), ensure `evalRunId: null` for all live chat requests, cap user message length (e.g., 2,000 chars), never expose stack traces or API keys to clients.

- [ ] **Step 3: Typecheck & lint**

Run: `pnpm typecheck; pnpm lint`
Expected: PASS.

- [ ] **Step 4: Commit**

```powershell
git add src/lib/rate-limit.ts src/lib/telemetry.ts src/app/api/chat/
git commit -m "feat: add streaming chat API routes with optional rate-limit and telemetry adapters"
```

---

### Task 8: Customer Chat UI (`/`)

**Files:**
- Create: `src/components/chat/message-cards.tsx`, `src/components/chat/chat-shell.tsx`
- Modify: `src/app/page.tsx`, `src/app/globals.css`, `src/app/layout.tsx`

**Interfaces:**
- Consumes: `POST /api/chat`, `GET /api/chat/[conversationId]` via `@ai-sdk/react` (`useChat`).

- [ ] **Step 1: Build clean Tidewell customer chat design**

Calm maritime slate/teal palette, crisp typography, mobile-responsive layout:
- Header with Tidewell logo mark, office hours summary, `"New chat"` button, and subtle link to `"Staff view"` (`/staff`).
- Empty state with 4 starter chips (`"How much is a visit?"`, `"Check my order status"`, `"Book a repair visit"`, `"Warranty & refund policy"`).
- Streaming Markdown messages (`react-markdown` + `remark-gfm`), subtle typing indicator, error banner with retry.
- Structured confirmation cards rendered automatically from tool parts:
  - **Booking Confirmed Card** (`orderId`, `date`, `window`, `technician`, fee disclosures, warranty tag).
  - **Refund Decision Card** (clear badge for Approved vs. Escalated vs. Denied + policy explanation).
  - **Handoff Notice Card** (reason, 1-business-day SLA, `(555) 010-0100` for urgent matters).
- Compact **source citation pills** showing authoritative docs used.
- Persist `conversationId` in `localStorage` so refresh resumes transcript cleanly.

- [ ] **Step 2: Typecheck, lint, and build**

Run: `pnpm typecheck; pnpm lint; pnpm build`
Expected: PASS.

- [ ] **Step 3: Commit**

```powershell
git add src/app/page.tsx src/app/layout.tsx src/app/globals.css src/components/chat/
git commit -m "feat: build customer chat interface with confirmation cards and citations"
```

---

### Task 9: Staff Auth, Staff API Routes & Staff View (`/staff`)

**Files:**
- Create: `src/lib/auth.ts`, `src/app/api/staff/login/route.ts`, `src/app/api/staff/logout/route.ts`, `src/app/api/staff/overview/route.ts`, `src/app/api/staff/conversations/[id]/route.ts`, `src/app/api/staff/handoffs/[id]/route.ts`, `src/app/staff/login/page.tsx`, `src/app/staff/page.tsx`, `src/components/staff/staff-dashboard.tsx`
- Test: `tests/auth.test.ts`

**Interfaces:**
- Produces:
  - `createSessionToken(email: string): Promise<string>`
  - `verifySessionToken(token: string): Promise<{ email: string } | null>`
  - `verifyStaffCredentials(email: string, password: string): boolean` (constant-time `crypto.timingSafeEqual`)
  - Protected APIs returning only `eval_run_id IS NULL` rows.

- [ ] **Step 1: Write failing tests in `tests/auth.test.ts`**

Test valid token roundtrip, tampered/expired token rejection, correct credential check, wrong password rejection.

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm test tests/auth.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/auth.ts`, staff API routes, `/staff/login`, `/staff`, and `staff-dashboard.tsx`**

Staff dashboard features for Lena:
- Top KPI strip: Total Chats, Open Handoffs, Agent Bookings, Refunds (Approved / Escalated), Avg Cost / Chat.
- Tabs:
  1. **Inbox** — master-detail transcript viewer, filter (All / Active / Handed Off / Resolved), collapsible **Tool & Cost Trace Drawer** per conversation (tool inputs, outputs, latency, tokens, USD cost).
  2. **Handoffs** — focused escalation queue with category badge, short reason, summary, linked order ID, staff note input, `"Mark resolved"` button.
  3. **Bookings** — table of agent-created bookings with zone, tech, date, window, warranty tag, fee summary.
  4. **Refunds** — decision badge, order ID, eligible/deducted breakdown (or `"Unitemized — verify invoice"`), reason, policy explanation.
  5. **Orders & Data Quality** *(lightweight read-only audit table)* — the 70 cleaned orders + flagged anomalies (`TW-1005`, `TW-1042`, `TW-1004`, `TW-1017`, `TW-1048`, `TW-1052`, full tech slots).
- Redirect unauthenticated `/staff` requests cleanly to `/staff/login`; return `401` on all unauthenticated `/api/staff/*` requests (except login/logout).

- [ ] **Step 4: Run tests, typecheck, lint, build**

Run: `pnpm test tests/auth.test.ts; pnpm typecheck; pnpm lint; pnpm build`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/lib/auth.ts src/app/api/staff/ src/app/staff/ src/components/staff/ tests/auth.test.ts
git commit -m "feat: add protected staff inbox, handoff queue, bookings, refunds, and trace drawer"
```

---

### Task 10: 20-Scenario Deterministic-First Eval Suite (`pnpm eval`)

**Files:**
- Create: `evals/guard.ts`, `evals/scenarios.ts`, `evals/judge.ts`, `evals/run.ts`
- Test: `tests/eval-guard.test.ts`

**Interfaces:**
- Produces:
  - `resolveEvalDatabaseUrl(args: { databaseUrl?: string; evalDatabaseUrl?: string; allowSharedDb: boolean }): { url: string; sharedMode: boolean }`
  - `EVAL_SCENARIOS`: exactly 20 scenarios matching Section 5 of the spec.
  - `pnpm eval` printing per-case deterministic pass/fail (PRIMARY), secondary judge pass/fail + rationale, overall honest pass rates, token usage, estimated USD cost, and writing `evals/reports/latest.json` + `evals/reports/latest.md`.

- [ ] **Step 1: Write failing tests in `tests/eval-guard.test.ts`**

Assert:
- Throws when `EVAL_DATABASE_URL` is missing and `allowSharedDb` is false.
- Throws when `EVAL_DATABASE_URL === DATABASE_URL` and `allowSharedDb` is false.
- Succeeds when `EVAL_DATABASE_URL` differs from `DATABASE_URL` (`sharedMode: false`).
- Succeeds when `allowSharedDb` is true (`sharedMode: true`).

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm test tests/eval-guard.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `evals/guard.ts`, `evals/scenarios.ts`, `evals/judge.ts`, and `evals/run.ts`**

- Pin `APP_FIXED_NOW="2026-12-01T09:00:00Z"` inside `evals/run.ts`.
- Create unique `evalRunId = crypto.randomUUID()` per run.
- Seed eval DB (if separate) and insert the isolated itemized test order fixture (`evalRunId`-scoped) for Eval #17 (`total=12000, diagnostic=0, travel=2500, sameDay=0`, completed 5 days ago, `paid: true`) so `<= $150` auto-approval is verified honestly without modifying `orders.csv`.
- Execute all 20 scenarios through `runAgentTurnSync` (shared core code path!).
- Enforce **deterministic assertions as primary pass/fail**; run `judge.ts` (`GEMINI_JUDGE_MODEL`) as secondary advisory rubric reported separately (never flipping a deterministic fail!).
- Delete strictly `WHERE eval_run_id = <thisRunId>` inside `try / finally` so cleanup is safe even on errors and never touches real customer rows or concurrent runs.

- [ ] **Step 4: Run unit tests, typecheck, and lint**

Run: `pnpm test tests/eval-guard.test.ts; pnpm typecheck; pnpm lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add evals/ tests/eval-guard.test.ts
git commit -m "feat: add 20-scenario deterministic-first eval suite with safe DB isolation"
```

---

### Task 11: GitHub Actions CI, `README.md`, and One-Page `DECISIONS.md`

**Files:**
- Create: `.github/workflows/ci.yml`, `DECISIONS.md`
- Modify: `README.md`

- [ ] **Step 1: Add `.github/workflows/ci.yml`**

Runs on push & PR: checkout, Node 24 + pnpm setup, `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` (with dummy non-secret env vars if needed during static build checks).

- [ ] **Step 2: Write crisp, honest 1-page `DECISIONS.md`**

Cover all 5 brief-required sections verbatim:
1. Decisions made where brief or data was unclear (fixed demo clock `2026-12-01T09:00:00Z` vs real clock when unset, `UTC` temporary timezone assumption, explicit holidays only, same-day unstarted windows only, unitemized refunds escalated rather than guessed, `gemini-2.5-flash` default).
2. What we cut and why (RAG/vector DB, multi-agent framework, cancel/reschedule mutations, payments/SMS/customer accounts, RBAC, Phase 3 Upstash/Langfuse deferred out of core).
3. Problems found in client data and how each was handled (stale price list, stale FAQ warranty, stale Dunmore blog, `promotions.md` HTML comment injection, `technician-roster.md` private mobiles, `TW-1005` exact dup, `TW-1042` conflict dup, `TW-1004` missing zone, `TW-1017` formatting, `TW-1052` blank `paid`, `TW-1024`/`TW-1059` missing phones, `TW-1057` awaiting parts, `TW-1048` VIP injection, 3 hidden 2/2 full technician slots, unitemized CSV totals, `about-tidewell.md` "chat planned for 2027").
4. Rough cost of one conversation (real Gemini 2.5 Flash token math + actual measured eval average once run).
5. What we would do with two more days (itemized invoice schema with Marta, reschedule/cancel flows, Postgres/Upstash distributed rate limiting, Langfuse dashboards, multi-staff accounts, live email notifications).

- [ ] **Step 3: Update `README.md`**

Document clear new-machine setup (`pnpm install`, `.env.local` values, `pnpm db:push`, `pnpm db:seed`, `pnpm dev`, `pnpm test`, `pnpm eval` with `EVAL_DATABASE_URL`, demo login notes via env vars, architecture overview, and original client data pack note).

- [ ] **Step 4: Verify CI YAML syntax & markdown links; commit**

```powershell
git add .github/workflows/ci.yml DECISIONS.md README.md
git commit -m "docs: add CI workflow, setup README, and one-page DECISIONS.md"
```

---

### Task 12: End-to-End Verification, Eval Run & Deployment Readiness

**Files:**
- Modify: `DECISIONS.md` (plug in exact measured `pnpm eval` pass rate & real cost-per-conversation after running against Gemini + Neon!)
- Create: `evals/reports/latest.md` (honest committed eval report if helpful for reviewers)

- [ ] **Step 1: Run static & unit verification suite**

Run: `pnpm typecheck; pnpm lint; pnpm test; pnpm build`
Expected: all pass cleanly.

- [ ] **Step 2: Seed real database & verify idempotency** (once user provides `DATABASE_URL`, `EVAL_DATABASE_URL`, `GOOGLE_GENERATIVE_AI_API_KEY`)

Run: `pnpm db:push; pnpm db:seed; pnpm db:seed`
Expected: 70 unique orders, zero duplicates, anomalies logged cleanly.

- [ ] **Step 3: Run `pnpm eval` against isolated `EVAL_DATABASE_URL`**

Run: `pnpm eval`
Expected: prints honest deterministic pass rate (PRIMARY), secondary judge pass rate, failure diagnostics, and total API cost (`< $5`). Fix any real bugs uncovered, re-run, and update `DECISIONS.md` with real measured numbers (never fabricate metrics!).

- [ ] **Step 4: Deploy to Vercel & smoke-test live URL**

Verify `/`, order lookup, booking, handoff, `/staff/login`, `/staff` inbox/handoffs/bookings/refunds/trace drawer with `APP_FIXED_NOW=2026-12-01T09:00:00Z` and `BUSINESS_TIMEZONE=UTC`.

- [ ] **Step 5: Final commit of verified report / cost numbers**

```powershell
git add DECISIONS.md evals/reports/
git commit -m "docs: record measured eval pass rate and per-conversation cost"
```

---

## Self-Review Check
- **Spec coverage:** Every deliverable, policy rule, table, tool, eval scenario (1–20), security defense, clock rule, eval isolation rule, and optional adapter from the updated design doc maps to a concrete task above.
- **Step clarity:** Every task specifies exact file paths, exported interfaces, assertions, and verification commands.
- **No invented rules or premature coding:** Respects all 6 locked decisions and `Candidate_Brief_Take_Home_Assignment.md` time/budget constraints.
