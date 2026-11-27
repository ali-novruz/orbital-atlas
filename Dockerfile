# syntax=docker/dockerfile:1

# --- Stage 1: build client bundle (dist/) and compiled server (dist-server/) ---
FROM node:22-bookworm-slim AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html tsconfig.json vite.config.ts vite.server.config.ts ./
COPY public ./public
COPY src ./src
COPY server ./server

RUN npm run build

# --- Stage 2: minimal production runtime (only runtime dependencies: sharp) ---
FROM node:22-bookworm-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=5173 \
    ATLAS_CACHE_DIR=/app/.cache

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/dist-server ./dist-server
COPY NOTICE.md ./NOTICE.md

RUN mkdir -p /app/.cache/era5 && chown -R node:node /app/.cache

USER node
EXPOSE 5173

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5173) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist-server/serve.js"]
