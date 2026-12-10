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
| `BUSY_BAR_API_TOKEN` | unset | Device API token used by the server to install the BUSY Bar app on startup |
| `PRINTER_ENABLED` | production only | Enables physical receipt output |
| `PRINTER_HOST` | `192.168.0.16` | Epson printer IP |
| `PRINTER_PORT` | `9100` | Raw ESC/POS TCP port |
| `PRINTER_TIMEOUT_MS` | `3000` | Printer connection timeout |
| `RECEIPT_COLUMNS` | `48` | Printable Font A columns on 80 mm paper (`PRINTER_COLUMNS` is also accepted) |

Epson documents the TM-T20III as an 80 mm printer (79.5 mm nominal paper, 72 mm printable area), so receipts default to 48 Font A columns. The renderer sends the supported partial-cut command after every job.

## BUSY Bar

Connect the bar to Wi-Fi on the same LAN as the clock. The packaged app uses `http://192.168.0.12:14324`. With the included Compose file, set `APP_PORT=14324` when deploying on `192.168.0.12` to serve that address.

Set `BUSY_BAR_API_TOKEN` in the clock server's environment and restart it with the updated code. Compose also reads this variable from the project's local `.env` file. The server uses the token to identify the bar and install or update **Bebu Home Clock**. On firmware with the cloud install queue, the bar downloads its package from the clock server. On older compatible firmware, installation uses the device's local HTTP API and requires Wi-Fi API access from the server. If you turned that access off after installing the app, enable it again for the update or use the USB install below. The token stays on the server.

Turn the bar's selector to **APPS**, choose **Bebu Home Clock**, and press the wheel to open it. Rotate the wheel in either direction to cycle through **Clock**, **Ember**, and **Garden**. The bar remembers the last theme you chose.

Press **Start/Pause** once to clock in and again to clock out. The napping clock starts dancing, the ember becomes a campfire, or the bud opens beside a hovering bee. The front shows the session in minutes and seconds, adding hours at the one-hour mark. It also shows today's total in hours and minutes. Off shift, the resting scene fills the display until you have worked time to show. Shifts started in the browser appear on the bar too. **Back** exits the app and keeps the current shift running.

For a one-time USB install, connect the BUSY Bar to a computer with Node.js 24, then run the following from this checkout. After installation the app only needs Wi-Fi access to the LAN clock.

```sh
cd busy-bar
npm ci
npm run app:install
```

The installable archive ships in `public/busy-bar/home-clock.tgz`. The device app lives in `busy-bar/src` and its animation artwork in `busy-bar/art`. Run `npm run typecheck` and `npm run build` from `busy-bar` to regenerate the animations and archive. The app requires firmware with BUSY Bar API 27.12.0 or newer.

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
