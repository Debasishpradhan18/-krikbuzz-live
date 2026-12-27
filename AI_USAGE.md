# AI Usage Log — Krikbuzz Live

This document maintains an accurate, transparent record of how AI tools were used during the engineering of **Krikbuzz Live**.

## 1. AI Tools Used

- **Coding Assistant**: Antigravity AI coding agent (Google DeepMind) used inside the IDE workspace (`d:\Kirkbuzz_live`).
- **Application Runtime AI**: Google Gemini API (`@google/genai` SDK, configurable via `GEMINI_MODEL`, default `gemini-2.5-flash`) for live ball-by-ball commentary, fan chat moderation, and grounded match Q&A.

## 2. Tasks Assisted by AI

- Specification risk analysis (identifying Vercel WebSocket proxy limitation, replay-to-live race conditions, over indexing alignment, and fail-closed moderation behavior).
- Database schema design (`backend/prisma/schema.prisma`) and SQL migration generation (`20261225000000_init/migration.sql`).
- Scaffolding and implementing backend modules: Auth/RBAC, T20 simulation engine, native `ws` hub, predictions & leaderboard, rate-limited chat & moderation, async commentary queue, and grounded Ask-the-Match pipeline.
- Implementing Next.js dark-mode frontend pages, components, `useMatchSocket` reconnection hook, and unified gateway / load-test scripts.
- Authoring Vitest + Supertest unit/integration test suites (`health`, `auth`, `cricketEngine`, `websocket`, `predictions`, `chat`, `ai`).

## 3. Code Reviewed & Bugs Caught / Fixed

- **Google Fonts Offline Build Failure**: `next/font/google` attempted outbound HTTP font fetching during offline `next build`; replaced with a resilient system/Inter CSS font stack so builds succeed deterministically offline and in CI.
- **Prisma Version Compatibility**: Pinned Prisma `^6.0.0` (`6.19.3`) instead of Prisma `8.x` so `schema.prisma` datasource configuration and engine behavior remain stable without breaking config rewrites.
- **WebSocket Type Inference**: Added explicit `WebSocket` and `IncomingMessage` parameter annotations on `wss.on('connection', ...)` after `tsc` flagged implicit `any`.
- **Commentary Queue Import Path**: Fixed relative import depth (`../config/db.js`) in `backend/src/jobs/commentaryQueue.ts` caught by TypeScript compilation.
- **Client `sessionStorage` Sequence Drift**: Added a guard in `useMatchSocket.ts` so a stale `sessionStorage` sequence number from an earlier database lifecycle does not skip deliveries after a database reseed.
- **SDK Method Verification**: Inspected `node_modules/@google/genai/dist/genai.d.ts` directly to verify `@google/genai` v3.12.0 `generateContent`, `abortSignal`, and `responseSchema` signatures.

## 4. Architectural Decisions

- **Authoritative Deterministic Statistics**: PostgreSQL and `cricketRules.ts` / `matchStatsService.ts` act as the single source of truth for all cricket metrics; Gemini never computes scores or acts as the data authority.
- **Numeric Grounding Validator**: In `askMatchService.ts`, every number returned by the LLM is cross-checked against verified PostgreSQL statistics; hallucinated numbers trigger fallback to verified deterministic summaries.
- **Fail-Closed Chat Moderation**: If `GEMINI_API_KEY` is absent or Gemini errors, chat returns `HTTP 503` rather than approving unmoderated user text.
- **Single-Origin Production Gateway**: Implemented `scripts/unified-gateway.mjs` so `/`, `/api/*`, and `/ws` can all be served on one persistent HTTPS/WSS origin.

## 5. Manual & Automated Verification Performed

- Ran `npm --prefix backend run prisma:generate` (`v6.19.3`), `npx prisma validate`, `npm --prefix backend run prisma:deploy`, and `npm --prefix backend run prisma:seed` against live Neon PostgreSQL 18.7 (`DATABASE_URL` pooled + `DIRECT_URL` direct).
- Ran `npm --prefix backend run build` (`tsc`) and `npm --prefix backend test` (`vitest run`: 7 test files, 27 tests passing).
- Ran `npm --prefix frontend run typecheck` and `npm --prefix frontend run build` (`next build`).
- Ran live integration verification against the unified gateway (`http://127.0.0.1:8080`):
  - `scripts/contract-smoke.mjs`: passed all mandatory REST contracts.
  - `scripts/ws-load-test.mjs`: 50 simultaneous WebSocket clients received live ball delivery (`8ms` fanout spread) and verified ordered zero-duplicate `?since=` reconnect replay.
  - Verified live Gemini API (`gemini-2.5-flash`) commentary persistence, live chat moderation (`201`/`422`/`503` fail-closed + `429` rate limit), and grounded Q&A with prompt-injection refusal.
- **Fixes Applied During Live Neon/Gemini Testing**:
  - Updated `schema.prisma` to support `directUrl = env("DIRECT_URL")` for Neon migrations, added `pgbouncer=true`, `connect_timeout=15`, `pool_timeout=20`, `connection_limit=10` runtime handling in `db.ts`, and replaced sequential player upserts with `createMany` to avoid Prisma's 5s interactive transaction timeout over remote connections.
  - Refactored `simulateNextBall` writes to an atomic single-round-trip `prisma.$transaction(ops)` batch and moved `submitPrediction` serialization onto `runWithMatchLock` to eliminate PgBouncer `P2028` interactive transaction contention.
  - Fixed `runWithMatchLock` promise cleanup (`settled`) so transient errors cannot trigger unhandled rejections, added `wsHub` match-lookup coalescing to avoid DB pool bursts on 50 simultaneous WS connections, and added a 20s `RESOURCE_EXHAUSTED` cooldown in `commentaryService.ts` to protect chat moderation and `/ask` from free-tier 15 RPM exhaustion.

- **Unit & Security Test Suite Update**: Expanded Vitest + Supertest + `ws` automated tests to **9 test files / 50 passing tests**, adding Phase 1 Cricket Provider adapter tests, Phase 3 Security Hardening (`HS256` pinning, `trust proxy`, rate limiter bounding, WS per-IP/payload/rate limits, nested XSS sanitization), Phase 4 AI Quota/Cache & `MatchInsights` grounding tests, `/api/health/ready` readiness tests, and G2 grounded 3-highlight innings summary tests.
- **Realtime Load, PWA & Responsive Verification (`http://127.0.0.1:8080`)**:
  - Verified `demo` auto-simulator continuity (`2500ms` ticks) running isolated alongside live cricket providers (`auto` failover across CricketData.org → API.SH) with idle-client Gemini quota conservation (`FALLBACK` commentary when `0` WS viewers on `demo`).
  - Re-verified `scripts/contract-smoke.mjs` and `scripts/ws-load-test.mjs`: `50/50` simultaneous WS clients received live balls with `2ms` fanout spread and zero-gap `?since=` reconnect replay.
  - Verified Bonus features (`B1` Wicket Push Notifications, `B2` PWA Service Worker offline scorecard reload in headless Chrome, `B3` Voice "Ask the match" SpeechRecognition + read-aloud toggle, and `G2` AI Innings Summary) and Playwright zero-overflow across `320px`–`1440px` viewports.
- **Production Hardening Fixes Caught During Verification**: Added iterative two-pass `<script>` block stripping in `sanitizeChatText`, `clearSimulationHooks()` isolation in `matchEngine.ts`, reference-counted `ipClients` cleanup on double WebSocket `error`/`close` events in `wsHub.ts`, and `AiQuotaManager` headroom reservation so 2.5s simulator commentary never exhausts interactive Gemini Q&A/insights/moderation quota.

## 6. AI-Related Limitations

- LLM moderation and commentary depend on external Gemini API latency and availability; network outages trigger deterministic fallbacks for commentary and `HTTP 503` fail-closed rejections for chat moderation.
- Automated unit tests executed so far mocked the database and Gemini SDK rather than calling live external Neon PostgreSQL and Google Gemini endpoints.
