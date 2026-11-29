# syntax=docker/dockerfile:1

# ---- Stage 1: Install backend production dependencies ----
FROM node:24-slim AS deps
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# ---- Stage 2: Minimal production runtime ----
FROM node:24-slim AS runner
WORKDIR /app

ENV NODE_ENV=production \
    PORT=4000 \
    HOST=0.0.0.0

# Copy production dependencies and backend source
COPY --from=deps /app/backend/node_modules ./backend/node_modules
COPY backend/package.json ./backend/package.json
COPY backend/src ./backend/src

# Copy ONLY web frontend static assets (excludes mobile/, backend/data, .env, docs, scripts)
COPY *.html *.css *.js manifest.json icon-*.png ./
COPY assets ./assets

# Ensure runtime storage directories exist (Render persistent disk mounts at /app/backend/data)
RUN mkdir -p /app/backend/data /app/backend/data/uploads /app/backend/uploads

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "backend/src/server.js"]
