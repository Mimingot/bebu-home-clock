# Bebu's Home Shift

A small, cheerful single-user time clock for making home chores feel like a real shift. Clock actions are stored in SQLite, and clock-in/clock-out receipts are sent directly to an Epson TM-T20III over the local network.

## Run it with Docker

Use the image published from `main`:

```sh
docker compose pull
docker compose up --no-build -d
```

Or build the same image locally:

```sh
docker compose up --build -d
```

Open [http://localhost:3000](http://localhost:3000). The Compose setup mounts only a named database volume at `/data`; the application code stays in the image.

For a host bind mount, the SQLite file is created automatically on first startup:

```sh
docker run -d \
  --name bebu-home-clock \
  --restart unless-stopped \
  -p 3000:3000 \
  -v /mnt/cache/appdata/bebu-home-clock:/data:rw \
  ghcr.io/mimingot/bebu-home-clock:latest
```

Docker can create a missing bind-mount source directory as `root`. The image starts with a small entrypoint that makes only `/data` writable by its unprivileged `node` user, then permanently drops privileges before starting the app. If the container is forced to use a custom user with `--user`, prepare the host directory with matching ownership first.

Keep `/data` on a local disk-backed Docker volume or bind mount. SQLite WAL mode is not intended for typical network filesystems such as NFS.

Printing is enabled in the Docker setup and targets `192.168.0.16:9100`. A printer problem never cancels a clock action—the time is committed first and the UI reports the receipt error separately.

The GitHub Actions workflow tests every change, repeats the test suite inside each target architecture, and publishes multi-architecture images for `linux/amd64` and `linux/arm64` to [`ghcr.io/mimingot/bebu-home-clock`](https://github.com/Mimingot/bebu-home-clock/pkgs/container/bebu-home-clock). Pushes to `main` receive the `latest`, `main`, and `sha-*` tags; version tags such as `v1.2.0` also receive semantic-version tags.

## Run it locally

Node.js 22.13 or newer is required. The app deliberately has no third-party runtime dependencies.

```sh
npm start
```

Local development leaves physical printing disabled by default. To enable it:

```sh
PRINTER_ENABLED=true npm start
```

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Web server port |
| `DB_PATH` | `./data/timeclock.sqlite` | SQLite database file |
| `USER_NAME` | `Bebu` | Name shown in the app and receipts |
| `APP_TIMEZONE` | `Europe/Zurich` | Calendar and receipt time zone |
| `PRINTER_ENABLED` | production only | Enables physical receipt output |
| `PRINTER_HOST` | `192.168.0.16` | Epson printer IP |
| `PRINTER_PORT` | `9100` | Raw ESC/POS TCP port |
| `PRINTER_TIMEOUT_MS` | `3000` | Printer connection timeout |
| `RECEIPT_COLUMNS` | `48` | Printable Font A columns on 80 mm paper (`PRINTER_COLUMNS` is also accepted) |

Epson documents the TM-T20III as an 80 mm printer (79.5 mm nominal paper, 72 mm printable area), so receipts default to 48 Font A columns. The renderer sends the supported partial-cut command after every job.

## Test and receipt tools

```sh
npm test
npm run receipt:preview
PRINTER_ENABLED=true npm run receipt:test
```

The test receipt checks the mascot graphic, text width, alignment, emphasis, accented characters, spacing, and the cutter. Use it before relying on automatic shift receipts.

## Data and behavior

- There is one user and no authentication. Keep the app on a trusted home network.
- Only one shift can be active at a time.
- A forgotten clock-out can be recorded retroactively, but never before its clock-in or in the future.
- Times are stored as UTC instants. Daily totals are calculated in `APP_TIMEZONE`, including shifts that cross midnight or daylight-saving changes.
- SQLite uses WAL mode and the database is the only persistent Docker mount.
- The container creates `/data/timeclock.sqlite` automatically. Its startup permission repair is deliberately limited to `/data`.
