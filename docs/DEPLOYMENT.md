# Krikbuzz Live — Production Deployment Guide

This guide documents how to deploy **Krikbuzz Live** reliably to public production infrastructure while keeping all mandatory HTTP contracts (`/api/*`), native WebSocket upgrades (`/ws`), continuous simulator execution, and Neon PostgreSQL persistence operational.

---

## 1. Recommended Architecture: Unified Single-Origin Persistent Node Service

Automated evaluation tools and browsers expect `/`, `/api/*`, and `/ws?matchId=...&since=...` to resolve cleanly over HTTPS and WSS.

| Layer | Host / Service | Why |
|---|---|---|
| **Database** | **Neon PostgreSQL** | Serverless PostgreSQL with pooled runtime connections (`-pooler.`) and direct migration connections (`DIRECT_URL`). |
| **Application (UI + API + WS)** | **Render Web Service** (always-on `starter` plan or higher) **OR** Docker container via [Dockerfile](../Dockerfile) | Maintains persistent native `ws` WebSocket connections, continuous T20 `demo` simulation without cold-sleep suspension, and serves Next.js + Express + WS from a single HTTPS/WSS origin (`scripts/unified-gateway.mjs`). |

> [!IMPORTANT]
> Vercel Serverless Functions alone **cannot** maintain long-lived stateful WebSocket connections or run an unprompted 2.5-second continuous cricket simulator. If deploying the Next.js frontend to Vercel separately, you **must** still run the Express + `ws` backend on an always-on Node host (Render / Railway / Fly.io / VM) and point `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL`, and `BACKEND_INTERNAL_URL` at that persistent backend origin.

---

## 2. Database Preparation (Neon PostgreSQL)

1. Create a Neon project and database (e.g., `neondb`).
2. Copy **two** connection strings from the Neon dashboard:
   - **`DATABASE_URL`**: Pooled connection string (`...-pooler.<region>.aws.neon.tech/...?sslmode=require`). Notice `backend/src/config/db.ts` automatically appends `pgbouncer=true`, `connect_timeout=15`, `pool_timeout=20`, and `connection_limit=10` at runtime.
   - **`DIRECT_URL`**: Non-pooled direct connection string (`...<region>.aws.neon.tech/...?sslmode=require`) used exclusively by `prisma migrate deploy`.
3. Never use `prisma migrate reset` or destructive commands against production.

---

## 3. Production Environment Variables

Configure these secrets in your hosting provider dashboard (Render Environment Group, Docker runtime secrets, etc.):

### Required Backend & Gateway Secrets

| Variable | Example / Requirement |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | `8080` (automatically provided by Render) |
| `DATABASE_URL` | Neon pooled URL (`sslmode=require`) |
| `DIRECT_URL` | Neon direct URL (`sslmode=require`) |
| `JWT_SECRET` | Random 64+ character hex/base64 secret (`openssl rand -hex 32`) |
| `JWT_EXPIRES_IN` | `7d` |
| `GEMINI_API_KEY` | Google AI Studio / Gemini API key (never exposed to browser) |
| `GEMINI_MODEL` | `gemini-2.5-flash` |
| `FRONTEND_URL` | Comma-separated public origin(s), e.g., `https://krikbuzz-live.onrender.com` |
| `SIMULATOR_INTERVAL_MS` | `2500` |
| `ADMIN_EMAIL` | Production admin login email |
| `ADMIN_PASSWORD` | Strong unique admin password (never reuse dev passwords) |
| `DEMO_FAN_EMAIL` | Optional seeded fan login email |
| `DEMO_FAN_PASSWORD` | Strong unique demo fan password |

### Optional Real-Time Cricket Provider Variables

Leave `CRICKET_API_PROVIDER=none` to run Demo Simulator mode only, or enable live external matches isolated from `id: "demo"` (recommended `auto` failover across `cricketdata` → `apish`):

| Variable | Values | Notes |
|---|---|---|
| `CRICKET_API_PROVIDER` | `none` \| `auto` \| `cricketdata` \| `apish` \| `sportmonks` | Multi-provider adapter selector with automatic failover |
| `CRICKET_API_KEY` | API key string | Used for CricketData.org |
| `APISH_API_KEY` | API key string | Used for API.SH automatic fallback/live feed |
| `APISH_POLL_INTERVAL_MS` | `60000` | Background polling cadence for API.SH |
| `APISH_MONTHLY_CREDIT_LIMIT` | `900` | Credit cap guard to prevent exhaustion |
| `SPORTMONKS_API_TOKEN` | API token string | Used when `CRICKET_API_PROVIDER=sportmonks` |
| `CRICKET_POLL_INTERVAL_MS` | `45000` | Minimum 15,000 ms polling cadence |
| `CRICKET_DAILY_HIT_LIMIT` | `90` | Hard daily request budget cap (safely under CricketData.org 100 req/day free tier) |

---

## 4. Option A — Deploy on Render (Blueprint via `render.yaml`)

1. Push your repository to GitHub (confirm `backend/.env`, `frontend/.env.local`, and `.env` are excluded by `.gitignore`).
2. In Render Dashboard, choose **New → Blueprint** and select your repository. Render reads [render.yaml](../render.yaml):
   - **Plan**: Select `starter` (always-on, no free-tier spin-down sleep).
   - **Build Command**: Installs dependencies, generates Prisma Client, builds backend (`tsc`) and frontend (`next build`).
   - **Start Command**: Runs additive migrations (`prisma migrate deploy`) and boots `node scripts/unified-gateway.mjs`.
   - **Health Check Path**: `/api/health` (returns HTTP `200 {"status":"ok"}`).
3. Populate the `sync: false` secrets (`DATABASE_URL`, `DIRECT_URL`, `GEMINI_API_KEY`, `FRONTEND_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`).
4. After first boot, run the idempotent database seed once from Render Shell if admin/demo squads were not already seeded:
   ```bash
   npm --prefix backend run prisma:seed
   ```
5. Verify both health endpoints:
   - `GET https://<your-domain>/api/health` → `200 {"status":"ok"}`
   - `GET https://<your-domain>/api/health/ready` → `200 {"status":"ready","database":"connected",...}`

---

## 5. Option B — Deploy via Docker Container

Build and run anywhere supporting OCI containers (Fly.io, Railway, Cloud Run with min-instances=1 & session affinity, or VPS behind Nginx/Caddy TLS):

```bash
docker build -t krikbuzz-live:latest .
docker run -d --name krikbuzz-live \
  -p 8080:8080 \
  --env-file backend/.env \
  krikbuzz-live:latest
```

---

## 6. Post-Deployment Verification Checklist

Run the verification scripts directly against your live public HTTPS/WSS URL:

```bash
BASE_URL=https://<your-domain> node scripts/contract-smoke.mjs
WS_URL=wss://<your-domain>/ws CLIENTS=50 node scripts/ws-load-test.mjs
```

Confirm manually in an incognito browser window:
1. `/` renders live match cards without console/mixed-content errors.
2. `/matches/demo` shows green **Live** WebSocket badge (`wss://`), real-time ball feed, insights panel, predictions, leaderboard, fan chat, and grounded Ask the Match.
3. Reload or toggle network offline/online and verify missed sequence replay works cleanly.
