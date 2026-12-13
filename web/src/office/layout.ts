/** The office floor plan, in tiles. Screen position comes from iso(). */
export const TW = 32;
export const TH = 16;
export const WALL = 34;
export const GW = 12;
export const GH = 9;
const PAD = 6;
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

/** Desk centres: a row at the back and a row at the front, with the lane between them. */
export const DESKS: Pt[] = [
  // The back row leaves a gap so nobody sits hidden behind the vault.
  ...[1.6, 6.0, 8.2].map((x) => ({ x, y: 1.3 })),
  ...[1.3, 3.4, 5.5, 7.6, 9.7].map((x) => ({ x, y: 7.2 })),
];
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
  /** The strip of floor between the two rows of desks, where people walk. */
  corridor: { y0: 3, y1: 6 },
  lane: 4.9,
  boardStand: { x: 0.9, y: 4.8 },
  /** The job board hangs on the left wall along these tiles. */
  board: { y0: 2.9, y1: 6.5, cols: 6, rows: 2 },
  vault: { x: 6.3, y: 3.8 },
  reviewDesk: { x: 9.0, y: 4.2 },
  reviewer: { x: 7.9, y: 5.0 },
  queue: { x: 9.0, y: 5.6 },
  crate: { x: 11.2, y: 3.0 },
  /** The door is in the back wall. */
  door: { x: 10.4, y: 0.5 },
  backer: { x: 10.4, y: 1.4 },
};
