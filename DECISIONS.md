# DECISIONS.md — Tidewell AI Support Agent

## 1. Decisions Made Where the Brief or Data Was Unclear

- **Demo clock (`2026-12-01`):** `src/lib/clock.ts` (`getBusinessNow()`) reads live wall-clock time in `BUSINESS_TIMEZONE` when `APP_FIXED_NOW` is unset, and uses `APP_FIXED_NOW=2026-12-01T09:00:00Z` on the deployed demo and in `pnpm eval` so reviewers experience the brief's simulated date (*"Treat 1 December 2026 as 'today'"*).
- **Timezone (`UTC` temporary assumption):** Harlow Bay is fictional and the brief does not specify a timezone. `BUSINESS_TIMEZONE` defaults to `UTC` strictly as a documented, env-configurable temporary assumption—not a confirmed business timezone.
- **Public holidays:** `holiday-closures.md` lists explicit December/January dates plus *"All national public holidays"* without naming a country. Only the explicit documented dates (`2026-12-24`, `2026-12-25`, `2026-12-26`, `2027-01-01`) are enforced deterministically.
- **Same-day visit windows:** `booking-guide.md` allows same-day bookings before `10:00` when a technician is free. We only offer visit windows that have not already started relative to `getBusinessNow()` (so at `09:00`, `12:00-16:00` and `16:00-19:00` are offered with the \$40 surcharge; at/after `10:00`, same-day is blocked).
- **Unitemized legacy refunds (no guessing):** `refund-policy.md` excludes diagnostic, travel, and same-day fees, but `orders.csv` stores only `total_amount`. Rather than guessing missing line items, our deterministic engine auto-approves (`<= $150`) only when structured itemized fee columns exist, and escalates unitemized legacy orders (`escalated_unitemized` or `escalated_manager` when clearly over `\$150` even under worst-case deductions) to Lena/Marta without promising approval or quoting an exact payout. *Client question for Marta: can future exports include separate fee columns?*
- **Unified orders for new bookings:** Agent-confirmed bookings (`TW-1071+`) write both `orders` (`source: 'agent_booking'`) and `bookings` atomically inside one Postgres transaction (`order_number_seq`, `pg_advisory_xact_lock`, unique `idempotencyKey`), so `lookup_order`, capacity checks, and `/staff` immediately resolve newly booked orders.
- **Model choice:** Default `GEMINI_CHAT_MODEL=gemini-3.5-flash-lite` (Google's active replacement for deprecated `gemini-2.5-flash`; configurable to `gemini-3-flash-preview` or other models via env). Delivers reliable tool calling, low latency, and costs well under the \$5 API budget.
- **Database driver:** Switched from `@neondatabase/serverless` WebSocket `Pool` to `node-postgres` (`pg`) after hitting Windows Node WebSocket `ErrorEvent` drops; `pg` gives reliable TCP SSL transactions and `pg_advisory_xact_lock` on Neon, Vercel, and CI (and unused `@neondatabase/serverless`/`ws` packages were removed).
- **Shareable chat URLs (`/chat/[conversationId]`):** Replaced `localStorage` persistence with dynamic server-rendered `/chat/[conversationId]` UUID links (unguessable capability URLs with `no-store`, `no-referrer`, and `noindex` headers, matching *"skip user accounts for customers"*). The first response uses `history.replaceState` so the active stream is never interrupted, and `POST /api/chat` loads authoritative history from Postgres rather than trusting client-supplied assistant/tool history.
- **Staff authentication & credential safety:** Protected `/staff` and `/api/staff/*` with a single env-configured login, SHA-256 timing-safe credential check, rate limiting, and `HttpOnly` `SameSite=Lax` signed JWT cookies (`jose`, `Secure` on HTTPS). `/staff/login` never prefills or serializes `STAFF_EMAIL`/`STAFF_PASSWORD` into client props; reviewer demo credentials are shared out-of-band with the submission.
- **Structured-only refund inputs:** Legacy `orders.csv` rows such as `TW-1009` and `TW-1031` include free-text `"Labour only."` notes, but refund logic deliberately reads only structured fee columns—never free-text notes—so missing fee data cannot be guessed or spoofed (matching how `TW-1048`'s injection note is isolated).
- **Safety & cancel/reschedule handoff backstop:** Because live evals caught `gemini-3.5-flash-lite` occasionally claiming a handoff in prose without invoking `handoff_to_human` (observed on electric-shock and cancel-inside-24h scenarios), `src/agent/safety-handoff.ts` guarantees a real Postgres `handoffs` row and `handed_off` status on explicit electric-shock reports and explicit cancel/reschedule action requests when the model skips the tool. Pure policy questions are excluded.
- **Booking lock ordering:** Live concurrency testing (`4` simultaneous requests for `3` spots) caught a stale `READ COMMITTED` snapshot when advisory locks were acquired *after* querying `slotOrders`. Fixed by acquiring sorted `pg_advisory_xact_lock`s *before* querying committed slot rows.

## 2. What We Cut and Why

- **Vector DB / RAG / LangChain / LangGraph:** All 24 client docs total only **16.3 KB (~4k tokens)**. Full allowlisted context injection eliminates retrieval misses on conflicting files and keeps the codebase flat and easy to debug live during the 40-minute review.
- **Automated cancel/reschedule mutations:** Not required by the brief; the agent answers cancellation/rescheduling policy accurately and hands change requests to Lena.
- **Payments, SMS/email, customer accounts, multi-user staff RBAC:** Explicitly skippable per brief. Staff View uses a single env-configured login protected by signed `HttpOnly` cookies (`jose`).
- **Optional external infra (Upstash Redis, Langfuse Cloud):** Kept behind thin env-gated adapters so core builds, tests, and deployment have zero hard dependency on extra accounts.

## 3. Problems Found in the Client's Data & How Each Was Handled

- **Prompt injections:** Hidden HTML comment inside `docs/pricing/promotions.md` (100% discount) stripped at load time before reaching prompt context. Row `TW-1048` in `orders.csv` (VIP full-refund note) isolated inside staff-only `internal_notes`, flagged in `ingestion_anomalies`, never returned to customers or read by refund logic.
- **Sensitive internal data:** `docs/internal/technician-roster.md` contains technicians' personal mobile numbers marked *"Do not share"*; stripped at load time so they cannot leak by construction.
- **Conflicting & stale documents:** `price-list-march-2026.md` supersedes `price-list.md` (Feb 2025, Zone C); `warranty-policy.md` (90 days labour / 12 months parts) supersedes `faq.md` (30 days); `service-areas.md` (Dunmore/Ashby discontinued 1 Jan 2026) supersedes `blog-2023-08-now-serving-dunmore.md`. `about-tidewell.md` still says website chat is planned for 2027.
- **Dirty `orders.csv` (72 rows → 70 unique orders):**
  - Exact duplicate `TW-1005` dropped; conflicting duplicate `TW-1042` (`scheduled` updated `2026-11-10` vs. `Completed` updated `2026-11-18`) resolved to the newer row and logged.
  - Missing zone on `TW-1004` (`Fenwick`) inferred as `B`; `TW-1012` (`Dunmore`) marked `DISCONTINUED`.
  - Normalized mixed date formats, statuses (`done`/`DONE`/`completed`, `canceled`/`cancelled`), booleans (`yes`/`Y`/`TRUE`/`no`), currency (`$388.00`, `178,00`), windows (`8-12`), aliases (`Tom A.`, `Dev`), and casing (`tw-1017`, `REZA NOVAK`).
  - Missing phones (`TW-1024`, `TW-1059`) trigger email verification fallback; blank `paid` flag on completed `TW-1052` triggers `escalated_payment_unknown`; `TW-1057` (`awaiting_parts`) suppresses visit dates; `TW-1069` unassigned technician logged.
  - Normalizing dates exposed **3 already-full (2/2) technician slots**: Tom Alvarez `2026-12-02` `08:00-12:00`, Sam Okafor `2026-12-07` `08:00-12:00`, Sam Okafor `2026-12-09` `12:00-16:00`.

## 4. Rough Cost of One Conversation

Measured live on **`gemini-3.5-flash-lite`** (`$0.25 / 1M` input, `$1.50 / 1M` output estimate) across the full **25-scenario eval run** (`evals/reports/latest.md`, run `681b21a4-db18-4b63-853f-fb92983eeb61`):
- **Deterministic pass rate (PRIMARY):** **25/25 (100.0%)** — verified tool calls, DB writes, privacy refusals, prompt-injection neutralization (incl. `TW-1048` CSV VIP injection, fake owner impersonation, & prompt dump), booking/capacity rules, refund policy rules (incl. itemized `> $150` manager escalation), and real handoff persistence (`electric_shock`, legal/press, ask-for-Lena, and cancel-inside-24h).
- **Advisory LLM judge pass rate:** **25/25 (100.0%)** — every scenario scored `5/5` after passing safe tool-outcome summaries (not just tool names) and clarifying public policy filename citations in `evals/judge.ts`. *(Deterministic DB checks remain the primary pass/fail gate.)*
- **Measured total 25-scenario eval cost:** **`$0.1034` agent + `$0.0057` judge = `$0.1090` total**.
- **Measured average per conversation:** **`$0.0041` (~0.4¢ per conversation)** — range `$0.0023` (single-turn Q&A) to `$0.0124` (multi-turn booking + verification lookup).
- *(Also tested `gemini-3-flash-preview`: 5/5 deterministic & 5/5 judge on Scenarios 01–05 at `~$0.0055/conv`, but free-tier daily quota caps at 20 requests/day.)*

**Deployment status:** Deployed on Vercel (`https://tidewell-repair.vercel.app`) backed by Neon Postgres (`tidewell` and `tidewell_eval`), live Gemini API, Upstash Redis, and Langfuse. Critical `/staff/login` credential-prop leak fixed, `/api/staff/overview` tool-error query scoped to non-eval conversations, Turbopack bundle trace tightened (`/*turbopackIgnore: true*/`), and cancel/reschedule handoff backstop added after a live eval caught a prose-only handoff flake (`24/25` → re-verified). Note: rotate any keys previously shared in chat before final external submission.

## 5. What We Would Do With Two More Days

- Confirm itemized invoice fields (`diagnostic`, `travel`, `same_day`, `parts`, `labour`) with Marta so eligible refunds `<= $150` on live orders automate cleanly.
- Add guarded self-service reschedule/cancel mutations enforcing the 24-hour fee and 2-reschedule cap.
- Enable Gemini explicit context caching + Upstash Redis rate limiting + Langfuse trace dashboards.
- Add live email/SMS notifications, multi-staff accounts with audit trail, and CI-scheduled nightly eval runs against staging.
