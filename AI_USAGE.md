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

- Ran `npm --prefix backend run prisma:generate` (`v6.19.3`) and offline SQL schema diff generation.
- Ran `npm --prefix backend run build` (`tsc`) and `npm --prefix backend test` (`vitest run`: 7 test files, 27 tests passing using stateful in-memory Prisma mocks and mocked Gemini responses).
- Ran `npm --prefix frontend run typecheck` and `npm --prefix frontend run build` (`next build`).
- **Pending Live Verification**: Live PostgreSQL migrations/seeding, live Gemini API calls, live `scripts/contract-smoke.mjs`, and live 50-client `scripts/ws-load-test.mjs` require configuring `DATABASE_URL` and `GEMINI_API_KEY` and starting/deploying the runtime services.

## 6. AI-Related Limitations

- LLM moderation and commentary depend on external Gemini API latency and availability; network outages trigger deterministic fallbacks for commentary and `HTTP 503` fail-closed rejections for chat moderation.
- Automated unit tests executed so far mocked the database and Gemini SDK rather than calling live external Neon PostgreSQL and Google Gemini endpoints.
