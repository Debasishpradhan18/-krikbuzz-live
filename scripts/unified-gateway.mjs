import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const PUBLIC_PORT = Number(process.env.PORT || 8080);
const BACKEND_PORT = Number(process.env.BACKEND_PORT || 4001);
const FRONTEND_PORT = Number(process.env.FRONTEND_PORT || 3001);

function startChild(label, command, args, cwd, extraEnv) {
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...extraEnv },
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  child.on('exit', (code) => {
    console.error(`[${label}] exited with code ${code}`);
    process.exit(code ?? 1);
  });
  return child;
}

const backendProc = startChild(
  'backend',
  'node',
  ['dist/server.js'],
  path.join(ROOT_DIR, 'backend'),
  { PORT: String(BACKEND_PORT) },
);

const frontendProc = startChild(
  'frontend',
  'npx',
  ['next', 'start', '-p', String(FRONTEND_PORT), '-H', '127.0.0.1'],
  path.join(ROOT_DIR, 'frontend'),
  {
    PORT: String(FRONTEND_PORT),
    BACKEND_INTERNAL_URL: `http://127.0.0.1:${BACKEND_PORT}`,
  },
);

const server = http.createServer((req, res) => {
  const isApi = req.url?.startsWith('/api');
  const targetPort = isApi ? BACKEND_PORT : FRONTEND_PORT;

  const clientIp = req.socket.remoteAddress || '127.0.0.1';
  const existingForwarded = req.headers['x-forwarded-for'];
  const forwardedFor = existingForwarded
    ? `${existingForwarded}, ${clientIp}`
    : clientIp;

  const proxyReq = http.request(
    {
      hostname: '127.0.0.1',
      port: targetPort,
      path: req.url,
      method: req.method,
      headers: {
        ...req.headers,
        host: `127.0.0.1:${targetPort}`,
        'x-forwarded-for': forwardedFor,
        'x-forwarded-host': req.headers.host || `localhost:${PUBLIC_PORT}`,
        'x-forwarded-proto': req.headers['x-forwarded-proto'] || 'http',
      },
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
      proxyRes.pipe(res, { end: true });
    },
  );

  proxyReq.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Upstream service unavailable' }));
    }
  });

  req.pipe(proxyReq, { end: true });
});

server.on('upgrade', (req, clientSocket, head) => {
  const isWs = req.url?.startsWith('/ws');
  const targetPort = isWs ? BACKEND_PORT : FRONTEND_PORT;

  const upstreamSocket = net.connect(targetPort, '127.0.0.1', () => {
    const headerLines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
    let hasForwardedFor = false;
    let hasForwardedHost = false;
    let hasForwardedProto = false;
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const name = req.rawHeaders[i];
      const lower = name.toLowerCase();
      if (lower === 'x-forwarded-for') {
        hasForwardedFor = true;
        headerLines.push(`${name}: ${req.rawHeaders[i + 1]}, ${req.socket.remoteAddress || '127.0.0.1'}`);
      } else {
        if (lower === 'x-forwarded-host') hasForwardedHost = true;
        if (lower === 'x-forwarded-proto') hasForwardedProto = true;
        headerLines.push(`${name}: ${req.rawHeaders[i + 1]}`);
      }
    }
    if (!hasForwardedFor) {
      headerLines.push(`X-Forwarded-For: ${req.socket.remoteAddress || '127.0.0.1'}`);
    }
    if (!hasForwardedHost && req.headers.host) {
      headerLines.push(`X-Forwarded-Host: ${req.headers.host}`);
    }
    if (!hasForwardedProto) {
      headerLines.push('X-Forwarded-Proto: http');
    }
    upstreamSocket.write(`${headerLines.join('\r\n')}\r\n\r\n`);
    if (head && head.length > 0) {
      upstreamSocket.write(head);
    }
    upstreamSocket.pipe(clientSocket);
    clientSocket.pipe(upstreamSocket);
  });

  upstreamSocket.on('error', () => {
    clientSocket.destroy();
  });
  clientSocket.on('error', () => {
    upstreamSocket.destroy();
  });
});

server.listen(PUBLIC_PORT, '0.0.0.0', () => {
  console.log(
    `Krikbuzz Live unified gateway listening on port ${PUBLIC_PORT} (/api -> ${BACKEND_PORT}, /ws -> ${BACKEND_PORT}, UI -> ${FRONTEND_PORT})`,
  );
});

const shutdown = () => {
  server.close();
  backendProc.kill();
  frontendProc.kill();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
