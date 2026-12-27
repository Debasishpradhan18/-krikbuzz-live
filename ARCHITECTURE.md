# Krikbuzz Live — Architecture Documentation

## 1. System Architecture

Krikbuzz Live follows a **modular monolithic backend** coupled with a **Next.js App Router frontend** and an optional **single-origin HTTP/WebSocket unified gateway**:

```text
                       CLIENTS (Browser / Mobile / Evaluators)
                                           |
                              HTTPS (REST) & WSS (/ws)
                                           |
                       Unified Origin Gateway (scripts/unified-gateway.mjs)
                        +------------------+------------------+
                        |                                     |
                Next.js Frontend                    Express + ws Backend
         (App Router, Tailwind, Shadcn)           (backend/src/server.ts)
                                                              |
          +-------------------+-------------------+-----------+-----------+
          |                   |                   |                       |
    Auth & RBAC         Match Engine        WebSocket Hub           AI Services
   (JWT + bcrypt)    (Mutex + Tx Engine)   (Replay + Fanout)       (Gemini SDK)
          |                   |                   |                       |
    Predictions &        Ball Rules &      Fan Chat + Sliding     Async Commentary
    Leaderboard          Stats Engine      10s Rate Limiter       Queue (Bounded)
          |                   |                   |                       |
          +-------------------+-------------------+-----------+-----------+
                                           |
                                  PostgreSQL (Prisma)
```

---

## 2. Database Schema & Entity Relationships

Managed via Prisma (`backend/prisma/schema.prisma`):

- `User` (`id`, `name`, `email` unique, `passwordHash`, `role`: `fan | admin`)
- `Match` (`id` `"demo"` or canonical live ID, `teamA`, `teamB`, `status`, `source`: `DEMO | LIVE_API`, `isSimulated`, `provider`, `externalMatchId`, `fieldSources`, `currentCycleId`, `currentInnings`, `currentSequence`)
- `MatchCycle` (`id`, `matchId`, `cycleNumber`, `status`, `resultText`, `@@unique([matchId, cycleNumber])`)
- `Innings` (`id`, `matchCycleId`, `inningsNumber`, `battingTeam`, `bowlingTeam`, `totalRuns`, `totalWickets`, `legalBalls`, `target`, `strikerId`, `nonStrikerId`, `currentBowlerId`, `lastBowlerId`, `nextBatterOrder`, `aiSummary`, `status`)
- `Player` (`id`, `name`, `team`, `role`, `battingOrder`, `@@unique([team, name])`)
- `PlayerInningsStat` (`id`, `inningsId`, `playerId`, `runsScored`, `ballsFaced`, `fours`, `sixes`, `isOut`, `ballsBowled`, `runsConceded`, `wicketsTaken`, `@@unique([inningsId, playerId])`)
- `Ball` (`id`, `matchId`, `matchCycleId`, `innings`, `seq`, `over`, `ball`, `batterId`, `bowlerId`, `runs`, `extras`, `extraType`, `isWicket`, `wicketType`, `isLegal`, `scoreAfterDelivery`, `@@unique([matchId, seq])`, `@@index([matchCycleId, innings, over])`)
- `Prediction` (`id`, `userId`, `matchId`, `matchCycleId`, `innings`, `over`, `bucket`, `actualBucket`, `points`, `status`, `@@unique([userId, matchCycleId, innings, over])`)
- `ChatMessage` (`id`, `userId`, `matchId`, `text`, `moderationStatus`, `@@index([matchId, createdAt(sort: Desc)])`)
- `Commentary` (`id`, `ballId` unique, `text`, `source`: `AI | FALLBACK`, `status`)

---

## 3. Match Simulator & Sequence Continuity

1. **Per-Match Mutex + Row Locking**: `simulateNextBall` acquires an in-process per-match async lock (`matchMutexes`) and executes inside `prisma.$transaction` with `SELECT id FROM "Match" WHERE id = $1 FOR UPDATE`. Automatic `setInterval` ticks and admin `POST /api/matches/:id/simulate` requests never overlap or collide on `seq`.
2. **Continuous Monotonic Sequence**: `Match.currentSequence` increments atomically with each committed `Ball`. It persists across server restarts, innings transitions (`1 -> 2`), and automatic T20 cycle restarts (`cycleNumber + 1`).
3. **Cricket Calculation Rules**:
   - Only legal deliveries increment `Innings.legalBalls` (`overs = floor(legalBalls / 6) + "." + (legalBalls % 6)`).
   - Wides add `1` extra without incrementing `legalBalls` or batter `ballsFaced`.
   - No-balls add `1` extra + bat runs without incrementing `legalBalls`.
   - `runRate = (totalRuns * 6) / legalBalls` (returns `0` when `legalBalls === 0`).
   - Innings conclude on `120` legal balls (20 overs), `10` wickets, or `totalRuns >= target`.

---

## 4. WebSocket Lifecycle & Zero-Race Replay Strategy

Mounted natively via `ws` (`WebSocketServer({ noServer: true })`) at `/ws?matchId=<id>&since=<seq>`:

1. Upon upgrade, the client is registered in `matchClients` immediately in `phase = 'REPLAYING'` with an empty `liveBuffer = []` **before** querying PostgreSQL.
2. Any live ball committed while the historical DB query runs is appended to `client.liveBuffer` instead of written directly to the socket.
3. Historical rows (`Ball WHERE matchId = id AND seq > since ORDER BY seq ASC`) are streamed to the socket while tracking `lastSentSeq`.
4. The buffered live events are sorted ascending, filtered strictly for `seq > lastSentSeq`, and flushed synchronously on the Node.js event loop before flipping `client.phase = 'LIVE'` and sending `{ type: "sync_complete", lastSeq }`.
5. This guarantees strict ascending order, zero missing balls, and zero duplicate events across replay-to-live transitions.
6. Server-side `ping()` runs every `30s` to evict dead sockets. Frontend reconnects automatically with exponential backoff (`1s -> 2s -> 4s -> 8s -> max 15s`) and deduplicates by `seq`.

---

## 5. Prediction Locking & Idempotent Settlement

- **Over Indexing**: Overs follow `0..19` indexing consistent with `Ball.over` (`Math.floor(legalBalls / 6)`).
- **Locking**: Inside a locked transaction, predictions are rejected (`400`) once `Ball.count({ matchCycleId, innings, over }) > 0` or `over < currentOver`, and duplicates are rejected (`409`) via `@@unique([userId, matchCycleId, innings, over])`.
- **Settlement**: Upon the 6th legal ball of an over, `PENDING` rows for `(matchCycleId, innings, over)` are settled using `updateMany({ where: { id, status: 'PENDING' } })` (`10` pts exact, `3` pts adjacent, `0` pts non-adjacent), ensuring idempotency.
- **Unstarted / Interrupted Over Policy**: When an innings completes (all out, 20 overs, or target chased), any remaining `PENDING` predictions for unstarted or partial/interrupted overs in that innings are marked `VOID` (`points = 0`, excluded from accuracy denominator).

---

## 6. AI Architecture & Guardrails

Centralized in `backend/src/services/ai/` (`GEMINI_API_KEY` stays strictly server-side):

1. **Async Commentary Queue (`commentaryQueue.ts`)**: Bounded queue (`maxQueue: 40`, `concurrency: 2`) fed after `ball` DB commit and WS broadcast. Uses strict delivery JSON only, rejects hallucinated shot/fielding vocabulary, and falls back to deterministic factual templates (`source: "FALLBACK"`) when AI times out or is unavailable.
2. **Chat Moderation (`moderationService.ts`)**: Wraps sanitized text inside `<UNTRUSTED_USER_MESSAGE>` delimiters, uses structured JSON schema output (`allowed`, `reason`, `category`), allows cricket idioms, blocks abuse with `HTTP 422`, and fails closed (`HTTP 503`) if Gemini is unavailable.
3. **Ask the Match (`askMatchService.ts` + `matchStatsService.ts`)**: Runs a 7-stage pipeline: validation → prompt-injection/out-of-scope check → deterministic PostgreSQL aggregation → intent classification → grounded Gemini explanation → numeric consistency validation against verified context → deterministic fallback or exact refusal (`"The available match data does not contain enough information to answer that question."`).

---

## 7. Security & Deployment Trade-offs

- **Security**: `helmet` headers, strict CORS allowlist, Zod validation, `bcrypt` hashing, JWT bearer verification, server-side `requireRole('admin')`, parameterized Prisma queries, error log secret redaction, HTML/script tag sanitization in chat, sliding-window rate limits.
- **Deployment Origin Trade-off**: Because Vercel HTTP rewrites do not proxy persistent native WebSocket upgrades (`/ws`) to external backends, `scripts/unified-gateway.mjs` + `render.yaml` allow running both Next.js and Express/`ws` behind one always-on HTTPS/WSS origin so evaluators can access both `/api/*` and `/ws` from the submitted live URL.
- **Scalability Path**: If horizontal multi-instance scaling is needed later, `matchMutexes`, `SlidingWindowRateLimiter`, and `MatchWebSocketHub` broadcasts are cleanly isolated behind module boundaries ready for Redis distributed locks and Pub/Sub (`G1`).
