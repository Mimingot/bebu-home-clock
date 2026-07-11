(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);

  const elements = {
    hero: $("heroCard"),
    greeting: $("greeting"),
    heroMessage: $("heroMessage"),
    shiftStateText: $("shiftStateText"),
    elapsedLabel: $("elapsedLabel"),
    elapsedTime: $("elapsedTime"),
    todayTotal: $("todayTotal"),
    clockButton: $("clockButton"),
    clockButtonText: $("clockButtonText"),
    clockButtonHint: $("clockButtonHint"),
    retroButton: $("retroButton"),
    shiftStart: $("shiftStart"),
    shiftStartTime: $("shiftStartTime"),
    weekTotal: $("weekTotal"),
    activeDays: $("activeDays"),
    averageDay: $("averageDay"),
    dailyChart: $("dailyChart"),
    chartSummary: $("chartSummary"),
    chartAccessibleData: $("chartAccessibleData"),
    historyList: $("historyList"),
    historyCount: $("historyCount"),
    printerStatusButton: $("printerStatusButton"),
    printerDot: $("printerDot"),
    printerStatusText: $("printerStatusText"),
    printerCard: $("printerCard"),
    printerCardDot: $("printerCardDot"),
    printerCardStatus: $("printerCardStatus"),
    testPrintButton: $("testPrintButton"),
    localDate: $("localDate"),
    retroDialog: $("retroDialog"),
    retroForm: $("retroForm"),
    retroCloseButton: $("retroCloseButton"),
    retroCancelButton: $("retroCancelButton"),
    retroSubmitButton: $("retroSubmitButton"),
    clockOutAt: $("clockOutAt"),
    retroError: $("retroError"),
    retroDuration: $("retroDuration"),
    toastRegion: $("toastRegion")
  };

  const state = {
    statusReady: false,
    statusLoading: false,
    actionBusy: false,
    testPrintBusy: false,
    retroBusy: false,
    clockedIn: false,
    activeShift: null,
    todaySnapshotSeconds: 0,
    todayDate: null,
    statusServerTime: null,
    serverOffsetMs: 0,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    userName: "Bebu",
    statsDays: [],
    statsSummary: null,
    history: [],
    chartDays: 14,
    printer: null,
    lastChartMinute: null,
    lastTitleSecond: null
  };

  const messageForTime = {
    morning: "What little win are we making this morning?",
    afternoon: "Ready to turn a to-do into a ta-da?",
    evening: "A cozy little shift still counts."
  };

  function unwrap(payload) {
    if (
      payload &&
      typeof payload === "object" &&
      !Array.isArray(payload) &&
      payload.data &&
      typeof payload.data === "object"
    ) {
      return payload.data;
    }
    return payload;
  }

  async function apiRequest(path, options = {}) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15_000);
    const hasBody = options.body !== undefined;

    try {
      const response = await fetch(path, {
        ...options,
        headers: {
          Accept: "application/json",
          ...(hasBody ? { "Content-Type": "application/json" } : {}),
          ...(options.headers || {})
        },
        signal: controller.signal
      });

      const text = await response.text();
      let payload = {};
      if (text) {
        try {
          payload = JSON.parse(text);
        } catch {
          payload = { message: text };
        }
      }

      if (!response.ok) {
        const error = new Error(
          payload?.error?.message || payload?.message || `The request failed (${response.status}).`
        );
        error.code = payload?.error?.code || payload?.code || "REQUEST_FAILED";
        error.details = payload?.error?.details || payload?.details || null;
        error.status = response.status;
        throw error;
      }

      return unwrap(payload);
    } catch (error) {
      if (error.name === "AbortError") {
        throw new Error("The home clock took too long to respond.");
      }
      throw error;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  function numberFrom(...values) {
    for (const value of values) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return Math.max(0, parsed);
    }
    return 0;
  }

  function validDate(value) {
    if (value === null || value === undefined || value === "") return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isFinite(date.getTime()) ? date : null;
  }

  function correctedNow() {
    return Date.now() + state.serverOffsetMs;
  }

  function normalizeStatus(payload) {
    const data = unwrap(payload) || {};
    const current = data.activeShift ?? data.currentShift ?? data.shift ?? null;
    const startedAt = current
      ? current.clockedInAt ?? current.startedAt ?? current.clockInAt ?? current.startAt ?? null
      : data.activeSince ?? data.clockedInAt ?? null;
    const endedAt = current
      ? current.clockedOutAt ?? current.endedAt ?? current.clockOutAt ?? null
      : null;
    const activeShift = startedAt && !endedAt
      ? {
          ...current,
          clockedInAt: startedAt,
          clockedOutAt: null,
          isActive: true
        }
      : null;
    const explicitClockedIn = data.clockedIn ?? data.isClockedIn;
    const today = data.today || data.dailyTotal || {};
    const todayTotalExplicit =
      today.totalSeconds !== undefined ||
      data.todayTotalSeconds !== undefined ||
      data.todaySeconds !== undefined;

    return {
      raw: data,
      userName: data.user?.name ?? data.userName ?? data.name ?? state.userName,
      now: data.now ?? data.serverTime ?? new Date().toISOString(),
      timeZone: data.timeZone ?? data.timezone ?? state.timeZone,
      clockedIn: explicitClockedIn === undefined ? Boolean(activeShift) : Boolean(explicitClockedIn),
      activeShift,
      todayDate: today.date ?? data.todayDate ?? dateKey(new Date(), data.timeZone ?? state.timeZone),
      todaySeconds: numberFrom(
        today.totalSeconds,
        data.todayTotalSeconds,
        data.todaySeconds,
        today.seconds,
        today.durationSeconds
      ),
      todayIncludesActive: todayTotalExplicit || numberFrom(today.activeSeconds) > 0,
      printer: extractPrinter(data)
    };
  }

  function applyStatus(payload) {
    const status = normalizeStatus(payload);
    const serverNow = validDate(status.now) || new Date();
    state.serverOffsetMs = serverNow.getTime() - Date.now();
    state.statusServerTime = serverNow.getTime();
    state.userName = status.userName || "Bebu";
    state.timeZone = status.timeZone || state.timeZone;
    state.clockedIn = Boolean(status.clockedIn && status.activeShift);
    state.activeShift = state.clockedIn ? status.activeShift : null;
    state.todaySnapshotSeconds = status.todaySeconds;
    state.todayDate = status.todayDate;
    state.statusReady = true;
    if (status.printer) setPrinter(status.printer);
    renderStatus();
    renderStats();
  }

  async function loadStatus({ quiet = false } = {}) {
    if (state.statusLoading) return;
    state.statusLoading = true;
    try {
      const payload = await apiRequest("/api/status");
      applyStatus(payload);
    } catch (error) {
      if (!state.statusReady) renderUnavailable();
      if (!quiet) {
        showToast({
          type: "error",
          title: "Can't reach the home clock",
          message: friendlyError(error, "Check that the app is running, then try again.")
        });
      }
      throw error;
    } finally {
      state.statusLoading = false;
    }
  }

  function renderUnavailable() {
    elements.shiftStateText.textContent = "Home clock unavailable";
    elements.heroMessage.textContent = "We'll reconnect automatically in a moment.";
    elements.clockButton.disabled = true;
    elements.clockButtonText.textContent = "Connecting…";
    elements.clockButtonHint.textContent = "waiting for the home clock";
  }

  function renderStatus() {
    const isActive = state.clockedIn;
    elements.hero.dataset.clockedIn = String(isActive);
    elements.clockButton.disabled = state.actionBusy || !state.statusReady;
    elements.clockButton.classList.toggle("is-busy", state.actionBusy);
    elements.clockButton.setAttribute("aria-busy", String(state.actionBusy));
    elements.retroButton.hidden = !isActive;
    elements.retroButton.disabled = state.actionBusy;
    elements.shiftStart.hidden = !isActive;

    updateGreeting();

    if (isActive) {
      elements.shiftStateText.textContent = "Clocked in · making it count";
      elements.elapsedLabel.textContent = "Current shift";
      elements.clockButtonText.textContent = state.actionBusy ? "Clocking out…" : "Clock out";
      elements.clockButtonHint.textContent = "finish & print your receipt";
      elements.clockButton.setAttribute("aria-label", "Clock out now and print a shift receipt");
      const startedAt = validDate(state.activeShift?.clockedInAt);
      elements.shiftStartTime.textContent = startedAt
        ? formatTime(startedAt)
        : "a little while ago";
    } else {
      elements.shiftStateText.textContent = getTodayTotalSeconds() > 0 ? "Off the clock · nicely done" : "Ready when you are";
      elements.elapsedLabel.textContent = "Current shift";
      elements.clockButtonText.textContent = state.actionBusy ? "Clocking in…" : "Clock in";
      elements.clockButtonHint.textContent = "start a home shift";
      elements.clockButton.setAttribute("aria-label", "Clock in and print a start receipt");
    }

    if (!state.actionBusy) renderTimeOnly();
  }

  function updateGreeting() {
    const hour = Number(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: safeTimeZone(),
        hour: "numeric",
        hourCycle: "h23"
      }).format(new Date(correctedNow()))
    );
    const period = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
    elements.greeting.textContent = `Good ${period}, ${state.userName}!`;
    if (state.clockedIn) {
      elements.heroMessage.textContent = "You're doing the thing. Keep going!";
    } else if (getTodayTotalSeconds() > 0) {
      elements.heroMessage.textContent = "Nice work so far. Ready for another little win?";
    } else {
      elements.heroMessage.textContent = messageForTime[period];
    }
  }

  function getCurrentShiftSeconds(now = correctedNow()) {
    if (!state.clockedIn || !state.activeShift) return 0;
    const start = validDate(state.activeShift.clockedInAt);
    return start ? Math.max(0, Math.floor((now - start.getTime()) / 1_000)) : 0;
  }

  function getTodayTotalSeconds(now = correctedNow()) {
    if (!state.clockedIn || !state.statusServerTime) return Math.floor(state.todaySnapshotSeconds);
    const secondsSinceSnapshot = Math.max(0, Math.floor((now - state.statusServerTime) / 1_000));
    return Math.floor(state.todaySnapshotSeconds + secondsSinceSnapshot);
  }

  function renderTimeOnly() {
    const now = correctedNow();
    const elapsed = getCurrentShiftSeconds(now);
    const today = getTodayTotalSeconds(now);
    elements.elapsedTime.value = formatDigital(elapsed);
    elements.elapsedTime.textContent = formatDigital(elapsed);
    elements.elapsedTime.setAttribute("aria-label", state.clockedIn ? `${formatLongDuration(elapsed)} in this shift` : "No active shift");
    elements.todayTotal.textContent = formatCompactDuration(today);

    const titleSecond = state.clockedIn ? elapsed : -1;
    if (state.lastTitleSecond !== titleSecond) {
      document.title = state.clockedIn
        ? `${formatDigital(elapsed)} · Bebu's Home Shift`
        : "Bebu's Home Shift";
      state.lastTitleSecond = titleSecond;
    }

    const minute = Math.floor(now / 60_000);
    if (state.lastChartMinute !== minute) {
      state.lastChartMinute = minute;
      if (state.statsDays.length) renderStats();
      updateLocalDate();
    }
  }

  async function handleClockAction() {
    if (state.actionBusy || !state.statusReady) return;
    state.actionBusy = true;
    renderStatus();
    const wasClockedIn = state.clockedIn;

    try {
      const payload = await apiRequest(wasClockedIn ? "/api/clock-out" : "/api/clock-in", {
        method: "POST",
        ...(wasClockedIn ? { body: JSON.stringify({}) } : {})
      });
      const actionStatus = payload?.status || payload?.currentStatus;
      if (actionStatus) applyStatus(actionStatus);
      else await loadStatus({ quiet: true });

      applyPrinterFromPayload(payload);
      notifyShiftSaved(payload, wasClockedIn ? "out" : "in");
      void refreshReports();
    } catch (error) {
      showToast({
        type: "error",
        title: wasClockedIn ? "Couldn't clock out" : "Couldn't clock in",
        message: friendlyError(error, "Nothing was changed. Please try again.")
      });
      try {
        await loadStatus({ quiet: true });
      } catch {
        // The original error already explains what happened.
      }
    } finally {
      state.actionBusy = false;
      renderStatus();
    }
  }

  function notifyShiftSaved(payload, direction, adjusted = false) {
    const printer = extractPrinter(payload);
    const printFailed = printer && printer.online === false;
    const printed = printer && printer.printed === true;
    const title = direction === "in" ? "You're clocked in!" : adjusted ? "Shift corrected & saved" : "Nice work, Bebu!";
    const standardMessage = direction === "in"
      ? "Your start receipt is on its way. Let's do this."
      : "Your shift is saved and today's total is up to date.";

    if (printFailed) {
      showToast({
        type: "warning",
        title: `${title} (receipt missed)`,
        message: printer.message || "Your time is safely saved, but the printer needs attention."
      });
      return;
    }

    showToast({
      type: "success",
      title,
      message: printed ? standardMessage : `${standardMessage} The receipt is being sent.`
    });
  }

  async function refreshReports() {
    await Promise.allSettled([loadStats(), loadHistory()]);
  }

  function normalizeStats(payload) {
    const data = unwrap(payload) || {};
    const rawDays = Array.isArray(data) ? data : data.days || data.daily || data.entries || [];
    const days = rawDays
      .map((day) => ({
        date: day.date ?? day.day ?? day.workDate,
        totalSeconds: numberFrom(day.totalSeconds, day.seconds, day.durationSeconds, Number(day.minutes) * 60),
        completedSeconds: numberFrom(day.completedSeconds),
        activeSeconds: numberFrom(day.activeSeconds),
        shiftCount: numberFrom(day.shiftCount, day.shifts)
      }))
      .filter((day) => typeof day.date === "string")
      .sort((a, b) => a.date.localeCompare(b.date));
    return { days, summary: data.summary || data.totals || null };
  }

  async function loadStats() {
    try {
      const payload = await apiRequest("/api/stats?days=30");
      const normalized = normalizeStats(payload);
      state.statsDays = normalized.days;
      state.statsSummary = normalized.summary;
      renderStats();
    } catch {
      if (!state.statsDays.length) renderStatsError();
    }
  }

  function effectiveStatsDays() {
    const todayTotal = getTodayTotalSeconds();
    return state.statsDays.map((day) => {
      if (state.todayDate && day.date === state.todayDate) {
        return { ...day, totalSeconds: Math.max(day.totalSeconds, todayTotal) };
      }
      return day;
    });
  }

  function renderStats() {
    if (!state.statsDays.length) return;
    const allDays = effectiveStatsDays();
    const lastWeek = allDays.slice(-7);
    const weekSeconds = lastWeek.reduce((sum, day) => sum + day.totalSeconds, 0);
    const activeDays = allDays.filter((day) => day.totalSeconds > 0);
    const total = allDays.reduce((sum, day) => sum + day.totalSeconds, 0);
    const average = activeDays.length ? Math.floor(total / activeDays.length) : 0;

    elements.weekTotal.textContent = formatCompactDuration(weekSeconds);
    elements.activeDays.textContent = `${activeDays.length} ${activeDays.length === 1 ? "day" : "days"}`;
    elements.averageDay.textContent = formatCompactDuration(average);
    renderChart(allDays.slice(-state.chartDays));
  }

  function renderStatsError() {
    elements.weekTotal.textContent = "—";
    elements.activeDays.textContent = "—";
    elements.averageDay.textContent = "—";
    elements.dailyChart.replaceChildren();
    const empty = document.createElement("div");
    empty.className = "history-empty";
    empty.innerHTML = '<div><div class="history-empty__art">↻</div><strong>Stats are taking a breather</strong><p>They’ll be back after the next refresh.</p></div>';
    elements.dailyChart.append(empty);
    elements.chartSummary.textContent = "Your clock still works while reports reconnect.";
  }

  function renderChart(days) {
    elements.dailyChart.replaceChildren();
    elements.dailyChart.style.setProperty("--chart-min-width", state.chartDays === 30 ? "680px" : "100%");
    elements.dailyChart.setAttribute(
      "aria-label",
      `Time worked each day for the last ${state.chartDays} days`
    );

    if (!days.length) {
      const empty = document.createElement("div");
      empty.className = "history-empty";
      empty.innerHTML = '<div><div class="history-empty__art">✦</div><strong>Your first bar starts here</strong><p>Clock in for a little task and watch your rhythm grow.</p></div>';
      elements.dailyChart.append(empty);
      elements.chartSummary.textContent = "No time logged in this range yet — your next little win can be the first.";
      return;
    }

    const maxSeconds = Math.max(60, ...days.map((day) => day.totalSeconds));
    const bestSeconds = Math.max(...days.map((day) => day.totalSeconds));
    const plot = document.createElement("div");
    plot.className = "chart-plot";
    const gridlines = document.createElement("div");
    gridlines.className = "chart-gridlines";
    gridlines.setAttribute("aria-hidden", "true");
    for (let index = 0; index < 4; index += 1) gridlines.append(document.createElement("span"));

    const bars = document.createElement("div");
    bars.className = "chart-bars";
    bars.style.setProperty("--bar-count", String(days.length));

    days.forEach((day, index) => {
      const column = document.createElement("div");
      column.className = "chart-column";
      if (day.date === state.todayDate) column.classList.add("is-today");
      if (bestSeconds > 0 && day.totalSeconds === bestSeconds) column.classList.add("is-best");
      column.title = `${formatDateKey(day.date, { month: "short", day: "numeric" })}: ${formatLongDuration(day.totalSeconds)}`;

      const slot = document.createElement("div");
      slot.className = "chart-bar-slot";
      const bar = document.createElement("div");
      bar.className = `chart-bar${day.totalSeconds === 0 ? " chart-bar--zero" : ""}`;
      const percentage = day.totalSeconds === 0 ? 0 : Math.max(5, (day.totalSeconds / maxSeconds) * 100);
      bar.style.height = `${percentage}%`;
      bar.style.animationDelay = `${Math.min(index * 22, 320)}ms`;
      const tooltip = document.createElement("span");
      tooltip.className = "bar-tooltip";
      tooltip.textContent = formatCompactDuration(day.totalSeconds);
      bar.append(tooltip);
      slot.append(bar);

      const label = document.createElement("span");
      label.className = "chart-day";
      const showLabel =
        state.chartDays <= 7 ||
        day.date === state.todayDate ||
        (state.chartDays <= 14 ? index % 2 === 0 : index % 4 === 0);
      label.textContent = showLabel ? chartDayLabel(day.date, state.chartDays) : "";
      column.append(slot, label);
      bars.append(column);
    });

    plot.append(gridlines, bars);
    elements.dailyChart.append(plot);

    const total = days.reduce((sum, day) => sum + day.totalSeconds, 0);
    const active = days.filter((day) => day.totalSeconds > 0);
    const best = days.reduce((winner, day) => day.totalSeconds > winner.totalSeconds ? day : winner, days[0]);
    if (!active.length) {
      elements.chartSummary.textContent = "A fresh page — clock in to plant the first bar in this range.";
    } else {
      elements.chartSummary.innerHTML = `You logged <strong>&nbsp;${formatCompactDuration(total)}&nbsp;</strong> across ${active.length} active ${active.length === 1 ? "day" : "days"}. Best: ${formatDateKey(best.date, { weekday: "short" })}.`;
    }

    elements.chartAccessibleData.textContent = days
      .map((day) => `${formatDateKey(day.date, { month: "long", day: "numeric" })}: ${formatLongDuration(day.totalSeconds)}`)
      .join("; ");
  }

  function normalizeHistory(payload) {
    const data = unwrap(payload) || {};
    const rawShifts = Array.isArray(data) ? data : data.shifts || data.history || data.entries || [];
    return rawShifts
      .map((shift) => {
        const clockedInAt = shift.clockedInAt ?? shift.startedAt ?? shift.clockInAt ?? shift.startAt;
        const clockedOutAt = shift.clockedOutAt ?? shift.endedAt ?? shift.clockOutAt ?? shift.endAt ?? null;
        const start = validDate(clockedInAt);
        const end = validDate(clockedOutAt);
        const durationSeconds = numberFrom(
          shift.durationSeconds,
          shift.seconds,
          shift.duration,
          start && end ? (end.getTime() - start.getTime()) / 1_000 : undefined
        );
        return {
          ...shift,
          clockedInAt,
          clockedOutAt,
          durationSeconds,
          isActive: Boolean(shift.isActive ?? (start && !end)),
          adjusted: Boolean(shift.adjusted ?? shift.wasAdjusted ?? shift.corrected)
        };
      })
      .filter((shift) => validDate(shift.clockedInAt));
  }

  async function loadHistory() {
    try {
      const payload = await apiRequest("/api/history?limit=20");
      state.history = normalizeHistory(payload);
      renderHistory();
    } catch {
      if (!state.history.length) renderHistoryError();
    }
  }

  function renderHistory() {
    elements.historyList.replaceChildren();
    elements.historyList.setAttribute("aria-busy", "false");
    elements.historyCount.textContent = `${state.history.length} ${state.history.length === 1 ? "shift" : "shifts"}`;

    if (!state.history.length) {
      const empty = document.createElement("div");
      empty.className = "history-empty";
      empty.innerHTML = '<div><div class="history-empty__art">✿</div><strong>A lovely blank page</strong><p>Your completed home shifts will gather here.</p></div>';
      elements.historyList.append(empty);
      return;
    }

    state.history.forEach((shift) => {
      const start = validDate(shift.clockedInAt);
      const end = validDate(shift.clockedOutAt);
      const duration = shift.isActive && state.clockedIn
        ? getCurrentShiftSeconds()
        : shift.durationSeconds;
      const row = document.createElement("article");
      row.className = "history-row";

      const icon = document.createElement("div");
      icon.className = "history-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = start ? formatWeekdayLetter(start) : "•";

      const copy = document.createElement("div");
      copy.className = "history-copy";
      const dateLabel = document.createElement("strong");
      dateLabel.textContent = start ? relativeDateLabel(start) : "Shift";
      const range = document.createElement("span");
      range.textContent = start
        ? `${formatTime(start)} – ${end ? formatTime(end) : "in progress"}${shift.adjusted ? " · corrected" : ""}`
        : "Time unavailable";
      copy.append(dateLabel, range);

      const durationLabel = document.createElement("div");
      durationLabel.className = "history-duration";
      durationLabel.textContent = shift.isActive ? "Active" : formatCompactDuration(duration);
      row.append(icon, copy, durationLabel);
      elements.historyList.append(row);
    });
  }

  function renderHistoryError() {
    elements.historyList.replaceChildren();
    elements.historyList.setAttribute("aria-busy", "false");
    const empty = document.createElement("div");
    empty.className = "history-empty";
    empty.innerHTML = '<div><div class="history-empty__art">↻</div><strong>Shift book unavailable</strong><p>It’ll retry quietly in a moment.</p></div>';
    elements.historyList.append(empty);
  }

  function extractPrinter(payload) {
    const data = unwrap(payload);
    if (!data || typeof data !== "object") return null;
    const raw = data.printer ?? data.print ?? data.receipt ?? data.printerStatus;
    if (!raw) return null;
    const printer = typeof raw === "object" ? raw : { status: raw };
    const statusText = String(printer.status ?? printer.state ?? printer.connection ?? "").toLowerCase();
    const explicitOnline = printer.online ?? printer.reachable ?? printer.connected ?? printer.ready;
    const explicitSuccess = printer.ok ?? printer.success ?? printer.lastResult?.ok;
    const online = explicitOnline !== undefined
      ? Boolean(explicitOnline)
      : printer.enabled === false
        ? false
      : statusText
        ? ["online", "ready", "printed", "submitted", "accepted", "success", "ok"].includes(statusText)
          ? true
          : ["offline", "error", "disabled", "failed"].includes(statusText)
            ? false
            : undefined
        : explicitSuccess !== undefined
          ? Boolean(explicitSuccess)
          : undefined;
    return {
      online,
      printed: Boolean(
        printer.printed ??
        printer.sent ??
        (printer.lastResult?.status === "printed" || statusText === "printed")
      ),
      message:
        printer.message ??
        printer.lastResult?.message ??
        printer.error?.message ??
        printer.error ??
        (printer.enabled === false ? "Receipt printing is disabled by configuration." : null),
      model: printer.model ?? "Epson TM-T20III",
      host: printer.host ?? printer.ip ?? "192.168.0.16"
    };
  }

  function applyPrinterFromPayload(payload) {
    const printer = extractPrinter(payload);
    if (printer) setPrinter(printer);
  }

  function setPrinter(printer) {
    state.printer = printer;
    const online = printer.online;
    const dotClass = online === true ? "status-dot--online" : online === false ? "status-dot--offline" : "status-dot--checking";
    [elements.printerDot, elements.printerCardDot].forEach((dot) => {
      dot.className = `status-dot ${dotClass}`;
    });

    if (online === true) {
      elements.printerStatusText.textContent = "Printer ready";
      elements.printerCardStatus.textContent = `${printer.model} ready at ${printer.host}`;
    } else if (online === false) {
      elements.printerStatusText.textContent = "Printer needs attention";
      elements.printerCardStatus.textContent = printer.message || `${printer.model} at ${printer.host} could not be reached`;
    } else {
      elements.printerStatusText.textContent = "Printer status unknown";
      elements.printerCardStatus.textContent = `${printer.model} at ${printer.host} has not reported yet`;
    }
  }

  async function testPrinter() {
    if (state.testPrintBusy) return;
    state.testPrintBusy = true;
    elements.testPrintButton.disabled = true;
    elements.testPrintButton.setAttribute("aria-busy", "true");
    try {
      const payload = await apiRequest("/api/printer/test", { method: "POST" });
      const printer = extractPrinter(payload) || {
        online: true,
        printed: true,
        model: "Epson TM-T20III",
        host: "192.168.0.16"
      };
      setPrinter(printer);
      if (printer.online === false) throw new Error(printer.message || "The printer could not be reached.");
      showToast({
        type: "success",
        title: "Test receipt sent!",
        message: "Listen for the little whirr, then check the layout and cut."
      });
    } catch (error) {
      setPrinter({
        online: false,
        printed: false,
        message: friendlyError(error, "The printer could not be reached."),
        model: "Epson TM-T20III",
        host: "192.168.0.16"
      });
      showToast({
        type: "error",
        title: "No paper high-five yet",
        message: friendlyError(error, "Check the printer power, paper and network, then try again.")
      });
    } finally {
      state.testPrintBusy = false;
      elements.testPrintButton.disabled = false;
      elements.testPrintButton.removeAttribute("aria-busy");
    }
  }

  function openRetroDialog() {
    if (!state.clockedIn || !state.activeShift || state.actionBusy) return;
    const start = validDate(state.activeShift.clockedInAt);
    const now = new Date(correctedNow());
    elements.clockOutAt.value = toDateTimeLocal(now);
    elements.clockOutAt.max = toDateTimeLocal(now);
    elements.clockOutAt.min = start ? toDateTimeLocal(start) : "";
    clearRetroError();
    updateRetroPreview();
    if (typeof elements.retroDialog.showModal === "function") {
      elements.retroDialog.showModal();
    } else {
      elements.retroDialog.setAttribute("open", "");
    }
    window.setTimeout(() => elements.clockOutAt.focus(), 0);
  }

  function closeRetroDialog() {
    if (state.retroBusy) return;
    if (typeof elements.retroDialog.close === "function") elements.retroDialog.close();
    else elements.retroDialog.removeAttribute("open");
  }

  function clearRetroError() {
    elements.retroError.textContent = "";
    elements.clockOutAt.removeAttribute("aria-invalid");
  }

  function validateRetroTime() {
    clearRetroError();
    const selected = validDate(elements.clockOutAt.value);
    const start = validDate(state.activeShift?.clockedInAt);
    const now = correctedNow();
    let message = "";

    if (!selected) message = "Choose the date and time you finished.";
    else if (start && selected.getTime() < start.getTime()) message = "Clock-out can't be before this shift started.";
    else if (selected.getTime() > now + 2_000) message = "Clock-out can't be in the future.";

    if (message) {
      elements.retroError.textContent = message;
      elements.clockOutAt.setAttribute("aria-invalid", "true");
      return null;
    }
    return selected;
  }

  function updateRetroPreview() {
    const selected = validDate(elements.clockOutAt.value);
    const start = validDate(state.activeShift?.clockedInAt);
    if (!selected || !start || selected < start) {
      elements.retroDuration.textContent = "—";
      return;
    }
    elements.retroDuration.textContent = formatCompactDuration((selected - start) / 1_000);
  }

  async function submitRetroClockOut(event) {
    event.preventDefault();
    if (state.retroBusy) return;
    const selected = validateRetroTime();
    updateRetroPreview();
    if (!selected) return;

    state.retroBusy = true;
    state.actionBusy = true;
    elements.retroSubmitButton.disabled = true;
    elements.retroSubmitButton.classList.add("is-busy");
    renderStatus();

    try {
      const payload = await apiRequest("/api/clock-out", {
        method: "POST",
        body: JSON.stringify({ clockOutAt: selected.toISOString() })
      });
      const actionStatus = payload?.status || payload?.currentStatus;
      if (actionStatus) applyStatus(actionStatus);
      else await loadStatus({ quiet: true });
      applyPrinterFromPayload(payload);
      state.retroBusy = false;
      closeRetroDialog();
      notifyShiftSaved(payload, "out", true);
      void refreshReports();
    } catch (error) {
      elements.retroError.textContent = friendlyError(error, "That time couldn't be saved. Please try again.");
      elements.clockOutAt.setAttribute("aria-invalid", "true");
      showToast({
        type: "error",
        title: "Couldn't correct the shift",
        message: friendlyError(error, "Nothing was changed.")
      });
    } finally {
      state.retroBusy = false;
      state.actionBusy = false;
      elements.retroSubmitButton.disabled = false;
      elements.retroSubmitButton.classList.remove("is-busy");
      renderStatus();
    }
  }

  function showToast({ type = "success", title, message, duration = 5_500 }) {
    const toast = document.createElement("div");
    toast.className = `toast toast--${type}`;
    toast.setAttribute("role", type === "error" ? "alert" : "status");

    const icon = document.createElement("div");
    icon.className = "toast__icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = type === "error" ? "!" : type === "warning" ? "⌁" : "✓";

    const copy = document.createElement("div");
    copy.className = "toast__copy";
    const strong = document.createElement("strong");
    strong.textContent = title;
    const span = document.createElement("span");
    span.textContent = message;
    copy.append(strong, span);

    const close = document.createElement("button");
    close.className = "toast__close";
    close.type = "button";
    close.setAttribute("aria-label", "Dismiss notification");
    close.textContent = "×";
    const remove = () => {
      if (!toast.isConnected || toast.classList.contains("is-leaving")) return;
      toast.classList.add("is-leaving");
      window.setTimeout(() => toast.remove(), 190);
    };
    close.addEventListener("click", remove);
    toast.append(icon, copy, close);
    elements.toastRegion.append(toast);
    window.setTimeout(remove, duration);
  }

  function friendlyError(error, fallback) {
    if (!error) return fallback;
    if (error.code === "NOT_CLOCKED_IN") return "That shift was already clocked out. Refreshing your time now.";
    if (error.code === "ALREADY_CLOCKED_IN") return "You're already clocked in. Refreshing your current shift.";
    if (error.code === "CLOCK_OUT_BEFORE_CLOCK_IN") return "Clock-out can't be before this shift started.";
    if (error.code === "CLOCK_OUT_IN_FUTURE") return "Clock-out can't be in the future.";
    return error.message || fallback;
  }

  function formatDigital(totalSeconds) {
    const seconds = Math.max(0, Math.floor(totalSeconds));
    const hours = Math.floor(seconds / 3_600);
    const minutes = Math.floor((seconds % 3_600) / 60);
    const remainder = seconds % 60;
    return [hours, minutes, remainder].map((part) => String(part).padStart(2, "0")).join(":");
  }

  function formatCompactDuration(totalSeconds) {
    const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const hours = Math.floor(seconds / 3_600);
    const minutes = Math.floor((seconds % 3_600) / 60);
    if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
    if (minutes > 0) return `${minutes}m`;
    return seconds > 0 ? `${seconds}s` : "0m";
  }

  function formatLongDuration(totalSeconds) {
    const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const hours = Math.floor(seconds / 3_600);
    const minutes = Math.floor((seconds % 3_600) / 60);
    const remainder = seconds % 60;
    const parts = [];
    if (hours) parts.push(`${hours} ${hours === 1 ? "hour" : "hours"}`);
    if (minutes) parts.push(`${minutes} ${minutes === 1 ? "minute" : "minutes"}`);
    if (!hours && !minutes) parts.push(`${remainder} ${remainder === 1 ? "second" : "seconds"}`);
    return parts.join(" ");
  }

  function safeTimeZone() {
    try {
      new Intl.DateTimeFormat("en", { timeZone: state.timeZone }).format();
      return state.timeZone;
    } catch {
      return Intl.DateTimeFormat().resolvedOptions().timeZone;
    }
  }

  function formatTime(date) {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: safeTimeZone(),
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    }).format(date);
  }

  function formatWeekdayLetter(date) {
    return new Intl.DateTimeFormat("en", { timeZone: safeTimeZone(), weekday: "short" })
      .format(date)
      .slice(0, 2);
  }

  function dateKey(date, timeZone = safeTimeZone()) {
    try {
      const parts = Object.fromEntries(
        new Intl.DateTimeFormat("en-CA", {
          timeZone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit"
        })
          .formatToParts(date)
          .filter((part) => part.type !== "literal")
          .map((part) => [part.type, part.value])
      );
      return `${parts.year}-${parts.month}-${parts.day}`;
    } catch {
      return date.toISOString().slice(0, 10);
    }
  }

  function dateFromKey(key) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || "");
    if (!match) return validDate(key) || new Date();
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0);
  }

  function formatDateKey(key, options) {
    return new Intl.DateTimeFormat("en", options).format(dateFromKey(key));
  }

  function chartDayLabel(key, range) {
    const date = dateFromKey(key);
    if (key === state.todayDate) return "Today";
    if (range <= 7) return new Intl.DateTimeFormat("en", { weekday: "short" }).format(date).slice(0, 2);
    return new Intl.DateTimeFormat("en", { day: "numeric" }).format(date);
  }

  function relativeDateLabel(date) {
    const key = dateKey(date);
    const today = dateKey(new Date(correctedNow()));
    const yesterday = new Date(correctedNow());
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayKey = dateKey(yesterday);
    if (key === today) return "Today";
    if (key === yesterdayKey) return "Yesterday";
    return new Intl.DateTimeFormat("en", {
      timeZone: safeTimeZone(),
      weekday: "short",
      month: "short",
      day: "numeric"
    }).format(date);
  }

  function toDateTimeLocal(date) {
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return local.toISOString().slice(0, 16);
  }

  function updateLocalDate() {
    elements.localDate.textContent = new Intl.DateTimeFormat("en", {
      timeZone: safeTimeZone(),
      weekday: "long",
      month: "long",
      day: "numeric"
    }).format(new Date(correctedNow()));
  }

  function bindEvents() {
    elements.clockButton.addEventListener("click", handleClockAction);
    elements.retroButton.addEventListener("click", openRetroDialog);
    elements.retroCloseButton.addEventListener("click", closeRetroDialog);
    elements.retroCancelButton.addEventListener("click", closeRetroDialog);
    elements.retroForm.addEventListener("submit", submitRetroClockOut);
    elements.clockOutAt.addEventListener("input", () => {
      clearRetroError();
      updateRetroPreview();
    });
    elements.testPrintButton.addEventListener("click", testPrinter);
    elements.printerStatusButton.addEventListener("click", () => {
      elements.printerCard.scrollIntoView({ behavior: "smooth", block: "center" });
      window.setTimeout(() => elements.testPrintButton.focus({ preventScroll: true }), 450);
    });

    document.querySelectorAll(".range-picker button").forEach((button) => {
      button.addEventListener("click", () => {
        state.chartDays = Number(button.dataset.days) || 14;
        document.querySelectorAll(".range-picker button").forEach((candidate) => {
          const active = candidate === button;
          candidate.classList.toggle("is-active", active);
          candidate.setAttribute("aria-pressed", String(active));
        });
        renderStats();
      });
      if (!button.hasAttribute("aria-pressed")) button.setAttribute("aria-pressed", "false");
    });

    elements.retroDialog.addEventListener("click", (event) => {
      if (event.target === elements.retroDialog) closeRetroDialog();
    });
    elements.retroDialog.addEventListener("cancel", (event) => {
      if (state.retroBusy) event.preventDefault();
    });

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        void loadStatus({ quiet: true }).catch(() => {});
        void refreshReports();
      }
    });

    window.addEventListener("online", () => {
      void loadStatus({ quiet: true }).catch(() => {});
      void refreshReports();
    });

    window.addEventListener("offline", () => {
      showToast({
        type: "warning",
        title: "You're offline",
        message: "The timer keeps moving here, but clock actions need the home server."
      });
    });
  }

  async function init() {
    bindEvents();
    updateLocalDate();
    window.setInterval(renderTimeOnly, 1_000);
    window.setInterval(() => {
      if (!document.hidden) void loadStatus({ quiet: true }).catch(() => {});
    }, 30_000);
    window.setInterval(() => {
      if (!document.hidden) void refreshReports();
    }, 5 * 60_000);

    const [statusResult] = await Promise.allSettled([loadStatus(), loadStats(), loadHistory()]);
    if (statusResult.status === "fulfilled") renderStatus();
  }

  void init();
})();
