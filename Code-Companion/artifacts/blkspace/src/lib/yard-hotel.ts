/**
 * One 2D tile room per yard.
 * Fan-out stays O(K) with K = HOTEL_CAP. Movement is one orthogonal step.
 * The dev server is the shared copy. This module is the offline copy.
 */

export const HOTEL_COLS = 12;
export const HOTEL_ROWS = 8;
export const HOTEL_CAP = 25;
export const HOTEL_STALE_MS = 12_000;
export const HOTEL_CHAT_MAX = 40;
export const HOTEL_FURNITURE_MAX = 12;
export const HOTEL_SAY_MAX = 80;

export const DOLL_HAIR = ["crop", "locs", "puffs", "fade", "braids"] as const;
export const DOLL_TOP = ["tee", "hoodie", "letter", "coat"] as const;
export const DOLL_BOTTOM = ["jeans", "shorts", "skirt", "kicks"] as const;

export const DOLL_SWATCH: Record<string, string> = {
  crop: "#1c1917",
  locs: "#3f2a1d",
  puffs: "#292524",
  fade: "#0c0a09",
  braids: "#57534e",
  tee: "#ea580c",
  hoodie: "#1d4ed8",
  letter: "#b45309",
  coat: "#111827",
  jeans: "#1e3a8a",
  shorts: "#0f766e",
  skirt: "#be185d",
  kicks: "#e7e5e4",
};

export const FURNITURE_KINDS = {
  sofa: { label: "Sofa", w: 2, h: 1, solid: true },
  desk: { label: "Desk", w: 2, h: 1, solid: true },
  plant: { label: "Plant", w: 1, h: 1, solid: true },
  booth: { label: "Booth", w: 2, h: 1, solid: true },
  rug: { label: "Rug", w: 2, h: 2, solid: false },
} as const;

export type FurnitureKind = keyof typeof FURNITURE_KINDS;
export type Dir = "n" | "e" | "s" | "w";

export interface Doll {
  hair: (typeof DOLL_HAIR)[number];
  top: (typeof DOLL_TOP)[number];
  bottom: (typeof DOLL_BOTTOM)[number];
}

export interface Occupant {
  clientId: string;
  handle: string;
  displayName: string;
  x: number;
  y: number;
  dir: Dir;
  doll: Doll;
  seenAt: number;
}

export interface Furniture {
  id: string;
  kind: FurnitureKind;
  x: number;
  y: number;
}

export interface ChatLine {
  id: string;
  clientId: string;
  handle: string;
  text: string;
  at: number;
}

export interface HotelRoom {
  yardId: string;
  seq: number;
  occupants: Occupant[];
  furniture: Furniture[];
  chat: ChatLine[];
}

export interface HotelStep {
  yardId: string;
  clientId: string;
  handle?: string;
  displayName?: string;
  x?: number;
  y?: number;
  dir?: Dir;
  doll?: Partial<Doll>;
  spawn?: boolean;
  leave?: boolean;
  say?: string;
  place?: { kind?: string; x?: number; y?: number };
  removeFurnitureId?: string;
}

export interface StepResult {
  ok: boolean;
  room: HotelRoom;
  error?: string;
  notice?: string;
}

export const DEFAULT_DOLL: Doll = {
  hair: "crop",
  top: "tee",
  bottom: "jeans",
};

const DIRS = new Set<Dir>(["n", "e", "s", "w"]);
const STORE = "blkspace_yard_hotel_v1_";

export function emptyRoom(yardId: string): HotelRoom {
  return {
    yardId: sanitizeYard(yardId),
    seq: 0,
    occupants: [],
    furniture: [],
    chat: [],
  };
}

export function sanitizeYard(value: string): string {
  const yard = value.trim().toLowerCase();
  return /^[a-z0-9_-]{1,32}$/.test(yard) ? yard : "tsu";
}

export function sanitizeClientId(value: string | undefined): string | null {
  const id = String(value || "").trim().toLowerCase();
  return /^[a-z0-9_-]{4,40}$/.test(id) ? id : null;
}

function sanitizeHandle(value: string | undefined): string {
  const handle = (value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, 30);
  return handle || "guest";
}

function sanitizeName(value: string | undefined, handle: string): string {
  const name = (value || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 24);
  return name || handle;
}

function sanitizeSay(value: string | undefined): string {
  return (value || "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, HOTEL_SAY_MAX);
}

export function sanitizeDoll(value: Partial<Doll> | undefined): Doll {
  const hair = DOLL_HAIR.find((id) => id === value?.hair) || DEFAULT_DOLL.hair;
  const top = DOLL_TOP.find((id) => id === value?.top) || DEFAULT_DOLL.top;
  const bottom = DOLL_BOTTOM.find((id) => id === value?.bottom) || DEFAULT_DOLL.bottom;
  return { hair, top, bottom };
}

function inGrid(x: number, y: number): boolean {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < HOTEL_COLS && y < HOTEL_ROWS;
}

export function furnitureCells(piece: Furniture): { x: number; y: number }[] {
  const spec = FURNITURE_KINDS[piece.kind];
  const cells: { x: number; y: number }[] = [];
  for (let dy = 0; dy < spec.h; dy++) {
    for (let dx = 0; dx < spec.w; dx++) cells.push({ x: piece.x + dx, y: piece.y + dy });
  }
  return cells;
}

function solidAt(room: HotelRoom, x: number, y: number): boolean {
  return room.furniture.some((piece) => {
    if (!FURNITURE_KINDS[piece.kind].solid) return false;
    return furnitureCells(piece).some((cell) => cell.x === x && cell.y === y);
  });
}

function occupiedAt(room: HotelRoom, x: number, y: number, ignore?: string): boolean {
  return room.occupants.some((person) => person.clientId !== ignore && person.x === x && person.y === y);
}

function firstFree(room: HotelRoom): { x: number; y: number } | null {
  for (let y = 0; y < HOTEL_ROWS; y++) {
    for (let x = 0; x < HOTEL_COLS; x++) {
      if (!solidAt(room, x, y) && !occupiedAt(room, x, y)) return { x, y };
    }
  }
  return null;
}

function oneStep(from: { x: number; y: number }, to: { x: number; y: number }): boolean {
  const dx = Math.abs(from.x - to.x);
  const dy = Math.abs(from.y - to.y);
  return (dx === 0 && dy === 0) || dx + dy === 1;
}

function prune(room: HotelRoom, now: number): HotelRoom {
  return {
    ...room,
    occupants: room.occupants.filter((person) => now - person.seenAt <= HOTEL_STALE_MS),
  };
}

function overlaps(room: HotelRoom, candidate: Furniture): boolean {
  const cells = furnitureCells(candidate);
  return room.furniture.some((piece) =>
    furnitureCells(piece).some((cell) => cells.some((next) => next.x === cell.x && next.y === cell.y)),
  );
}

export function applyHotelStep(room: HotelRoom, step: HotelStep, now: number): StepResult {
  const yardId = sanitizeYard(step.yardId || room.yardId);
  const clientId = sanitizeClientId(step.clientId);
  if (!clientId) {
    return { ok: false, room, error: "Missing client id." };
  }
  let next = prune({ ...room, yardId }, now);
  if (step.leave) {
    next = {
      ...next,
      occupants: next.occupants.filter((person) => person.clientId !== clientId),
    };
    return { ok: true, room: next };
  }

  const existing = next.occupants.find((person) => person.clientId === clientId);
  if (!existing && next.occupants.length >= HOTEL_CAP) {
    return { ok: false, room: next, error: `This yard room is full (${HOTEL_CAP}).` };
  }

  const handle = sanitizeHandle(step.handle || existing?.handle);
  const displayName = sanitizeName(step.displayName || existing?.displayName, handle);
  const doll = sanitizeDoll(step.doll || existing?.doll);
  const dir: Dir = step.dir && DIRS.has(step.dir) ? step.dir : existing?.dir || "s";
  let notice: string | undefined;
  let x = existing?.x ?? 1;
  let y = existing?.y ?? 1;

  if (!existing) {
    const free = firstFree(next);
    if (!free) return { ok: false, room: next, error: "No open tile." };
    x = free.x;
    y = free.y;
  } else if (inGrid(Number(step.x), Number(step.y))) {
    const target = { x: Number(step.x), y: Number(step.y) };
    if (!oneStep(existing, target)) {
      notice = "One tile at a time.";
    } else if (solidAt(next, target.x, target.y)) {
      notice = "That tile is furniture.";
    } else if (occupiedAt(next, target.x, target.y, clientId)) {
      notice = "Someone is standing there.";
    } else {
      x = target.x;
      y = target.y;
    }
  }

  const person: Occupant = { clientId, handle, displayName, x, y, dir, doll, seenAt: now };
  next = {
    ...next,
    occupants: existing
      ? next.occupants.map((row) => (row.clientId === clientId ? person : row))
      : [...next.occupants, person],
  };

  if (step.removeFurnitureId) {
    next = {
      ...next,
      furniture: next.furniture.filter((piece) => piece.id !== step.removeFurnitureId),
    };
  }

  if (step.place) {
    const kind = step.place.kind as FurnitureKind;
    const spec = FURNITURE_KINDS[kind];
    const px = Number(step.place.x);
    const py = Number(step.place.y);
    if (!spec || !Number.isInteger(px) || !Number.isInteger(py)) {
      notice = notice || "That piece does not fit.";
    } else if (next.furniture.length >= HOTEL_FURNITURE_MAX) {
      notice = `The room holds ${HOTEL_FURNITURE_MAX} pieces.`;
    } else {
      const piece: Furniture = { id: `f${next.seq + 1}`, kind, x: px, y: py };
      const inside = furnitureCells(piece).every((cell) => inGrid(cell.x, cell.y));
      if (!inside || overlaps(next, piece)) notice = "That piece does not fit.";
      else {
        next = { ...next, seq: next.seq + 1, furniture: [...next.furniture, piece] };
      }
    }
  }

  const say = sanitizeSay(step.say);
  if (say) {
    const line: ChatLine = {
      id: `c${next.seq + 1}`,
      clientId,
      handle,
      text: say,
      at: now,
    };
    const chat = [...next.chat, line].slice(-HOTEL_CHAT_MAX);
    next = { ...next, seq: next.seq + 1, chat };
  }

  return { ok: true, room: next, notice };
}

export function loadHotelRoom(yardId: string): HotelRoom {
  const yard = sanitizeYard(yardId);
  try {
    const raw = localStorage.getItem(STORE + yard);
    if (!raw) return emptyRoom(yard);
    const parsed = JSON.parse(raw) as HotelRoom;
    if (!parsed || parsed.yardId !== yard || !Array.isArray(parsed.occupants)) return emptyRoom(yard);
    return parsed;
  } catch {
    return emptyRoom(yard);
  }
}

export function saveHotelRoom(room: HotelRoom): void {
  try {
    localStorage.setItem(STORE + room.yardId, JSON.stringify(room));
    window.dispatchEvent(new CustomEvent("blkspace-hotel", { detail: room.yardId }));
  } catch {
    /* quota or non-browser */
  }
}

const DOLL_KEY = "blkspace_hotel_doll_v1";

export function loadDoll(): Doll {
  try {
    const raw = localStorage.getItem(DOLL_KEY);
    if (!raw) return DEFAULT_DOLL;
    return sanitizeDoll(JSON.parse(raw) as Partial<Doll>);
  } catch {
    return DEFAULT_DOLL;
  }
}

export function saveDoll(doll: Doll): void {
  try {
    localStorage.setItem(DOLL_KEY, JSON.stringify(sanitizeDoll(doll)));
  } catch {
    /* quota */
  }
}

export function hotelClientId(): string {
  const key = "blkspace_hotel_client";
  try {
    const existing = sessionStorage.getItem(key);
    if (existing && sanitizeClientId(existing)) return existing;
    const id = `c_${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(key, id);
    return id;
  } catch {
    return "c_local";
  }
}
