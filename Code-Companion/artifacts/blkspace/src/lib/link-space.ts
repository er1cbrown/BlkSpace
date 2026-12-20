/**
 * One isometric room per handle on the link desk.
 * The owner furnishes it. Guests walk in through the door.
 * The dev server is the shared copy. This module is the offline copy.
 * Rules match server/link-space.mjs.
 */

export const SPACE_COLS = 8;
export const SPACE_ROWS = 8;
export const SPACE_DOOR = { x: 3, y: 7 };
export const SPACE_CAP = 8;
export const SPACE_STALE_MS = 12_000;
export const SPACE_CHAT_MAX = 30;
export const SPACE_FURNITURE_MAX = 8;
export const SPACE_SAY_MAX = 80;
export const SPACE_NAME_MAX = 32;
export const SPACE_ROOM_MAX = 80;

export const SPACE_FURNITURE = {
  chair: { label: "Chair", w: 1, h: 1, solid: true },
  sofa: { label: "Sofa", w: 2, h: 1, solid: true },
  table: { label: "Table", w: 1, h: 1, solid: true },
  plant: { label: "Plant", w: 1, h: 1, solid: true },
  rug: { label: "Rug", w: 2, h: 2, solid: false },
  poster: { label: "Poster", w: 1, h: 1, solid: false },
} as const;

export type SpaceKind = keyof typeof SPACE_FURNITURE;
export type SpaceDir = "n" | "e" | "s" | "w";
export type SpaceDoor = "open" | "locked";

export interface SpaceDoll {
  hair: "crop" | "locs" | "puffs" | "fade" | "braids";
  top: "tee" | "hoodie" | "letter" | "coat";
  bottom: "jeans" | "shorts" | "skirt" | "kicks";
}

export interface SpacePerson {
  clientId: string;
  handle: string;
  displayName: string;
  x: number;
  y: number;
  dir: SpaceDir;
  doll: SpaceDoll;
  seenAt: number;
}

export interface SpacePiece {
  id: string;
  kind: SpaceKind;
  x: number;
  y: number;
}

export interface SpaceLine {
  id: string;
  clientId: string;
  handle: string;
  text: string;
  at: number;
}

export interface UserSpace {
  owner: string;
  name: string;
  door: SpaceDoor;
  seq: number;
  occupants: SpacePerson[];
  furniture: SpacePiece[];
  chat: SpaceLine[];
}

export interface SpaceStep {
  owner: string;
  clientId: string;
  handle?: string;
  displayName?: string;
  x?: number;
  y?: number;
  dir?: SpaceDir;
  doll?: Partial<SpaceDoll>;
  say?: string;
  name?: string;
  door?: SpaceDoor;
  leave?: boolean;
  place?: { kind?: string; x?: number; y?: number };
  removeFurnitureId?: string;
}

export interface SpaceResult {
  ok: boolean;
  room: UserSpace | null;
  error?: string;
  notice?: string;
}

export interface SpaceListing {
  owner: string;
  name: string;
  door: SpaceDoor;
  people: number;
  handles: string[];
}

const HAIR = ["crop", "locs", "puffs", "fade", "braids"] as const;
const TOPS = ["tee", "hoodie", "letter", "coat"] as const;
const BOTTOMS = ["jeans", "shorts", "skirt", "kicks"] as const;
const DIRS = new Set<SpaceDir>(["n", "e", "s", "w"]);
const HANDLE_RE = /^[a-z0-9_]{3,30}$/;
const PHI = [
  "mrn",
  "patient name",
  "date of birth",
  "dob:",
  "ssn",
  "social security",
  "diagnosed with",
  "prescription",
  "hipaa",
  "medical record",
  "room number",
];
const CLINICAL =
  "Message blocked: looks like clinical or patient information. Use the hospital system.";
const STORE = "blkspace_link_space_v1_";

export function emptySpace(owner: string): UserSpace {
  return {
    owner,
    name: `${owner}'s room`,
    door: "open",
    seq: 0,
    occupants: [],
    furniture: [],
    chat: [],
  };
}

export function sanitizeOwner(value: string | undefined): string | null {
  const handle = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, 30);
  return HANDLE_RE.test(handle) ? handle : null;
}

function sanitizeClientId(value: string | undefined): string | null {
  const id = String(value || "").trim().toLowerCase();
  return /^[a-z0-9_-]{4,40}$/.test(id) ? id : null;
}

function sanitizeName(value: string | undefined, handle: string): string {
  const name = (value || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 24);
  return name || handle;
}

function sanitizeSay(value: string | undefined): string {
  return (value || "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, SPACE_SAY_MAX);
}

function sanitizeRoomName(value: string | undefined, owner: string): string {
  const name = (value || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, SPACE_NAME_MAX);
  return name || `${owner}'s room`;
}

function looksLikePhi(value: string | undefined): boolean {
  const lower = String(value || "").toLowerCase();
  return PHI.some((hit) => lower.includes(hit));
}

function sanitizeDoll(value: Partial<SpaceDoll> | undefined): SpaceDoll {
  const hair = HAIR.find((id) => id === value?.hair) || "crop";
  const top = TOPS.find((id) => id === value?.top) || "tee";
  const bottom = BOTTOMS.find((id) => id === value?.bottom) || "jeans";
  return { hair, top, bottom };
}

function inGrid(x: number, y: number): boolean {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < SPACE_COLS && y < SPACE_ROWS;
}

function isDoor(x: number, y: number): boolean {
  return x === SPACE_DOOR.x && y === SPACE_DOOR.y;
}

export function spaceCells(piece: SpacePiece): { x: number; y: number }[] {
  const spec = SPACE_FURNITURE[piece.kind];
  const cells: { x: number; y: number }[] = [];
  for (let dy = 0; dy < spec.h; dy++) {
    for (let dx = 0; dx < spec.w; dx++) cells.push({ x: piece.x + dx, y: piece.y + dy });
  }
  return cells;
}

function coversDoor(piece: SpacePiece): boolean {
  return spaceCells(piece).some((cell) => isDoor(cell.x, cell.y));
}

function solidAt(room: UserSpace, x: number, y: number): boolean {
  return room.furniture.some(
    (piece) => SPACE_FURNITURE[piece.kind].solid && spaceCells(piece).some((cell) => cell.x === x && cell.y === y),
  );
}

function occupiedAt(room: UserSpace, x: number, y: number, ignore?: string): boolean {
  return room.occupants.some((person) => person.clientId !== ignore && person.x === x && person.y === y);
}

function firstFree(room: UserSpace): { x: number; y: number } | null {
  if (!solidAt(room, SPACE_DOOR.x, SPACE_DOOR.y) && !occupiedAt(room, SPACE_DOOR.x, SPACE_DOOR.y)) {
    return { ...SPACE_DOOR };
  }
  for (let y = 0; y < SPACE_ROWS; y++) {
    for (let x = 0; x < SPACE_COLS; x++) {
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

function prune(room: UserSpace, now: number): UserSpace {
  return {
    ...room,
    occupants: room.occupants.filter((person) => now - person.seenAt <= SPACE_STALE_MS),
  };
}

function overlaps(room: UserSpace, candidate: SpacePiece): boolean {
  const cells = spaceCells(candidate);
  return room.furniture.some((piece) =>
    spaceCells(piece).some((cell) => cells.some((next) => next.x === cell.x && next.y === cell.y)),
  );
}

export function applyLinkStep(room: UserSpace | null, step: SpaceStep, now: number): SpaceResult {
  const owner = sanitizeOwner(step.owner || room?.owner);
  if (!owner) return { ok: false, room, error: "Name the room's owner." };
  if (looksLikePhi(step.say) || looksLikePhi(step.name)) {
    return { ok: false, room, error: CLINICAL };
  }
  const clientId = sanitizeClientId(step.clientId);
  if (!clientId) return { ok: false, room, error: "Missing client id." };

  if (step.leave) {
    if (!room) return { ok: true, room: null };
    return {
      ok: true,
      room: { ...room, occupants: room.occupants.filter((person) => person.clientId !== clientId) },
    };
  }

  let current = room;
  if (!current) {
    const opener = sanitizeOwner(step.handle);
    if (opener !== owner) return { ok: false, room: null, error: "That room is not open." };
    current = emptySpace(owner);
  }

  let next = prune(current, now);
  const existing = next.occupants.find((person) => person.clientId === clientId);
  const handle = sanitizeOwner(step.handle) || existing?.handle || null;
  if (!handle) return { ok: false, room: next, error: "Save your handle before walking in." };
  if (!existing && next.door === "locked" && handle !== next.owner) {
    return { ok: false, room: next, error: "The door is locked." };
  }
  if (!existing && next.occupants.length >= SPACE_CAP) {
    return { ok: false, room: next, error: `This room is full (${SPACE_CAP}).` };
  }

  const displayName = sanitizeName(step.displayName || existing?.displayName, handle);
  const doll = sanitizeDoll(step.doll || existing?.doll);
  const dir: SpaceDir = step.dir && DIRS.has(step.dir) ? step.dir : existing?.dir || "s";
  let notice: string | undefined;
  let x = existing?.x ?? SPACE_DOOR.x;
  let y = existing?.y ?? SPACE_DOOR.y;
  if (!existing) {
    const free = firstFree(next);
    if (!free) return { ok: false, room: next, error: "No open tile." };
    x = free.x;
    y = free.y;
  } else if (inGrid(Number(step.x), Number(step.y))) {
    const target = { x: Number(step.x), y: Number(step.y) };
    if (!oneStep(existing, target)) notice = "One tile at a time.";
    else if (solidAt(next, target.x, target.y)) notice = "That tile is furniture.";
    else if (occupiedAt(next, target.x, target.y, clientId)) notice = "Someone is standing there.";
    else {
      x = target.x;
      y = target.y;
    }
  }

  const person: SpacePerson = { clientId, handle, displayName, x, y, dir, doll, seenAt: now };
  next = {
    ...next,
    occupants: existing
      ? next.occupants.map((row) => (row.clientId === clientId ? person : row))
      : [...next.occupants, person],
  };

  const owns = handle === next.owner;
  if (!owns && (step.place || step.removeFurnitureId || step.name || step.door)) {
    notice = notice || "Only the owner furnishes this room.";
  }
  if (owns && step.removeFurnitureId) {
    next = { ...next, furniture: next.furniture.filter((piece) => piece.id !== step.removeFurnitureId) };
  }
  if (owns && step.name) next = { ...next, name: sanitizeRoomName(step.name, owner) };
  if (owns && (step.door === "open" || step.door === "locked")) next = { ...next, door: step.door };
  if (owns && step.place) {
    const kind = step.place.kind as SpaceKind;
    const spec = SPACE_FURNITURE[kind];
    const px = Number(step.place.x);
    const py = Number(step.place.y);
    if (!spec || !Number.isInteger(px) || !Number.isInteger(py)) notice = notice || "That piece does not fit.";
    else if (next.furniture.length >= SPACE_FURNITURE_MAX) notice = `The room holds ${SPACE_FURNITURE_MAX} pieces.`;
    else {
      const piece: SpacePiece = { id: `f${next.seq + 1}`, kind, x: px, y: py };
      const inside = spaceCells(piece).every((cell) => inGrid(cell.x, cell.y));
      if (!inside || overlaps(next, piece)) notice = "That piece does not fit.";
      else if (coversDoor(piece)) notice = "The door stays clear.";
      else next = { ...next, seq: next.seq + 1, furniture: [...next.furniture, piece] };
    }
  }

  const say = sanitizeSay(step.say);
  if (say) {
    const line: SpaceLine = { id: `c${next.seq + 1}`, clientId, handle, text: say, at: now };
    next = { ...next, seq: next.seq + 1, chat: [...next.chat, line].slice(-SPACE_CHAT_MAX) };
  }
  return { ok: true, room: next, notice };
}

export function loadLinkSpace(owner: string): UserSpace | null {
  const id = sanitizeOwner(owner);
  if (!id) return null;
  try {
    const raw = localStorage.getItem(STORE + id);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserSpace;
    if (!parsed || parsed.owner !== id || !Array.isArray(parsed.occupants)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveLinkSpace(room: UserSpace | null): void {
  if (!room) return;
  try {
    localStorage.setItem(STORE + room.owner, JSON.stringify(room));
    window.dispatchEvent(new CustomEvent("blkspace-link-space", { detail: room.owner }));
  } catch {
    /* quota or non-browser */
  }
}

export function linkSpaceClientId(): string {
  const key = "blkspace_link_space_client";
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
