FROM node:22.23.1-bookworm-slim

LABEL org.opencontainers.image.title="Bebu's Home Shift" \
      org.opencontainers.image.description="A cheerful personal home-chore time clock with Epson receipt printing"

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server ./server
COPY public ./public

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
