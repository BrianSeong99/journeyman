/** The office floor plan, in tiles. Screen position comes from iso(). */
export const TW = 32;
export const TH = 16;
export const WALL = 34;
export const GW = 20;
export const GH = 14;
const PAD = 8;
export const ORIGIN = { x: (GH * TW) / 2 + PAD, y: WALL + 14 };
export const WORLD = { w: ((GW + GH) * TW) / 2 + PAD * 2, h: ((GW + GH) * TH) / 2 + WALL + 14 + 16 };

export interface Pt {
  x: number;
  y: number;
}
export const iso = (x: number, y: number): Pt => ({ x: Math.round(ORIGIN.x + ((x - y) * TW) / 2), y: Math.round(ORIGIN.y + ((x + y) * TH) / 2) });

/** Ticket colour by kind of task. The office itself has no departments: one open floor. */
export const KINDS: Record<string, { name: string; color: string }> = {
  bug: { name: "Bug", color: "#e2543a" },
  feature: { name: "Feature", color: "#4f7fe0" },
  docs: { name: "Docs", color: "#2fa99b" },
  example: { name: "Example", color: "#e9962b" },
};
export const kindOf = (role?: string) => KINDS[role ?? ""] ?? { name: role ?? "Task", color: "#8a8fa6" };

/** Desk centres: two rows at the back and two at the front, with a lane down the middle from the door. */
export const DESKS: Pt[] = [1.7, 3.7, 10.3, 12.3].flatMap((y) => [1.6, 4.6, 7.6, 12.4, 15.4, 18.4].map((x) => ({ x, y })));
/** The worker stands at the near side of the desk, in view. */
export const seatOf = (desk: Pt): Pt => ({ x: desk.x + 0.62, y: desk.y + 0.62 });

const BODIES = ["#4f7fe0", "#dc5f95", "#2fa99b", "#7667d6", "#e9962b", "#5aa64b", "#c9584c", "#3d9bc4"];
/** A worker's colour comes from its name, so it is the same on every visit. */
export function bodyColor(name: string): string {
  let h = 7;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return BODIES[h % BODIES.length]!;
}

export const HUB = {
  lane: 6.9,
  boardStand: { x: 0.9, y: 7 },
  /** The job board hangs on the left wall along these tiles. */
  board: { y0: 5.35, y1: 8.65, cols: 7, rows: 2 },
  vault: { x: 6.4, y: 6.4 },
  reviewDesk: { x: 16, y: 6.3 },
  reviewer: { x: 14.8, y: 6.9 },
  queue: { x: 16.2, y: 7.6 },
  crate: { x: 18.4, y: 5.6 },
  /** The door is in the middle of the back wall. */
  door: { x: 10, y: 0.5 },
  backer: { x: 10, y: 1.3 },
};
