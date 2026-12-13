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

export type RoleKey = "research" | "engineering" | "design" | "marketing" | "legal" | "operations";
export interface Room {
  key: RoleKey;
  name: string;
  color: string;
  floor: [string, string];
  x0: number;
  y0: number;
}
export const ROOM_W = 6;
export const ROOM_H = 5;
export const ROOMS: Room[] = [
  { key: "research", name: "Research", color: "#4f7fe0", floor: ["#d5e0f6", "#c8d6f2"], x0: 0, y0: 0 },
  { key: "engineering", name: "Engineering", color: "#e9962b", floor: ["#f8e6c9", "#f4dcb6"], x0: 7, y0: 0 },
  { key: "design", name: "Design", color: "#dc5f95", floor: ["#f7d9e6", "#f3cbdc"], x0: 14, y0: 0 },
  { key: "marketing", name: "Marketing", color: "#e2543a", floor: ["#f8d8d0", "#f4c9bf"], x0: 0, y0: 9 },
  { key: "legal", name: "Legal", color: "#7667d6", floor: ["#dfdaf6", "#d2ccf2"], x0: 7, y0: 9 },
  { key: "operations", name: "Operations", color: "#2fa99b", floor: ["#cfeee9", "#bfe7e0"], x0: 14, y0: 9 },
];
export const roomOf = (role?: string) => ROOMS.find((r) => r.key === role) ?? ROOMS[1]!;
export const roomAt = (x: number, y: number) => ROOMS.find((r) => x >= r.x0 && x < r.x0 + ROOM_W && y >= r.y0 && y < r.y0 + ROOM_H);

/** Desk centres in a room; the worker stands at the near side of each, in view. */
export const desks = (room: Room): Pt[] => [
  { x: room.x0 + 1.7, y: room.y0 + 1.8 },
  { x: room.x0 + 4.3, y: room.y0 + 1.8 },
  { x: room.x0 + 1.7, y: room.y0 + 3.8 },
  { x: room.x0 + 4.3, y: room.y0 + 3.8 },
];
export const seatOf = (desk: Pt): Pt => ({ x: desk.x + 0.62, y: desk.y + 0.62 });

export const HUB = {
  lane: 6.9,
  boardStand: { x: 0.9, y: 7 },
  /** The job board hangs on the left wall along these tiles. */
  board: { y0: 5.35, y1: 8.65, cols: 7, rows: 2 },
  vault: { x: 9.6, y: 6.4 },
  reviewDesk: { x: 16, y: 6.3 },
  reviewer: { x: 14.8, y: 6.9 },
  queue: { x: 16.2, y: 7.6 },
  crate: { x: 18.4, y: 5.6 },
  /** The door is in the back wall, in the gap between Engineering and Design. */
  door: { x: 13.5, y: 0.5 },
  backer: { x: 13.5, y: 1.1 },
};
