FROM node:22.23.1-bookworm-slim AS test

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY server ./server
COPY public ./public
COPY test ./test
COPY busy-bar/src/appmeta/manifest.json ./busy-bar/src/appmeta/manifest.json

ENV NODE_ENV=test

RUN npm test

FROM node:22.23.1-bookworm-slim AS runtime

LABEL org.opencontainers.image.title="Bebu's Home Shift" \
      org.opencontainers.image.description="A cheerful personal home-chore time clock with Epson receipt printing"

WORKDIR /app

COPY package.json package-lock.json ./
RUN apt-get update \
    && apt-get install -y --no-install-recommends gosu \
    && rm -rf /var/lib/apt/lists/* \
    && npm ci --omit=dev

COPY --from=test /app/server ./server
COPY --from=test /app/public ./public
COPY --from=test /app/busy-bar/src/appmeta/manifest.json ./busy-bar/src/appmeta/manifest.json
COPY --chmod=755 docker-entrypoint.sh /usr/local/bin/bebu-entrypoint

RUN /bin/sh -n /usr/local/bin/bebu-entrypoint \
    && mkdir -p /data \
    && touch /data/unrelated-sentinel \
    && chown root:root /data \
      /data/unrelated-sentinel \
    && chmod 700 /data \
    && DB_PATH=/data/entrypoint-test.sqlite /usr/local/bin/bebu-entrypoint \
      node --input-type=module -e \
      "import { ShiftStore } from './server/database.js'; const store = new ShiftStore(process.env.DB_PATH); store.close();" \
    && test -f /data/entrypoint-test.sqlite \
    && test "$(stat -c %u /data/entrypoint-test.sqlite)" = "$(id -u node)" \
    && test "$(stat -c %u /data/unrelated-sentinel)" = "0" \
    && chown root:root /data/entrypoint-test.sqlite \
    && chmod 600 /data/entrypoint-test.sqlite \
    && DB_PATH=/data/entrypoint-test.sqlite /usr/local/bin/bebu-entrypoint \
      node --input-type=module -e \
      "import { ShiftStore } from './server/database.js'; const store = new ShiftStore(process.env.DB_PATH); store.close();" \
    && test "$(stat -c %u /data/entrypoint-test.sqlite)" = "$(id -u node)" \
    && rm -f /data/entrypoint-test.sqlite \
      /data/entrypoint-test.sqlite-wal \
      /data/entrypoint-test.sqlite-shm \
      /data/entrypoint-test.sqlite-journal \
      /data/unrelated-sentinel

ENV NODE_ENV=production \
    PORT=3000 \
    DB_PATH=/data/timeclock.sqlite \
    APP_TIMEZONE=Europe/Zurich \
    PRINTER_ENABLED=true \
    PRINTER_HOST=192.168.0.16 \
    PRINTER_PORT=9100 \
    RECEIPT_COLUMNS=48

EXPOSE 3000
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD if [ "$(id -u)" = "0" ]; then exec gosu node node -e "fetch('http://127.0.0.1:3000/api/health').then(r => { if (!r.ok) process.exit(1) }).catch(() => process.exit(1))"; else exec node -e "fetch('http://127.0.0.1:3000/api/health').then(r => { if (!r.ok) process.exit(1) }).catch(() => process.exit(1))"; fi

ENTRYPOINT ["/usr/local/bin/bebu-entrypoint"]
CMD ["node", "server/index.js"]
