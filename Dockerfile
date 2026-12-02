# Sonatelle: one small container. SQLite lives on the /data volume.

FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:24-slim
# git is for the Markdown mirror backup; ssh lets it push over SSH if you prefer that.
# chromium prints notes for Export as PDF.
RUN apt-get update \
 && apt-get install -y --no-install-recommends git openssh-client ca-certificates chromium \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /data && chown node:node /data
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    SONATELLE_PORT=8787 \
    SONATELLE_DATA_DIR=/data \
    STATIC_DIR=/app/dist
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY server ./server
COPY shared ./shared
COPY scripts/docker-entrypoint.sh /usr/local/bin/sonatelle-entrypoint
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:8787/api/health/live').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
# SIGTERM gives the app time to finish its backups before exiting.
STOPSIGNAL SIGTERM
ENTRYPOINT ["sonatelle-entrypoint"]
CMD ["node", "server/main.ts"]
