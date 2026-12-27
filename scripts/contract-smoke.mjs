import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(__dirname, '..', 'backend', 'package.json'));
const dotenv = require('dotenv');
dotenv.config({ path: path.join(__dirname, '..', 'backend', '.env') });

const BASE_URL = (process.env.BASE_URL || 'http://127.0.0.1:4000').replace(/\/+$/, '');
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@krikbuzz.live';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'AdminPassword123';

async function req(path, opts = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

async function main() {
  console.log(`Running Krikbuzz Live API contract smoke tests against ${BASE_URL}`);

  const health = await req('/api/health');
  assert(health.status === 200 && health.body.status === 'ok', 'GET /api/health');

  const email = `smoke_${Date.now()}@example.com`;
  const signup = await req('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'ExamplePassword123', name: 'Smoke Fan' }),
  });
  assert(signup.status === 201 && signup.body.token && signup.body.user?.role === 'fan', 'POST /api/auth/signup');

  const login = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'ExamplePassword123' }),
  });
  assert(login.status === 200 && login.body.token, 'POST /api/auth/login');
  const fanToken = login.body.token;

  const matches = await req('/api/matches');
  assert(
    matches.status === 200 && matches.body.matches.some((m) => m.id === 'demo'),
    'GET /api/matches includes demo',
  );
  const demo = matches.body.matches.find((m) => m.id === 'demo');

  const balls = await req(`/api/matches/demo/balls?since=${Math.max(0, demo.currentSequence - 3)}`);
  assert(balls.status === 200 && Array.isArray(balls.body.balls), 'GET /api/matches/demo/balls');

  // Admin simulate RBAC checks
  const unauthSim = await req('/api/matches/demo/simulate', { method: 'POST' });
  assert(unauthSim.status === 401, 'POST /api/matches/demo/simulate rejects unauthenticated');

  const fanSim = await req('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
  });
  assert(fanSim.status === 403, 'POST /api/matches/demo/simulate rejects fan');

  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  if (adminLogin.status === 200 && adminLogin.body.token) {
    const adminSim = await req('/api/matches/demo/simulate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminLogin.body.token}` },
    });
    assert(adminSim.status === 200 && adminSim.body.ball?.seq > 0, 'Admin simulate succeeds');
  } else {
    console.warn('Skipping admin simulate positive check (seeded admin credentials did not log in)');
  }

  // Fetch fresh demo match state & wait up to 18s if innings is in final over 19 before submitting
  let pred = { status: 0, body: {} };
  const predDeadline = Date.now() + 20_000;
  while (Date.now() < predDeadline) {
    const snapRes = await req('/api/matches/demo');
    const freshDemo = snapRes.body?.match || demo;
    if (!freshDemo.isPredictionOpen) {
      await new Promise((r) => setTimeout(r, 1000));
      continue;
    }
    const targetOver = Math.min(19, Math.max(freshDemo.nextPredictionOver, 0));
    pred = await req('/api/matches/demo/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: freshDemo.currentInnings, over: targetOver, bucket: '6-10' }),
    });
    if (pred.status === 201) break;
    // Retry once if the 2.5s auto-simulator started the target over in the milliseconds between GET and POST
    if (pred.status === 400) {
      await new Promise((r) => setTimeout(r, 500));
      continue;
    }
    break;
  }
  assert(pred.status === 201, `POST /api/matches/demo/predictions (got ${pred.status})`);

  const lb = await req('/api/matches/demo/leaderboard');
  assert(lb.status === 200 && Array.isArray(lb.body.leaderboard), 'GET /api/matches/demo/leaderboard');

  // Ask the Match
  const ask = await req('/api/matches/demo/ask', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({ question: 'What is the current score?' }),
  });
  assert(ask.status === 200 && typeof ask.body.answer === 'string', 'POST /api/matches/demo/ask');

  console.log('All contract smoke checks passed!');
}

main().catch((err) => {
  console.error('Contract smoke test failed:', err);
  process.exit(1);
});
