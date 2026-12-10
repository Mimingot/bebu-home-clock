import { frame, themes, type ClockDisplayStatus, type Theme } from "./display";
import { id as appId } from "./appmeta/manifest.json";

const homeClock = "http://192.168.0.12:14324";
const refreshInterval = 5000;

function loadTheme(): Theme {
  try {
    const saved = localStorage.getItem("theme");
    return themes.find((id) => id === saved) ?? themes[0];
  } catch (error) {
    console.error("Home Clock theme", String(error));
    return themes[0];
  }
}

interface ClockStatus {
  activeShift: { id: number; durationSeconds: number } | null;
  today: { totalSeconds: number };
}

let status: ClockStatus | null = null;
let sampledAt = 0;
let message: string | undefined;
let pendingRead: Promise<void> | null = null;
let changingShift = false;
let drawing = false;
let drawQueued = false;
let stopped = false;
let theme = loadTheme();
const lastDrawn = new Map<string, string>();

function useStatus(value: ClockStatus) {
  const shift = value.activeShift;
  if (!Number.isFinite(value.today.totalSeconds) ||
      (shift !== null && (!Number.isInteger(shift.id) || !Number.isFinite(shift.durationSeconds)))) {
    throw new Error("Invalid Home Clock status");
  }
  status = value;
  sampledAt = Date.now();
}

function currentTotals(): ClockDisplayStatus | null {
  if (!status) return null;
  const shift = status.activeShift;
  const elapsed = shift ? Math.max(0, Math.floor((Date.now() - sampledAt) / 1000)) : 0;
  return {
    active: shift !== null,
    sessionSeconds: shift ? shift.durationSeconds + elapsed : 0,
    todaySeconds: status.today.totalSeconds + elapsed
  };
}

async function draw() {
  if (stopped) return;
  if (drawing) {
    drawQueued = true;
    return;
  }
  const elements = frame(currentTotals(), message, theme)
    .filter((element) => lastDrawn.get(element.id) !== JSON.stringify(element));
  if (!elements.length) return;
  // The display retains elements by ID. Reposting an unchanged animation can restart it.
  const body = JSON.stringify({ application_name: appId, elements });
  drawing = true;
  try {
    const response = await fetch("http://localhost/api/display/draw", { method: "POST", body });
    if (!response.ok) throw new Error("Display returned " + response.status);
    await response.text();
    for (const element of elements) lastDrawn.set(element.id, JSON.stringify(element));
  } catch (error) {
    lastDrawn.clear();
    console.error("Home Clock display", String(error));
  } finally {
    drawing = false;
    if (drawQueued) {
      drawQueued = false;
      void draw();
    }
  }
}

async function request(path: string, method = "GET", body?: { expectedShiftId: number }) {
  const response = await fetch(homeClock + "/api/" + path, body ? {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  } : { method });
  if (!response.ok) throw new Error("Home Clock returned " + response.status);
  return response.json();
}

function refresh() {
  if (pendingRead) return pendingRead;
  pendingRead = (async () => {
    try {
      useStatus(await request("status"));
      message = undefined;
    } catch (error) {
      status = null;
      message = "Home Clock offline";
      console.error("Home Clock status", String(error));
    } finally {
      pendingRead = null;
      void draw();
    }
  })();
  return pendingRead;
}

async function pressStart() {
  if (changingShift || stopped) return;
  if (!status) {
    await refresh();
    if (status) {
      message = "Ready. Press Start again";
      void draw();
    }
    return;
  }

  const expectedShift = status.activeShift?.id;
  changingShift = true;
  try {
    // The web UI may have changed the shift since the device last drew its button hint.
    await refresh();
    if (stopped || !status) return;
    if (status.activeShift?.id !== expectedShift) {
      message = "Shift changed. Press again";
      return;
    }

    message = "Saving...";
    void draw();
    const result = expectedShift === undefined
      ? await request("clock-in", "POST")
      : await request("clock-out", "POST", { expectedShiftId: expectedShift });
    useStatus(result.status);
    message = undefined;
  } catch (error) {
    // A dropped reply can follow a committed shift. Read SQLite-backed status before
    // accepting another press, without sending the same clock command twice.
    console.error("Home Clock action", String(error));
    await refresh();
    if (status) message = "Check shift status";
  } finally {
    changingShift = false;
    void draw();
  }
}

const redrawTimer = setInterval(draw, 1000);
const refreshTimer = setInterval(() => {
  if (!changingShift) void refresh();
}, refreshInterval);

function turnWheel(action: string, delta = 1) {
  if (action !== "clockwise" && action !== "counterclockwise") return;
  if (!Number.isSafeInteger(delta)) return;
  const clicks = Math.abs(delta) % themes.length;
  const steps = action === "clockwise" ? clicks : -clicks;
  const next = themes[(themes.indexOf(theme) + steps + themes.length) % themes.length];
  if (next === theme) return;
  theme = next;
  try {
    localStorage.setItem("theme", theme);
  } catch (error) {
    console.error("Home Clock could not save theme", String(error));
  }
  void draw();
}

const unbind = listen("input", (event) => {
  if (stopped) return;
  if (event.key === "encoder") {
    turnWheel(event.action, event.delta);
    return;
  }
  if (event.action !== "short") return;
  if (event.key === "start") {
    void pressStart();
  } else if (event.key === "back") {
    stopped = true;
    clearInterval(redrawTimer);
    clearInterval(refreshTimer);
    // The firmware requires detaching outside the input callback.
    setTimeout(unbind, 10);
  }
});

void draw();
void refresh();
