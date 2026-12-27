import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(__dirname, '..', 'backend', 'package.json'));
const WebSocket = require('ws');

const TARGET_WS_BASE = (process.env.WS_URL || 'ws://127.0.0.1:4000').replace(/\/+$/, '');
const CLIENT_COUNT = Number(process.env.WS_CLIENTS || 50);
const MATCH_ID = process.env.MATCH_ID || 'demo';

function openSocket(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const events = [];
    let synced = false;

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      events.push({ ...msg, receivedAt: Date.now() });
      if (msg.type === 'sync_complete') {
        synced = true;
      }
    });

    ws.on('open', () => resolve({ ws, events, isSynced: () => synced }));
    ws.on('error', reject);
  });
}

async function waitFor(fn, timeoutMs = 15000, label = 'condition') {
  const start = Date.now();
  while (!fn()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`Timed out waiting for: ${label}`);
    }
    await new Promise((r) => setTimeout(r, 25));
  }
}

async function main() {
  console.log(`Connecting ${CLIENT_COUNT} simultaneous WebSocket clients to ${TARGET_WS_BASE}/ws?matchId=${MATCH_ID}`);
  const clients = await Promise.all(
    Array.from({ length: CLIENT_COUNT }, () =>
      openSocket(`${TARGET_WS_BASE}/ws?matchId=${MATCH_ID}`),
    ),
  );

  await waitFor(
    () => clients.every((c) => c.isSynced()),
    10000,
    'all clients sync_complete',
  );
  const baselineSeq = Math.max(
    0,
    ...clients
      .flatMap((c) => c.events)
      .filter((e) => e.type === 'sync_complete')
      .map((e) => Number(e.lastSeq || 0)),
  );
  console.log(`All ${CLIENT_COUNT} clients connected & synced at seq=${baselineSeq}. Waiting for next live ball...`);

  await waitFor(
    () => clients.some((c) => c.events.some((e) => e.type === 'ball' && e.seq > baselineSeq)),
    20000,
    'first live ball arrival after sync',
  );

  const firstSeq = clients
    .flatMap((c) => c.events)
    .find((e) => e.type === 'ball' && e.seq > baselineSeq).seq;

  await waitFor(
    () => clients.every((c) => c.events.some((e) => e.type === 'ball' && e.seq === firstSeq)),
    5000,
    `all ${CLIENT_COUNT} clients receiving ball seq=${firstSeq}`,
  );

  const receiptTimes = clients.map(
    (c) => c.events.find((e) => e.type === 'ball' && e.seq === firstSeq).receivedAt,
  );
  const minTs = Math.min(...receiptTimes);
  const maxTs = Math.max(...receiptTimes);
  const fanoutSpreadMs = maxTs - minTs;

  console.log(
    `Ball seq=${firstSeq} received by all ${CLIENT_COUNT}/${CLIENT_COUNT} clients (fanout spread: ${fanoutSpreadMs}ms).`,
  );

  // Reconnect replay test: disconnect one client, wait for 2 more balls, reconnect with since=firstSeq
  const reconnectTarget = clients[0];
  reconnectTarget.ws.close();

  await waitFor(
    () =>
      clients[1].events.filter((e) => e.type === 'ball' && e.seq > firstSeq).length >= 2,
    25000,
    '2 additional live balls for replay verification',
  );

  const latestLiveSeq = Math.max(
    ...clients[1].events.filter((e) => e.type === 'ball').map((e) => e.seq),
  );

  const reconnected = await openSocket(
    `${TARGET_WS_BASE}/ws?matchId=${MATCH_ID}&since=${firstSeq}`,
  );
  await waitFor(
    () =>
      reconnected.events.some((e) => e.type === 'ball' && e.seq >= latestLiveSeq),
    10000,
    `reconnected client catching up to seq=${latestLiveSeq}`,
  );

  const replayedSeqs = reconnected.events
    .filter((e) => e.type === 'ball')
    .map((e) => e.seq);

  for (let i = 1; i < replayedSeqs.length; i++) {
    if (replayedSeqs[i] !== replayedSeqs[i - 1] + 1) {
      throw new Error(`Non-sequential replay detected: ${JSON.stringify(replayedSeqs)}`);
    }
  }

  console.log(
    `Reconnect replay verified cleanly: since=${firstSeq} replayed seqs ${JSON.stringify(replayedSeqs)} with zero gaps or duplicates.`,
  );

  reconnected.ws.close();
  for (const c of clients.slice(1)) {
    c.ws.close();
  }
}

main().catch((err) => {
  console.error('WebSocket load test failed:', err);
  process.exit(1);
});
