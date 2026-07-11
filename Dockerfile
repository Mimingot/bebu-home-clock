FROM node:22.23.1-bookworm-slim AS test

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY server ./server
COPY public ./public
COPY test ./test

ENV NODE_ENV=test

RUN npm test

FROM node:22.23.1-bookworm-slim AS runtime

LABEL org.opencontainers.image.title="Bebu's Home Shift" \
      org.opencontainers.image.description="A cheerful personal home-chore time clock with Epson receipt printing"

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY --from=test /app/server ./server
COPY --from=test /app/public ./public

RUN mkdir -p /data && chown -R node:node /data

ENV NODE_ENV=production \
    PORT=3000 \
    DB_PATH=/data/timeclock.sqlite \
    APP_TIMEZONE=Europe/Zurich \
    PRINTER_ENABLED=true \
    PRINTER_HOST=192.168.0.16 \
    PRINTER_PORT=9100 \
    RECEIPT_COLUMNS=48

USER node

EXPOSE 3000
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r => { if (!r.ok) process.exit(1) }).catch(() => process.exit(1))"

CMD ["node", "server/index.js"]
