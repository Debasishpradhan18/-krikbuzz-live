# Krikbuzz Live — AI-Powered Real-Time Cricket Match Centre

Krikbuzz Live is a production-style full-stack cricket match centre built with Next.js, TypeScript, Express, native WebSockets (`ws`), PostgreSQL (Prisma), and Google Gemini AI.

## Features

- **Authentication & RBAC (M1)**: JWT bearer authentication, `bcrypt` password hashing, strict Zod validation, `fan` and `admin` roles, protected admin simulation trigger.
- **Continuous Cricket Match Simulator (M2)**: Always-live T20 simulation engine (`id: "demo"`) generating deliveries every 2.5 seconds (`SIMULATOR_INTERVAL_MS`), persisting every ball in PostgreSQL with strictly monotonic sequence numbers across innings, match cycles, and server restarts.
- **Native WebSocket Real-Time Hub & Zero-Race Replay (M3)**: Raw `/ws?matchId=<id>&since=<seq>` protocol with 30s heartbeats, 50+ simultaneous client fanout, exponential backoff reconnection, deduplication, and buffered `REPLAYING -> LIVE` transition.
- **Next-Over Predictions & Leaderboard (M4)**: `0-5`, `6-10`, `11+` prediction buckets locked immediately when the target over starts, unique constraints per `(userId, matchCycleId, innings, over)`, idempotent settlement (`10 / 3 / 0` pts), `VOID` policy for unstarted/interrupted overs, and real-time WS leaderboard updates.
- **Real-Time Fan Chat & AI Moderation (M5)**: Persistent match chat with XSS/HTML sanitization, rolling 10-second rate limit (`5` attempts max → `HTTP 429`), structured Gemini moderation (`HTTP 422` for abuse, fail-closed `HTTP 503` if moderation is unavailable), and instant WS broadcast.
- **Grounded AI Features (M6)**:
  - **Asynchronous AI Ball-by-Ball Commentary**: Bounded async job queue (`maxQueue: 40`, `concurrency: 2`) using only supplied delivery data, with deterministic fallback (`source: "ai" | "fallback"`) that never blocks live ball delivery.
  - **Ask the Match**: Deterministic PostgreSQL statistics engine paired with grounded Gemini explanations, numerical validation, out-of-scope refusal, and prompt-injection resistance.
- **Responsive Sports UI (M7)**: Dark-mode dashboard (`#0B1120`, `#1E293B`, `#22C55E`, `#38BDF8`) with mobile tabs, connection state badges (`Live`, `Synchronizing`, `Reconnecting`, `Offline`), skeleton/error/empty states, and accessible controls.

---

## Technology Stack

- **Frontend**: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS, Radix UI primitives, Lucide React
- **Backend**: Node.js 24, Express 4, TypeScript, Native WebSockets (`ws`), Zod, JWT, `bcrypt`
- **Database**: PostgreSQL + Prisma 6 ORM
- **AI**: Google Gemini API (`@google/genai`)
- **Testing**: Vitest, Supertest, custom Node `ws` load & contract smoke scripts

---

## Local Setup Instructions

### 1. Prerequisites
- Node.js `>= 22` (verified on `v24.14.0`)
- PostgreSQL 16 (via Neon PostgreSQL or local `docker compose up -d`)
- Google Gemini API Key (`GEMINI_API_KEY`)

### 2. Configure Environment Variables

Copy the example environment files and populate your real credentials (never commit `.env` files):

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

#### Backend Environment Variables (`backend/.env`)

| Variable | Description | Default / Example |
|---|---|---|
| `PORT` | Backend HTTP + WS port | `4000` |
| `NODE_ENV` | `development` \| `test` \| `production` | `development` |
| `DATABASE_URL` | PostgreSQL connection string | `postgresql://postgres:postgres@localhost:5432/krikbuzz_live?schema=public` |
| `JWT_SECRET` | Secret for signing JWT tokens (min 16 chars) | *set secure secret* |
| `JWT_EXPIRES_IN` | Token expiration | `7d` |
| `GEMINI_API_KEY` | Google Gemini API key (backend-only) | *your Gemini key* |
| `GEMINI_MODEL` | Gemini model ID | `gemini-2.5-flash` |
| `FRONTEND_URL` | Allowed CORS origin(s) | `http://localhost:3000` |
| `SIMULATOR_INTERVAL_MS` | Delivery generation interval (`500–3000` ms) | `2500` |
| `DISABLE_AUTO_SIMULATOR` | Set `true` to disable auto-ticks | `false` |
| `ADMIN_EMAIL` | Seeded admin login email | `admin@krikbuzz.live` |
| `ADMIN_PASSWORD` | Seeded admin password | `AdminPassword123` |
| `DEMO_FAN_EMAIL` | Seeded demo fan email | `fan@krikbuzz.live` |
| `DEMO_FAN_PASSWORD` | Seeded demo fan password | `FanPassword123` |
| `CRICKET_API_PROVIDER` | Multi-provider mode (`none` \| `auto` \| `cricketdata` \| `apish` \| `sportmonks`) | `auto` |
| `CRICKET_API_KEY` | CricketData.org API key | *optional* |
| `APISH_API_KEY` | API.SH fallback cricket API key | *optional* |
| `APISH_POLL_INTERVAL_MS` | API.SH polling cadence in ms | `60000` |
| `APISH_MONTHLY_CREDIT_LIMIT` | API.SH monthly credit budget cap | `900` |
| `SPORTMONKS_API_TOKEN` | Sportmonks API token | *optional* |
| `CRICKET_POLL_INTERVAL_MS` | CricketData polling interval (min 15000 ms) | `45000` |
| `CRICKET_DAILY_HIT_LIMIT` | Daily request budget cap for external provider | `90` |

#### Frontend Environment Variables (`frontend/.env.local`)

| Variable | Description | Example |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | Public backend API base URL (empty for same-origin proxy) | `http://localhost:4000` |
| `NEXT_PUBLIC_WS_URL` | Public WebSocket base URL (empty auto-derives `ws(s)://host`) | `ws://localhost:4000` |
| `BACKEND_INTERNAL_URL` | Internal backend URL for Next.js `/api/*` rewrites | `http://localhost:4000` |

### 3. Install Dependencies

```bash
npm --prefix backend install
npm --prefix frontend install
```

### 4. Database Setup, Migrations & Seed

If using Docker locally:

```bash
docker compose up -d
```

Generate Prisma Client, apply migrations, and seed initial squads, admin/fan users, and the `demo` match:

```bash
npm --prefix backend run prisma:generate
npm --prefix backend run prisma:deploy
npm --prefix backend run prisma:seed
```

### 5. Start Development Servers

Run in two terminals:

```bash
npm run dev:backend
npm run dev:frontend
```

Or build and run the **single-origin unified gateway** (exposing `/`, `/api/*`, and `/ws` on one port, default `8080`):

```bash
npm run build
npm run start:unified
```

---

## Test Login Credentials & Account Setup

- **Public Signup (Recommended for Evaluation)**: `POST /api/auth/signup` or `/signup` always creates a `fan` role account cleanly with no hardcoded secret dependency.
- **Seeded Accounts (`npm --prefix backend run prisma:seed`)**: Configured strictly via `ADMIN_EMAIL` / `ADMIN_PASSWORD` and `DEMO_FAN_EMAIL` / `DEMO_FAN_PASSWORD` in `backend/.env` (never stored in Git; in development local tests, defaults may use `admin@krikbuzz.live` / `fan@krikbuzz.live` matching your `.env`).

---

## API & WebSocket Documentation

### Required REST Endpoints

- `GET /api/health` → `{ "status": "ok" }`
- `GET /api/health/ready` → Readiness status including PostgreSQL connectivity check, WebSocket client count, Cricket provider mode, and AI quota snapshot
- `GET /api/cricket/status` → Public cricket integration mode (`demo_only` or `live_api_enabled`) without exposing API credentials
- `GET /api/matches/:id/insights` → Grounded match situation analysis, chase summary, top performer insights, and 3 highlights
- `POST /api/admin/cricket/sync` → Admin-only manual sync trigger for configured external cricket API provider
- `POST /api/auth/signup` → `{ email, password, name }` → `201` `{ token, user }` (always `role: "fan"`)
- `POST /api/auth/login` → `{ email, password }` → `200` `{ token, user }`
- `GET /api/auth/me` → `Authorization: Bearer <token>` → `200` `{ user }`
- `GET /api/matches` → `200` `{ matches: [...] }` (always includes match `id: "demo"`)
- `GET /api/matches/:id` → `200` `{ match }` (full scoreboard, batting & bowling cards)
- `GET /api/matches/:id/balls?since=<seq>` → `200` `{ balls: [...] }` (ascending `seq > since`)
- `POST /api/matches/:id/predictions` → Auth required; `{ innings, over, bucket }` (`"0-5" | "6-10" | "11+"`) → `201` `{ prediction }`
- `GET /api/matches/:id/predictions/me` → Auth required → `200` `{ predictions }`
- `GET /api/matches/:id/leaderboard` → `200` `{ leaderboard }`
- `GET /api/matches/:id/chat?limit=50` → `200` `{ messages }`
- `POST /api/matches/:id/chat` → Auth required; `{ text }` → `201` `{ message }` (`422` moderation rejected, `429` >5 attempts/10s, `503` moderation unavailable)
- `POST /api/matches/:id/ask` → `{ question }` → `200` `{ answer }`
- `POST /api/matches/:id/simulate` → Admin required (`401` unauth, `403` fan, `200` admin)

### WebSocket Protocol

Connect to `/ws?matchId=demo&since=<lastSeq>`:

- **`ball`**: `{ type: "ball", seq, matchId, cycleId, innings, over, ball, runs, extras, extraType, isWicket, wicketType, isLegal, batter, bowler, battingTeam, bowlingTeam, score, createdAt }`
- **`commentary`**: `{ type: "commentary", seq, ballId, matchId, text, source: "ai" | "fallback", createdAt }`
- **`leaderboard`**: `{ type: "leaderboard", matchId, cycleId, innings, settledOver, leaderboard }`
- **`chat`**: `{ type: "chat", matchId, message }`
- **`sync_complete`**: `{ type: "sync_complete", matchId, lastSeq }`

---

## Testing Commands & Status

### Automated Unit & Contract Suite (Vitest + Supertest + Native WS)

```bash
npm run test:backend
```

### Live Server Contract & 50-Client WebSocket Load Tests

With backend + PostgreSQL running:

```bash
npm run test:contracts
npm run test:ws-load
```

---

## Feature Completion & Verification Status

- **Implemented & Verified via Vitest/Supertest/Native WS Suite (9 files, 50/50 tests)**: M1 Auth & RBAC, M2 Continuous T20 Simulator (`demo` always active alongside real matches) & Cricket Engine, M3 Native WebSockets (50-client `< 1s` fanout + zero-race `?since=` replay), M4 Predictions & Leaderboard (separated real vs demo rankings, automated test account filter), M5 Fan Chat & Rate Limit/Gemini Moderation (`422` / `429` / `503`), M6 Async Commentary Queue (idle-viewer quota conservation), Grounded Insights & Ask the Match, Multi-Provider Live Cricket Adapters (`auto` failover across `cricketdata` → `apish` → `sportmonks`), and Phase 3 Security Hardening.
- **Responsive UI & Multi-Theme**: Dark & Light themes, Live Match Carousel, Interactive Analytics Charts (Win Probability estimate, Worm, Manhattan, Momentum, Wicket Timeline), mobile-first layouts verified at `320px`, `375px`, `390px`, `430px`, `768px`, `1024px`, `1280px`, and `1440px` (`0` overflow failures).
- **Bonus Features Implemented & Verified**:
  - **G2 (AI Innings Summary)**: Persists 3 grounded highlights (`Innings.aiSummary`) upon innings completion and broadcasts over `match_state`.
  - **B1 (Wicket Push Notifications)**: Browser Notification API permission toggle inside **Match Alerts** dispatching wicket notifications on live WebSocket wicket deliveries.
  - **B2 (Progressive Web App)**: `manifest.webmanifest`, offline Service Worker (`sw.js`) with cached `/api/matches*` scorecard fallback, offline status banner, and automatic online resync.
  - **B3 (Voice Ask the Match)**: Web Speech API microphone input (`SpeechRecognition`) and optional spoken read-aloud toggle (`SpeechSynthesis`) in the AI Match Assistant backed by the same grounded `/api/matches/:id/ask` pipeline.
- **Verified Live Against Neon PostgreSQL + Google Gemini + Unified Gateway (`http://127.0.0.1:8080`)**:
  - `npm run test:contracts` (`scripts/contract-smoke.mjs`) passed across all mandatory endpoints.
  - `npm run test:ws-load` (`scripts/ws-load-test.mjs`) delivered live ball events to `50/50` simultaneous WebSocket clients (`17ms` fanout spread) with ordered, gapless `?since=` reconnect replay.
- **Production Deployment Guide**: See [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md), [Dockerfile](./Dockerfile), and [render.yaml](./render.yaml) for Neon + Render + Docker setup.

---

## Known Limitations

- In-memory sliding-window rate limiter (`chatRateLimiter`) and in-process match mutex assume a single persistent backend process unless Redis Pub/Sub (G1) is added for multi-instance horizontal scaling.
- Chat moderation intentionally fails closed (`HTTP 503`) when `GEMINI_API_KEY` is missing or Gemini is unreachable so unmoderated messages are never silently approved.

## AI Usage Log Summary

- **Design & Engineering**: Antigravity AI coding assistant (Google DeepMind) assisted with Prisma schema/Neon pooling, `REPLAYING -> LIVE` WebSocket buffer architecture, PWA/Service Worker offline support, responsive grid/dropdown fixes, and Vitest/Supertest suites (all AI-generated code reviewed, typechecked, and tested live).
- **Runtime AI (`@google/genai`, `gemini-2.5-flash`)**: Strictly backend-only (`GEMINI_API_KEY` never shipped to the browser), powering bounded async ball commentary (idle `demo` fallback protection), structured fail-closed chat moderation, grounded Q&A with numeric cross-validation, and 3-highlight innings summaries.
- See the full detailed log in [AI_USAGE.md](./AI_USAGE.md) and architecture trade-offs in [ARCHITECTURE.md](./ARCHITECTURE.md).
