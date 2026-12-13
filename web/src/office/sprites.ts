/**
 * All the pixel art, drawn in code so there are no image files to ship.
 * Sprites are built once into small canvases and blitted each frame.
 */
import { GH, GW, HUB, ORIGIN, ROOMS, ROOM_H, TH, TW, WALL, WORLD, iso, roomAt } from "./layout";

export interface Sprite {
  canvas: HTMLCanvasElement;
  /** Where the sprite's foot point sits inside the canvas. */
  ax: number;
  ay: number;
}

const OUTLINE = "#1d2340";

function canvasOf(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  return { c, ctx };
}

/** Removes soft edges and draws a one-pixel dark outline, which is what makes it read as pixel art. */
function finish(c: HTMLCanvasElement, outline = true) {
  const ctx = c.getContext("2d")!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const solid = new Uint8Array(c.width * c.height);
  for (let i = 0; i < solid.length; i++) {
    solid[i] = d[i * 4 + 3]! >= 128 ? 1 : 0;
    d[i * 4 + 3] = solid[i] ? 255 : 0;
  }
  if (outline) {
    const [r, g, b] = [0x1d, 0x23, 0x40];
    for (let y = 0; y < c.height; y++) {
      for (let x = 0; x < c.width; x++) {
        const i = y * c.width + x;
        if (solid[i]) continue;
        const near = (x > 0 && solid[i - 1]) || (x < c.width - 1 && solid[i + 1]) || (y > 0 && solid[i - c.width]) || (y < c.height - 1 && solid[i + c.width]);
        if (near) d.set([r, g, b, 255], i * 4);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** A sprite from rows of characters and a palette. "." is empty. */
function fromMap(rows: string[], palette: Record<string, string>, anchorX?: number): Sprite {
  const w = rows[0]!.length;
  const { c, ctx } = canvasOf(w + 2, rows.length + 2);
  rows.forEach((row, y) => {
    for (let x = 0; x < w; x++) {
      const color = palette[row[x]!];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x + 1, y + 1, 1, 1);
    }
  });
  finish(c);
  return { canvas: c, ax: (anchorX ?? w / 2) + 1, ay: rows.length + 1 };
}

const shade = (hex: string, f: number) => {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
};

/** A box standing on the floor: w and d in tiles, h in pixels. */
function box(w: number, d: number, h: number, top: string, extra?: (ctx: CanvasRenderingContext2D, cx: number, baseY: number) => void, headroom = 0): Sprite {
  const hw = ((w + d) * TW) / 4;
  const hh = ((w + d) * TH) / 4;
  const { c, ctx } = canvasOf(Math.ceil(hw * 2) + 4, Math.ceil(hh * 2 + h) + 4 + headroom);
  const cx = Math.ceil(hw) + 2;
  const cy = Math.ceil(hh) + h + 2 + headroom; // base centre
  const p = (dx: number, dy: number, up = 0) => [cx + ((dx - dy) * TW) / 2, cy + ((dx + dy) * TH) / 2 - up] as const;
  const poly = (color: string, pts: (readonly [number, number])[]) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.fill();
  };
  const [N, E, S, W] = [p(-w / 2, -d / 2, h), p(w / 2, -d / 2, h), p(w / 2, d / 2, h), p(-w / 2, d / 2, h)];
  poly(shade(top, 0.72), [W, S, p(w / 2, d / 2), p(-w / 2, d / 2)]);
  poly(shade(top, 0.55), [S, E, p(w / 2, -d / 2), p(w / 2, d / 2)]);
  poly(top, [N, E, S, W]);
  extra?.(ctx, cx, cy);
  finish(c);
  return { canvas: c, ax: cx, ay: cy + Math.ceil(hh) };
}

// ---- robots --------------------------------------------------------------

const HEAD = ["..hhhhhhhh..", ".hhsssssshh.", ".hhsesseshh.", ".hhsssssshh.", "..hhhhhhhh..", "....nnnn...."];
const BLINK = ["..hhhhhhhh..", ".hhsssssshh.", ".hhsssssshh.", ".hhsssssshh.", "..hhhhhhhh..", "....nnnn...."];
const ANTENNA = [
  [".....aa.....", ".....hh....."],
  ["..a......a..", "..h......h.."],
  ["....aaaa....", ".....hh....."],
];
const BODY = ["..bbbbbbbb..", ".mbbbccbbbm.", ".mbbbbbbbbm.", ".mbbbbbbbbm.", "..bbbbbbbb.."];
const BODY_TYPE = ["..bbbbbbbb..", ".mbbbccbbbm.", "mmbbbbbbbbmm", "m.bbbbbbbb.m", "..bbbbbbbb.."];
const BODY_CHEER = ["m.bbbbbbbb.m", "mmbbbccbbbmm", "..bbbbbbbb..", "..bbbbbbbb..", "..bbbbbbbb.."];
const LEGS = [
  ["...dd..dd...", "...dd..dd...", "..ddd..ddd.."],
  ["...dd..dd...", "..ddd..dd...", ".......ddd.."],
  ["...dd..dd...", "...dd..ddd..", "..ddd......."],
];

export interface Look {
  body: string;
  head: string;
  eye: string;
  antenna: number;
}
export type Pose = "stand" | "walk1" | "walk2" | "type1" | "type2" | "cheer" | "blink";

const robots = new Map<string, Sprite>();
export function robot(look: Look, pose: Pose): Sprite {
  const key = `${look.body}${look.head}${look.eye}${look.antenna}${pose}`;
  let s = robots.get(key);
  if (!s) {
    const body = pose === "type1" ? BODY_TYPE : pose === "cheer" ? BODY_CHEER : BODY;
    const legs = LEGS[pose === "walk1" ? 1 : pose === "walk2" ? 2 : 0]!;
    const rows = [...ANTENNA[look.antenna % ANTENNA.length]!, ...(pose === "blink" ? BLINK : HEAD), ...body, ...legs];
    s = fromMap(rows, { a: look.eye, h: look.head, s: "#232a4a", e: look.eye, n: shade(look.head, 0.7), b: look.body, c: "#fff6c9", m: shade(look.body, 0.75), d: "#2c3357" });
    robots.set(key, s);
  }
  return s;
}

const HEADS = ["#eef2f6", "#d3dbe6", "#f6ecc9", "#e4e9d2"];
const EYES = ["#66f0ff", "#ffe35c", "#ff9bd2", "#9dff8a"];
export function lookFor(name: string, body: string): Look {
  let h = 2166136261;
  for (const ch of name) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return { body, head: HEADS[h % HEADS.length]!, eye: EYES[(h >>> 4) % EYES.length]!, antenna: (h >>> 8) % ANTENNA.length };
}

// ---- furniture and small things ------------------------------------------

let cache: Record<string, Sprite> | undefined;
export function props() {
  if (cache) return cache;
  const monitor = (led: string) => (ctx: CanvasRenderingContext2D, cx: number, baseY: number) => {
    ctx.fillStyle = "#3a4163";
    ctx.fillRect(cx - 5, baseY - 19, 10, 8);
    ctx.fillStyle = "#b9f3ff";
    ctx.fillRect(cx - 4, baseY - 18, 8, 5);
    ctx.fillStyle = led;
    ctx.fillRect(cx - 4, baseY - 18, 8, 1);
    ctx.fillStyle = "#3a4163";
    ctx.fillRect(cx - 1, baseY - 11, 2, 2);
  };
  const made: Record<string, Sprite> = {};
  for (const room of ROOMS) made[`desk:${room.key}`] = box(0.95, 0.6, 8, "#c9a26b", monitor(room.color), 12);
  made.review = box(1.7, 0.8, 9, "#8a6a4a", (ctx, cx, baseY) => {
    ctx.fillStyle = "#fffdf2";
    ctx.fillRect(cx - 9, baseY - 12, 7, 4);
    ctx.fillStyle = "#e2543a";
    ctx.fillRect(cx + 4, baseY - 15, 4, 5);
    ctx.fillStyle = "#7c2d1e";
    ctx.fillRect(cx + 5, baseY - 17, 2, 2);
  }, 8);
  made.vault = box(1.7, 1.3, 26, "#9aa6bd", (ctx, cx, baseY) => {
    // door and dial on the face that looks at the camera
    ctx.fillStyle = "#56617d";
    ctx.fillRect(cx - 18, baseY - 14, 14, 16);
    ctx.fillStyle = "#ffd23f";
    ctx.fillRect(cx - 13, baseY - 9, 4, 4);
    ctx.fillStyle = "#3a4163";
    ctx.fillRect(cx - 12, baseY - 8, 2, 2);
    ctx.fillStyle = "#ffd23f";
    ctx.fillRect(cx + 6, baseY - 9, 9, 2);
  });
  made.crate = box(0.95, 0.95, 10, "#d7b27a", (ctx, cx, baseY) => {
    ctx.fillStyle = "#8a6a4a";
    ctx.fillRect(cx - 12, baseY - 2, 9, 1);
    ctx.fillRect(cx + 3, baseY - 2, 9, 1);
  });
  made.plant = fromMap(["...gg.g...", ".gGgggGg..", "gggGgggGg.", ".gGggGggg.", "..ggggGg..", "...gGgg...", "....tt....", "..pppppp..", "..pppppp..", "...pppp..."], { g: "#3fa864", G: "#2c8550", t: "#6b4a2f", p: "#c8643f" });
  made.coin = fromMap([".yyy.", "yYyyy", "yYyyo", "yyyoo", ".yoo."], { y: "#ffd23f", Y: "#fff3b0", o: "#e0a31c" });
  made.shadow = (() => {
    const { c, ctx } = canvasOf(14, 6);
    ctx.fillStyle = "rgba(29,35,64,0.22)";
    for (const [x, y, w] of [[3, 0, 8], [1, 1, 12], [0, 2, 14], [0, 3, 14], [1, 4, 12], [3, 5, 8]] as const) ctx.fillRect(x, y, w, 1);
    return { canvas: c, ax: 7, ay: 3 };
  })();
  cache = made;
  return made;
}

const tickets = new Map<string, Sprite>();
export function ticket(color: string, state: "plain" | "funded" | "question"): Sprite {
  const key = color + state;
  let s = tickets.get(key);
  if (!s) {
    const rows = ["cccccc", "cccccc", "wwwwww", "wllllw", "wwwwww", "wlllww", "wwwwww"];
    if (state === "funded") rows[5] = "wllwyy", (rows[6] = "wwwwyy");
    if (state === "question") rows.splice(2, 5, "wwqqww", "wwwqww", "wwqwww", "wwwwww", "wwqwww");
    s = fromMap(rows, { c: color, w: "#fffdf2", l: "#c9c4b4", y: "#ffd23f", q: "#e2543a" });
    tickets.set(key, s);
  }
  return s;
}

// ---- the room itself -----------------------------------------------------

function diamond(ctx: CanvasRenderingContext2D, cx: number, cy: number, color: string) {
  ctx.fillStyle = color;
  for (let i = 0; i < TH / 2; i++) {
    const half = (i + 1) * 2;
    ctx.fillRect(cx - half, cy - TH / 2 + i, half * 2, 1);
    ctx.fillRect(cx - half, cy + TH / 2 - 1 - i, half * 2, 1);
  }
}

/** Where ticket number `slot` hangs on the job board. */
export function boardSlot(slot: number) {
  const { y0, y1, cols, rows } = HUB.board;
  const col = slot % cols;
  const row = Math.floor(slot / cols) % rows;
  const t = y0 + 0.35 + (col * (y1 - y0 - 0.7)) / (cols - 1);
  return { x: Math.round(ORIGIN.x - (t * TW) / 2), y: Math.round(ORIGIN.y + (t * TH) / 2 - WALL + 9 + row * 11) };
}

/** Floor, walls, windows, the job board and the door: everything that never moves. */
export function background(): HTMLCanvasElement {
  const { c, ctx } = canvasOf(WORLD.w, WORLD.h);

  // floor
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      const room = roomAt(x, y);
      const alt = (x + y) % 2;
      const p = iso(x + 0.5, y + 0.5);
      diamond(ctx, p.x, p.y, room ? room.floor[alt]! : alt ? "#e3ddcf" : "#dbd4c4");
    }
  }
  // a coloured threshold where each room meets the corridor
  for (const room of ROOMS) {
    const edgeY = room.y0 === 0 ? ROOM_H - 1 : room.y0;
    for (let x = room.x0; x < room.x0 + room.w; x++) {
      const p = iso(x + 0.5, edgeY + 0.5);
      ctx.fillStyle = room.color;
      for (let i = 0; i < 16; i++) ctx.fillRect(room.y0 === 0 ? p.x - 16 + i : p.x + i, room.y0 === 0 ? p.y + Math.floor(i / 2) : p.y - 8 + Math.floor(i / 2), 1, 2);
    }
  }
  // front edge of the floor slab
  for (let dx = 0; dx <= (GW * TW) / 2; dx++) {
    const a = iso(0, GH);
    ctx.fillStyle = "#a89f8a";
    ctx.fillRect(a.x + dx, a.y + Math.floor(dx / 2), 1, 5);
  }
  for (let dx = 0; dx <= (GH * TW) / 2; dx++) {
    const a = iso(GW, 0);
    ctx.fillStyle = "#8f8672";
    ctx.fillRect(a.x - dx, a.y + Math.floor(dx / 2), 1, 5);
  }

  // back walls, one pixel column at a time so the edges stay crisp
  const column = (px: number, py: number, t: number, left: boolean) => {
    const base = left ? "#ded5bf" : "#f3ecda";
    ctx.fillStyle = base;
    ctx.fillRect(px, py - WALL, 1, WALL);
    ctx.fillStyle = OUTLINE;
    ctx.fillRect(px, py - WALL - 1, 1, 1);
    ctx.fillStyle = left ? "#b9ae93" : "#cfc5a9";
    ctx.fillRect(px, py - 3, 1, 3);
    return t;
  };
  for (let dx = 0; dx < (GH * TW) / 2; dx++) {
    const t = dx / (TW / 2); // tiles along y
    const px = ORIGIN.x - 1 - dx;
    const py = ORIGIN.y + Math.floor(dx / 2);
    column(px, py, t, true);
    const { y0, y1 } = HUB.board;
    if (t >= y0 && t <= y1) {
      const edge = t - y0 < 0.12 || y1 - t < 0.12;
      ctx.fillStyle = edge ? "#7a5a3a" : "#c99a62";
      ctx.fillRect(px, py - WALL + 5, 1, 24);
      if (!edge) {
        ctx.fillStyle = "#7a5a3a";
        ctx.fillRect(px, py - WALL + 5, 1, 2);
        ctx.fillRect(px, py - WALL + 27, 1, 2);
      }
    } else if ((t > 1.2 && t < 3.6) || (t > 10.4 && t < 12.8)) {
      ctx.fillStyle = "#9fdcf2";
      ctx.fillRect(px, py - WALL + 8, 1, 14);
      ctx.fillStyle = "#fffdf2";
      ctx.fillRect(px, py - WALL + 7, 1, 1);
      ctx.fillRect(px, py - WALL + 22, 1, 1);
    }
  }
  for (let dx = 0; dx < (GW * TW) / 2; dx++) {
    const t = dx / (TW / 2); // tiles along x
    const px = ORIGIN.x + dx;
    const py = ORIGIN.y + Math.floor(dx / 2);
    column(px, py, t, false);
    const room = ROOMS.find((r) => r.y0 === 0 && t > r.x0 + 1.2 && t < r.x0 + r.w - 1.2);
    if (room) {
      const frame = t - room.x0 - 1.2 < 0.1 || room.x0 + room.w - 1.2 - t < 0.1 || Math.abs(((t - room.x0 - 1.2) % 2.2) - 2.2) < 0.08;
      ctx.fillStyle = frame ? "#fffdf2" : "#9fdcf2";
      ctx.fillRect(px, py - WALL + 8, 1, 14);
      ctx.fillStyle = "#fffdf2";
      ctx.fillRect(px, py - WALL + 7, 1, 1);
      ctx.fillRect(px, py - WALL + 22, 1, 1);
      ctx.fillStyle = room.color;
      ctx.fillRect(px, py - WALL + 1, 1, 3);
    }
    if (t > 9.5 && t < 10.5) {
      // the door
      const edge = t - 9.5 < 0.1 || 10.5 - t < 0.1;
      ctx.fillStyle = edge ? "#5a4028" : "#8a6a4a";
      ctx.fillRect(px, py - 27, 1, 27);
      if (Math.abs(t - 10.25) < 0.06) {
        ctx.fillStyle = "#ffd23f";
        ctx.fillRect(px, py - 13, 1, 2);
      }
    }
  }
  // wall corner
  ctx.fillStyle = OUTLINE;
  ctx.fillRect(ORIGIN.x - 1, ORIGIN.y - WALL - 1, 2, WALL + 1);
  return c;
}
