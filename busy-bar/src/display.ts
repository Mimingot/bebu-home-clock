export interface ClockDisplayStatus {
  active: boolean;
  sessionSeconds: number;
  todaySeconds: number;
}

export const themes = ["clock", "ember", "garden"] as const;
export type Theme = typeof themes[number];

const palettes = {
  clock:  { base: "#fff9e9", accent: "#a9edc3", bottom: "#bcdcc4", dim: "#648278" },
  ember:  { base: "#ffeac3", accent: "#ffa383", bottom: "#f4b889", dim: "#937365" },
  garden: { base: "#e5f4d8", accent: "#f3c868", bottom: "#bcdcc4", dim: "#65937c" }
};

const numbers: Record<string, string[]> = {
  "0": ["01110","11011","11011","11011","11011","11011","01110"],
  "1": ["00110","01110","00110","00110","00110","00110","01111"],
  "2": ["01110","11011","00011","00110","01100","11000","11111"],
  "3": ["11110","00011","00011","01110","00011","00011","11110"],
  "4": ["00011","00111","01111","11011","11111","00011","00011"],
  "5": ["11111","11000","11000","11110","00011","00011","11110"],
  "6": ["01110","11000","11000","11110","11011","11011","01110"],
  "7": ["11111","00011","00011","00110","00110","01100","01100"],
  "8": ["01110","11011","11011","01110","11011","11011","01110"],
  "9": ["01110","11011","11011","01111","00011","00011","01110"],
  ":": ["0","0","1","0","1","0","0"]
};

const small: Record<string, string[]> = {
  "0": ["111","101","101","101","111"], "1": ["010","110","010","010","111"],
  "2": ["110","001","010","100","111"], "3": ["110","001","010","001","110"],
  "4": ["101","101","111","001","001"], "5": ["111","100","110","001","110"],
  "6": ["011","100","111","101","111"], "7": ["111","001","010","010","010"],
  "8": ["111","101","111","101","111"], "9": ["111","101","111","001","110"],
  ":": ["0","1","0","1","0"], " ": ["0","0","0","0","0"],
  "T": ["111","010","010","010","010"], "O": ["010","101","101","101","010"],
  "D": ["110","101","101","101","110"], "A": ["010","101","111","101","101"],
  "Y": ["101","101","010","010","010"]
};

function duration(seconds: number, withSeconds: boolean): string {
  const n = Math.floor(seconds);
  const hours = Math.floor(n / 3600);
  const minutes = String(Math.floor(n / 60) % 60).padStart(2, "0");
  if (!withSeconds) return hours + ":" + minutes;
  return (hours ? hours + ":" : "") + minutes + ":" + String(n % 60).padStart(2, "0");
}

// A 46-pixel strip sits beside the 24-pixel animated sprite. Only this strip
// changes each second. XPM2 preserves the two pixel fonts and per-digit colors.
function clockBitmap(status: ClockDisplayStatus | null, theme: Theme, right: number) {
  if (!status || (!status.active && !status.todaySeconds)) return "! XPM2\n1 1 1 1\n. c none\n.";
  const palette = palettes[theme];
  const width = 46;
  const rows: string[][] = Array.from({ length: 16 }, () => Array(width).fill("."));
  function write(text: string, y: number, large: boolean, color: (index: number, row: number) => string) {
    // Use the small font for exceptionally long sessions that exceed 999 hours.
    const tall = large && text.length <= 9;
    const font = tall ? numbers : small;
    const inkWidth = text.split("").reduce((sum, ch) => sum + font[ch][0].length + 1, -1);
    let x = right - inkWidth + 1;
    const sourceRows = tall ? [0,1,1,2,3,4,5,5,6] : [0,1,2,3,4];
    for (let i = 0; i < text.length; i++) {
      const glyph = font[text[i]];
      for (let dy = 0; dy < sourceRows.length; dy++) {
        const source = glyph[sourceRows[dy]];
        for (let dx = 0; dx < source.length; dx++) {
          if (source[dx] === "1" && x + dx >= 0) rows[y + dy][x + dx] = color(i, dy);
        }
      }
      x += glyph[0].length + 1;
    }
  }
  const today = duration(status.todaySeconds, false);
  if (status.active) {
    const timer = duration(status.sessionSeconds, true);
    write(timer, 0, true, (i, row) => {
      if (timer[i] === ":") return "d";
      if (i >= timer.length - 2) return "a";
      return theme === "ember" && row >= 7 ? "h" : "w";
    });
    write("TODAY " + today, 11, false, i => i < 5 ? "d" : "b");
  } else {
    write("TODAY", 0, false, () => "b");
    write(today, 7, true, () => "w");
  }
  return ["! XPM2", "46 16 6 1", ". c none", "w c " + palette.base, "d c " + palette.dim,
    "a c " + palette.accent, "b c " + palette.bottom, "h c #ffc781",
    ...rows.map(row => row.join(""))].join("\n");
}

function line(
  id: string, display: "front" | "back", x: number, y: number,
  text: string, font: "small" | "normal" | "bold"
) {
  return { id, type: "text" as const, display, x, y, z_index: 20, align: "top_left" as const, font, text };
}

export function frame(status: ClockDisplayStatus | null, message?: string, theme: Theme = "clock") {
  const wide = status !== null && !status.active && status.todaySeconds === 0;
  const mode = status?.active ? "active" : wide ? "idle" : "total";
  const mirror = theme === "garden";
  const scene = {
    id: "scene", type: "animation" as const, display: "front" as const, x: mirror && !wide ? 48 : 0,
    y: 0, z_index: 0, align: "top_left" as const, path: "animations/" + theme + "-" + mode + ".anim",
    section: "loop", loop: true
  };
  const stripX = mirror ? 0 : 24;
  const digits = {
    id: "digits", type: "xpmbitmap" as const, display: "front" as const,
    x: stripX, y: 0, align: "top_left" as const, z_index: 10,
    data: clockBitmap(status, theme, mirror ? 44 : 45)
  };
  const state = status ? (status.active ? "Clocked in" : "Clocked out") : "Home Clock";
  const session = status ? duration(status.sessionSeconds, true) : "--:--";
  const today = status ? duration(status.todaySeconds, false) : "--:--";
  const hint = status?.active ? "Start to clock out" : "Start to clock in";
  return [
    scene, digits,
    line("connection", "front", stripX + 1, 3, status ? "" : message ? "OFFLINE" : "LOADING", "small"),
    line("state", "back", 2, 0, state, "bold"),
    line("session", "back", 2, 13, "Session   " + session, "normal"),
    line("total", "back", 2, 25, "Today     " + today, "normal"),
    line("action", "back", 2, 39, message || (status ? hint : "Connecting..."), "normal"),
    line("theme", "back", 2, 51, "Turn wheel: " + theme[0].toUpperCase() + theme.slice(1), "small")
  ];
}
