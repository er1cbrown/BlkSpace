/**
 * In-memory yard hotel. One process, one room per yard, forgotten on restart.
 * Rules match src/lib/yard-hotel.ts. Fan-out is capped at HOTEL_CAP.
 */

export const HOTEL_COLS = 12;
export const HOTEL_ROWS = 8;
export const HOTEL_CAP = 25;
export const HOTEL_STALE_MS = 12_000;
export const HOTEL_CHAT_MAX = 40;
export const HOTEL_FURNITURE_MAX = 12;
export const HOTEL_SAY_MAX = 80;

const HAIR = new Set(["crop", "locs", "puffs", "fade", "braids"]);
const TOPS = new Set(["tee", "hoodie", "letter", "coat"]);
const BOTTOMS = new Set(["jeans", "shorts", "skirt", "kicks"]);
const DIRS = new Set(["n", "e", "s", "w"]);
const KINDS = {
  sofa: { w: 2, h: 1, solid: true },
  desk: { w: 2, h: 1, solid: true },
  plant: { w: 1, h: 1, solid: true },
  booth: { w: 2, h: 1, solid: true },
  rug: { w: 2, h: 2, solid: false },
};

function empty(yardId) {
  return { yardId, seq: 0, occupants: [], furniture: [], chat: [] };
}

function yardOf(value) {
  const yard = String(value || "").trim().toLowerCase();
  return /^[a-z0-9_-]{1,32}$/.test(yard) ? yard : "tsu";
}

function clientOf(value) {
  const id = String(value || "").trim().toLowerCase();
  return /^[a-z0-9_-]{4,40}$/.test(id) ? id : null;
}

function handleOf(value) {
  const handle = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, 30);
  return handle || "guest";
}

function nameOf(value, handle) {
  const name = String(value || "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim()
    .slice(0, 24);
  return name || handle;
}

function sayOf(value) {
  return String(value || "")
    .replace(/[\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, HOTEL_SAY_MAX);
}

function dollOf(value) {
  const doll = value || {};
  return {
    hair: HAIR.has(doll.hair) ? doll.hair : "crop",
    top: TOPS.has(doll.top) ? doll.top : "tee",
    bottom: BOTTOMS.has(doll.bottom) ? doll.bottom : "jeans",
  };
}

function inGrid(x, y) {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < HOTEL_COLS && y < HOTEL_ROWS;
}

function cells(piece) {
  const spec = KINDS[piece.kind];
  const out = [];
  for (let dy = 0; dy < spec.h; dy++) {
    for (let dx = 0; dx < spec.w; dx++) out.push({ x: piece.x + dx, y: piece.y + dy });
  }
  return out;
}

function solidAt(room, x, y) {
  return room.furniture.some((piece) => KINDS[piece.kind].solid && cells(piece).some((cell) => cell.x === x && cell.y === y));
}

function occupiedAt(room, x, y, ignore) {
  return room.occupants.some((person) => person.clientId !== ignore && person.x === x && person.y === y);
}

function firstFree(room) {
  for (let y = 0; y < HOTEL_ROWS; y++) {
    for (let x = 0; x < HOTEL_COLS; x++) {
      if (!solidAt(room, x, y) && !occupiedAt(room, x, y)) return { x, y };
    }
  }
  return null;
}

function oneStep(from, to) {
  const dx = Math.abs(from.x - to.x);
  const dy = Math.abs(from.y - to.y);
  return (dx === 0 && dy === 0) || dx + dy === 1;
}

function prune(room, now) {
  return {
    ...room,
    occupants: room.occupants.filter((person) => now - person.seenAt <= HOTEL_STALE_MS),
  };
}

function overlaps(room, candidate) {
  const next = cells(candidate);
  return room.furniture.some((piece) =>
    cells(piece).some((cell) => next.some((item) => item.x === cell.x && item.y === cell.y)),
  );
}

export function applyHotelStep(room, step, now) {
  const yardId = yardOf(step.yardId || room.yardId);
  const clientId = clientOf(step.clientId);
  if (!clientId) return { ok: false, room, error: "Missing client id." };
  let next = prune({ ...room, yardId }, now);
  if (step.leave) {
    next = { ...next, occupants: next.occupants.filter((person) => person.clientId !== clientId) };
    return { ok: true, room: next };
  }
  const existing = next.occupants.find((person) => person.clientId === clientId);
  if (!existing && next.occupants.length >= HOTEL_CAP) {
    return { ok: false, room: next, error: `This yard room is full (${HOTEL_CAP}).` };
  }
  const handle = handleOf(step.handle || existing?.handle);
  const displayName = nameOf(step.displayName || existing?.displayName, handle);
  const doll = dollOf(step.doll || existing?.doll);
  const dir = step.dir && DIRS.has(step.dir) ? step.dir : existing?.dir || "s";
  let notice;
  let x = existing?.x ?? 1;
  let y = existing?.y ?? 1;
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
  const person = { clientId, handle, displayName, x, y, dir, doll, seenAt: now };
  next = {
    ...next,
    occupants: existing
      ? next.occupants.map((row) => (row.clientId === clientId ? person : row))
      : [...next.occupants, person],
  };
  if (step.removeFurnitureId) {
    next = { ...next, furniture: next.furniture.filter((piece) => piece.id !== step.removeFurnitureId) };
  }
  if (step.place) {
    const kind = step.place.kind;
    const spec = KINDS[kind];
    const px = Number(step.place.x);
    const py = Number(step.place.y);
    if (!spec || !Number.isInteger(px) || !Number.isInteger(py)) notice = notice || "That piece does not fit.";
    else if (next.furniture.length >= HOTEL_FURNITURE_MAX) notice = `The room holds ${HOTEL_FURNITURE_MAX} pieces.`;
    else {
      const piece = { id: `f${next.seq + 1}`, kind, x: px, y: py };
      const inside = cells(piece).every((cell) => inGrid(cell.x, cell.y));
      if (!inside || overlaps(next, piece)) notice = "That piece does not fit.";
      else next = { ...next, seq: next.seq + 1, furniture: [...next.furniture, piece] };
    }
  }
  const say = sayOf(step.say);
  if (say) {
    const line = { id: `c${next.seq + 1}`, clientId, handle, text: say, at: now };
    next = { ...next, seq: next.seq + 1, chat: [...next.chat, line].slice(-HOTEL_CHAT_MAX) };
  }
  return { ok: true, room: next, notice };
}

export function createYardHotel() {
  const rooms = new Map();
  function roomFor(yardId) {
    const yard = yardOf(yardId);
    if (!rooms.has(yard)) rooms.set(yard, empty(yard));
    return rooms.get(yard);
  }
  return {
    snapshot(yardId, now = Date.now()) {
      const current = prune(roomFor(yardId), now);
      rooms.set(current.yardId, current);
      return { ok: true, shared: true, cap: HOTEL_CAP, room: current };
    },
    step(input, now = Date.now()) {
      const yard = yardOf(input?.yardId);
      const result = applyHotelStep(roomFor(yard), input || {}, now);
      rooms.set(result.room.yardId, result.room);
      return { ...result, shared: true, cap: HOTEL_CAP };
    },
  };
}
