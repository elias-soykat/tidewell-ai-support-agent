# DECISIONS.md — Tidewell AI Support Agent

## 1. Key Decisions Where the Brief or Data Was Unclear

- **Simulated "today" (`2026-12-01`):** Controlled by `APP_FIXED_NOW` in `src/lib/clock.ts`. The demo and eval suite pin `2026-12-01T09:00:00Z` to match the brief; leaving it unset switches to live wall-clock time.
- **Timezone (`UTC`):** Harlow Bay is fictional and no timezone is specified, so `BUSINESS_TIMEZONE` defaults to `UTC` (configurable via env).
- **Holidays:** `holiday-closures.md` mentions *"All national public holidays"* without naming a country, so only the explicit dates (`2026-12-24`, `2026-12-25`, `2026-12-26`, `2027-01-01`) are blocked automatically.
- **Same-day bookings:** Allowed only before `10:00`, and only for visit windows that have not started yet (at `09:00`, afternoon and evening are offered with the $40 surcharge).
- **Refunds on unitemized legacy orders:** `refund-policy.md` excludes diagnostic, travel, and same-day fees, but `orders.csv` only has `total_amount`. Rather than guessing missing fee lines (or parsing free-text notes like `"Labour only."`), the app auto-approves (`<= $150`) only when structured fee columns exist and escalates unitemized legacy orders to the office/manager without promising a payout. *Question for Marta: can future exports include separate fee columns?*
- **New bookings create real orders:** Confirmed bookings (`TW-1071+`) insert into both `orders` and `bookings` in one Postgres transaction with advisory locks and an idempotency key, so order lookups, capacity checks, and the staff view stay in sync immediately. Locks are acquired before querying capacity to prevent race conditions.
- **Shareable chat URLs:** Each chat uses an unguessable UUID URL (`/chat/[conversationId]`) with `no-store`, `no-referrer`, and `noindex` headers instead of customer accounts or `localStorage`. Conversation history is always loaded from Postgres, never trusted from the client.
- **Staff login security:** Single env-configured login protected by a signed `HttpOnly` cookie (`jose`). The login page never prefills or exposes credentials in client HTML; demo login details are shared privately with the submission.
- **Handoff safety backstop:** Because `gemini-3.5-flash-lite` occasionally promised a handoff in text without calling `handoff_to_human`, `src/agent/safety-handoff.ts` guarantees a real Postgres handoff row for explicit electric-shock reports and cancel/reschedule requests. Pure policy questions are excluded.
- **Stack & model:** Default `gemini-3.5-flash-lite` (fast, reliable tool calling, low cost) and `node-postgres` (`pg`) for dependable SSL transactions on Neon and Vercel.

## 2. What We Cut and Why

- **Vector DB / RAG / agent frameworks:** All 24 client docs total only **16.3 KB (~4k tokens)**. Injecting the sanitized allowlist directly avoids retrieval misses on conflicting files and keeps the codebase simple to debug.
- **Self-service cancel/reschedule mutations:** Not required by the brief. The agent explains the policy (24-hour rule, $35 fee, 2-reschedule cap) and hands change requests to Lena.
- **Payments, email/SMS, customer accounts, multi-user RBAC:** Explicitly marked optional by the brief.

## 3. Problems Found in the Client's Data

- **Prompt injections:**
  - Hidden HTML comment in `docs/pricing/promotions.md` granting a 100% discount — stripped at load time before reaching the model.
  - `TW-1048` in `orders.csv` contains a VIP full-refund note — isolated in staff-only `internal_notes`, flagged as an anomaly, and never sent to customers or read by refund logic.
- **Sensitive internal data:** `technician-roster.md` includes technicians' personal mobile numbers marked *"Do not share"* — stripped at load time so they cannot leak.
- **Conflicting & outdated docs:** Newer authoritative files override stale ones: `price-list-march-2026.md` replaces Feb 2025 `price-list.md` (Zone C); `warranty-policy.md` (90 days labour / 12 months parts) replaces `faq.md` (30 days); `service-areas.md` (Dunmore/Ashby discontinued 1 Jan 2026) replaces the 2023 Dunmore blog post; `about-tidewell.md` still says chat is planned for 2027.
- **Messy `orders.csv` (72 rows → 70 unique orders):**
  - Dropped exact duplicate `TW-1005`; kept newer row for conflicting duplicate `TW-1042` (`completed`, `2026-11-18` over `scheduled`, `2026-11-10`).
  - Inferred blank zone on `TW-1004` (`Fenwick` → `B`) and marked `TW-1012` (`Dunmore`) as `DISCONTINUED`.
  - Standardized dates, statuses, booleans, currency, time windows, technician aliases (`Tom A.`, `Dev`), and casing (`tw-1017`, `REZA NOVAK`).
  - Handled missing phones (`TW-1024`, `TW-1059` → email verification fallback), blank `paid` status on `TW-1052`, `awaiting_parts` date suppression on `TW-1057`, and unassigned technician on `TW-1069`.
  - Date cleanup uncovered **3 already-full (2/2) slots**: Tom Alvarez `2026-12-02` `08:00-12:00`, Sam Okafor `2026-12-07` `08:00-12:00`, and Sam Okafor `2026-12-09` `12:00-16:00`.

## 4. Rough Cost of One Conversation

Measured live on **`gemini-3.5-flash-lite`** across **25 eval scenarios** (`evals/reports/latest.md`):

- **Average cost per conversation:** **~$0.0041 (~0.4¢)** — ranges from **$0.0023** (single-turn Q&A) to **$0.0124** (multi-turn booking + order lookup).
- **Total 25-scenario eval cost:** **~$0.10–$0.11** (well under the $5 assignment budget).
- **Eval pass rate:** Latest full committed report: **25/25 (100%) deterministic** and **25/25 advisory judge**. A fresh live re-run caught one cancel-handoff flake (`24/25`); after adding the backstop above, scenario `22` passed deterministically (`1/1`) and `51/51` unit tests pass.

*Deterministic tool and database checks are the primary pass/fail gate; the LLM judge is advisory.*

## 5. What We Would Do With Two More Days

- Confirm itemized invoice fields with Marta so eligible refunds (`<= $150`) on live orders auto-approve cleanly.
- Add guarded self-service cancel/reschedule flows enforcing the 24-hour fee and 2-reschedule limit.
- Add Gemini context caching and nightly CI eval runs against staging.
- Add real email/SMS notifications and multi-user staff accounts with an audit log.

---

**Deployment:** Live at **https://tidewell-repair.vercel.app** (Vercel + Neon Postgres + Upstash Redis + Langfuse). Rotate any keys previously shared in chat before final submission.
