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

export interface Room {
  key: string;
  name: string;
  color: string;
  floor: [string, string];
  x0: number;
  y0: number;
  w: number;
}
export const ROOM_H = 5;
/** One room per contract in the bounty program's scope. */
export const ROOMS: Room[] = [
  { key: "splitter", name: "Splitter", color: "#4f7fe0", floor: ["#d5e0f6", "#c8d6f2"], x0: 0, y0: 0, w: 9 },
  { key: "subscription", name: "Subscription", color: "#e9962b", floor: ["#f8e6c9", "#f4dcb6"], x0: 11, y0: 0, w: 9 },
  { key: "stream", name: "Stream", color: "#2fa99b", floor: ["#cfeee9", "#bfe7e0"], x0: 0, y0: 9, w: 9 },
  { key: "vouchers", name: "Vouchers", color: "#7667d6", floor: ["#dfdaf6", "#d2ccf2"], x0: 11, y0: 9, w: 9 },
];
export const roomOf = (role?: string) => ROOMS.find((r) => r.key === role) ?? ROOMS[0]!;
export const roomAt = (x: number, y: number) => ROOMS.find((r) => x >= r.x0 && x < r.x0 + r.w && y >= r.y0 && y < r.y0 + ROOM_H);

/** Desk centres in a room; the worker stands at the near side of each, in view. */
export const desks = (room: Room): Pt[] =>
  [1.8, 3.8].flatMap((dy) => [1.6, 4.5, 7.4].map((dx) => ({ x: room.x0 + dx, y: room.y0 + dy })));
export const seatOf = (desk: Pt): Pt => ({ x: desk.x + 0.62, y: desk.y + 0.62 });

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
  /** The door is in the back wall, in the gap between the two back rooms. */
  door: { x: 10, y: 0.5 },
  backer: { x: 10, y: 1.3 },
};
