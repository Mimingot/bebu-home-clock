export interface ClockDisplayStatus {
  active: boolean;
  sessionSeconds: number;
  todaySeconds: number;
}

function hoursMinutes(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const hours = String(Math.floor(minutes / 60)).padStart(2, "0");
  return hours + ":" + String(minutes % 60).padStart(2, "0");
}

function line(
  id: string, display: "front" | "back", y: number, text: string,
  font: "small" | "normal" | "bold", color = "#FFFFFFFF"
) {
  return { id, type: "text" as const, display, x: 2, y, align: "top_left" as const, font, color, text };
}

export function frame(status: ClockDisplayStatus | null, message?: string) {
  const session = status ? hoursMinutes(status.sessionSeconds) : "--:--";
  const today = status ? hoursMinutes(status.todaySeconds) : "--:--";
  const active = status?.active;
  const frontTitle = active ? "SHIFT " + session : status ? "OFF SHIFT" : "HOME CLOCK";
  const backTitle = status ? (active ? "Clocked in" : "Clocked out") : "Home Clock";
  const hint = active ? "Start to clock out" : "Start to clock in";

  // Small capitals have five rows of ink. The bolder first row uses seven.
  // The y positions account for two transparent rows above both device fonts.
  return [
    line("shift", "front", -1, frontTitle, frontTitle.length > 11 ? "small" : "bold",
      active ? "#83F1A1FF" : "#FFFFFFFF"),
    line("today", "front", 8, "TODAY " + today, "small"),
    line("state", "back", 1, backTitle, "bold"),
    line("session", "back", 16, "Session   " + session, "normal"),
    line("total", "back", 29, "Today     " + today, "normal"),
    line("action", "back", 46, message || (status ? hint : "Connecting..."), "normal")
  ];
}
