# Krikbuzz Live — Production Multi-Stage Image (Unified HTTP + WebSocket Gateway)
FROM node:22-alpine AS builder

WORKDIR /app

# Install backend & frontend dependencies first for better layer caching
COPY package.json ./
COPY backend/package.json backend/package-lock.json* ./backend/
COPY frontend/package.json frontend/package-lock.json* ./frontend/

RUN npm --prefix backend install --no-audit --no-fund \
 && npm --prefix frontend install --no-audit --no-fund

# Copy full workspace source
COPY backend ./backend
COPY frontend ./frontend
COPY scripts ./scripts

# Build backend (Prisma client + TypeScript) and frontend (Next.js production bundle)
RUN mkdir -p /app/frontend/public \
 && npm --prefix backend run prisma:generate \
 && npm --prefix backend run build \
 && npm --prefix frontend run build

FROM node:22-alpine AS runner

WORKDIR /app

# OpenSSL is required by Prisma query/migration engines on Alpine
RUN apk add --no-cache openssl wget

ENV NODE_ENV=production
ENV PORT=8080
ENV BACKEND_PORT=4001
ENV FRONTEND_PORT=3001

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/scripts ./scripts

COPY --from=builder /app/backend/package.json ./backend/package.json
COPY --from=builder /app/backend/dist ./backend/dist
COPY --from=builder /app/backend/prisma ./backend/prisma
COPY --from=builder /app/backend/node_modules ./backend/node_modules

COPY --from=builder /app/frontend/package.json ./frontend/package.json
COPY --from=builder /app/frontend/next.config.ts ./frontend/next.config.ts
COPY --from=builder /app/frontend/.next ./frontend/.next
COPY --from=builder /app/frontend/public ./frontend/public
COPY --from=builder /app/frontend/node_modules ./frontend/node_modules

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/api/health || exit 1

CMD ["sh", "-c", "npm --prefix backend run prisma:deploy && node scripts/unified-gateway.mjs"]
