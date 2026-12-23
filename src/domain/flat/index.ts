/**
 * The living flat (D-085): which room of the drawing each page belongs to, what a lit room means, and the
 * colour of the sky. Pure: no I/O, no React. `tests/unit/flat` fails if a page has no place here.
 */
export type RoomKey = "money" | "downtime" | "food" | "house" | "intern";
/** "plain" has no drawing at all: the emergency screen (FSD-CARE-01-AC2). */
export type Depth = "home" | "hub" | "sub" | "plain";
export interface Place {
  room: RoomKey | null;
  depth: Depth;
}

/** Each room's box in the 390 × 780 drawing: left, top, width, floor line, and the height worth a close-up. */
export const ROOMS: Record<RoomKey, { x: number; y: number; w: number; floor: number; detail: number }> = {
  money: { x: 16, y: 220, w: 175, floor: 420, detail: 352 },
  downtime: { x: 199, y: 220, w: 175, floor: 420, detail: 384 },
  food: { x: 16, y: 430, w: 175, floor: 636, detail: 562 },
  house: { x: 199, y: 430, w: 175, floor: 636, detail: 520 },
  intern: { x: 205, y: 100, w: 172, floor: 206, detail: 182 },
};
export const WORLD = { w: 390, h: 780, top: 20, ground: 644 };

const HUBS: Record<string, RoomKey> = {
  "/finance": "money",
  "/household/movies": "downtime",
  "/household/meals": "food",
  "/household": "house",
  "/intern": "intern",
};
/** Longest prefix wins. Inbox and Profile sit by the front door, in the hall. */
const OWNS: [prefix: string, room: RoomKey][] = [
  ["/finance", "money"],
  ["/household/movies", "downtime"],
  ["/household/polls", "downtime"],
  ["/household/meals", "food"],
  ["/household/groceries", "food"],
  ["/household/pantry", "food"],
  ["/household", "house"],
  ["/intern", "intern"],
  ["/inbox", "house"],
  ["/profile", "house"],
];

export function placeFor(pathname: string): Place {
  const path = pathname.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  if (path === "/") return { room: null, depth: "home" };
  if (HUBS[path]) return { room: HUBS[path], depth: "hub" };
  if (path === "/household/emergency") return { room: "house", depth: "plain" };
  let best: [string, RoomKey] | null = null;
  for (const o of OWNS) if ((path === o[0] || path.startsWith(`${o[0]}/`)) && o[0].length > (best?.[0].length ?? 0)) best = o;
  return { room: best?.[1] ?? null, depth: "sub" };
}

/** What is waiting on the viewer. Never what anyone else has or hasn't done, and never who is home. */
export interface Waiting {
  paymentsToConfirm: number;
  filmVotes: number;
  mealVotes: number;
  decisions: number;
  rulesToAccept: boolean;
  urgentRepairs: number;
}

export function litRooms(w: Waiting): RoomKey[] {
  const lit: RoomKey[] = [];
  if (w.paymentsToConfirm > 0) lit.push("money");
  if (w.filmVotes > 0) lit.push("downtime");
  if (w.mealVotes > 0) lit.push("food");
  if (w.decisions > 0 || w.rulesToAccept || w.urgentRepairs > 0) lit.push("house");
  return lit;
}

export function lightsLine(lit: number): string {
  return lit === 0 ? "Every light is off. Nothing needs you." : lit === 1 ? "One room has a light on for you." : `${lit} rooms have a light on for you.`;
}

const SKY: [hour: number, r: number, g: number, b: number][] = [
  [0, 16, 20, 42], [4.5, 22, 26, 54], [6.5, 138, 72, 84], [9, 36, 104, 138], [16, 32, 98, 136], [18.5, 146, 64, 62], [20.5, 40, 28, 72], [24, 16, 20, 42],
];

/** Sky colour and where the sun or moon sits, for an hour of the day in India (0–24). Dark enough for white text at any hour; it stays clear of the greeting. */
export function skyAt(hour: number): { rgb: string; day: boolean; night: boolean; x: number; y: number } {
  const h = ((hour % 24) + 24) % 24;
  const i = SKY.findIndex((k) => k[0] > h);
  const [a, b] = [SKY[i - 1], SKY[i]];
  const f = (h - a[0]) / (b[0] - a[0]);
  const mix = (n: 1 | 2 | 3) => Math.round(a[n] + (b[n] - a[n]) * f);
  const day = h >= 6 && h < 18.5;
  const t = day ? (h - 6) / 12.5 : ((h - 18.5 + 24) % 24) / 11.5;
  return { rgb: `rgb(${mix(1)} ${mix(2)} ${mix(3)})`, day, night: h < 5 || h > 20, x: Math.round(252 + t * 100), y: Math.round(78 - Math.sin(t * Math.PI) * 28) };
}
