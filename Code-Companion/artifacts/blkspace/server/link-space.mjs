/**
 * One isometric room per handle on the link desk.
 * The owner furnishes it. Guests walk in through the door.
 * A restart keeps the floor, the furniture, the chat, and the people
 * who were standing there. Rules match src/lib/link-space.ts.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

const HAIR = new Set(["crop", "locs", "puffs", "fade", "braids"]);
const TOPS = new Set(["tee", "hoodie", "letter", "coat"]);
const BOTTOMS = new Set(["jeans", "shorts", "skirt", "kicks"]);
const DIRS = new Set(["n", "e", "s", "w"]);
const HANDLE_RE = /^[a-z0-9_]{3,30}$/;
const KINDS = {
  chair: { w: 1, h: 1, solid: true },
  sofa: { w: 2, h: 1, solid: true },
  table: { w: 1, h: 1, solid: true },
  plant: { w: 1, h: 1, solid: true },
  rug: { w: 2, h: 2, solid: false },
  poster: { w: 1, h: 1, solid: false },
};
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

function empty(owner) {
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

export function defaultLinkSpaceFile() {
  return fileURLToPath(new URL("../tmp/link-space.json", import.meta.url));
}

function ownerOf(value) {
  const handle = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, 30);
  return HANDLE_RE.test(handle) ? handle : null;
}

function clientOf(value) {
  const id = String(value || "").trim().toLowerCase();
  return /^[a-z0-9_-]{4,40}$/.test(id) ? id : null;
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
    .slice(0, SPACE_SAY_MAX);
}

function roomNameOf(value, owner) {
  const name = String(value || "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim()
    .slice(0, SPACE_NAME_MAX);
  return name || `${owner}'s room`;
}

function looksLikePhi(value) {
  const lower = String(value || "").toLowerCase();
  return PHI.some((hit) => lower.includes(hit));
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
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < SPACE_COLS && y < SPACE_ROWS;
}

function isDoor(x, y) {
  return x === SPACE_DOOR.x && y === SPACE_DOOR.y;
}

function cells(piece) {
  const spec = KINDS[piece.kind];
  const out = [];
  for (let dy = 0; dy < spec.h; dy++) {
    for (let dx = 0; dx < spec.w; dx++) out.push({ x: piece.x + dx, y: piece.y + dy });
  }
  return out;
}

function coversDoor(piece) {
  return cells(piece).some((cell) => isDoor(cell.x, cell.y));
}

function solidAt(room, x, y) {
  return room.furniture.some((piece) => KINDS[piece.kind].solid && cells(piece).some((cell) => cell.x === x && cell.y === y));
}

function occupiedAt(room, x, y, ignore) {
  return room.occupants.some((person) => person.clientId !== ignore && person.x === x && person.y === y);
}

function firstFree(room) {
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

function oneStep(from, to) {
  const dx = Math.abs(from.x - to.x);
  const dy = Math.abs(from.y - to.y);
  return (dx === 0 && dy === 0) || dx + dy === 1;
}

function prune(room, now) {
  return {
    ...room,
    occupants: room.occupants.filter((person) => now - person.seenAt <= SPACE_STALE_MS),
  };
}

function overlaps(room, candidate) {
  const next = cells(candidate);
  return room.furniture.some((piece) =>
    cells(piece).some((cell) => next.some((item) => item.x === cell.x && item.y === cell.y)),
  );
}

export function applyLinkStep(room, step, now) {
  const owner = ownerOf(step.owner || room?.owner);
  if (!owner) return { ok: false, room, error: "Name the room's owner." };
  if (looksLikePhi(step.say) || looksLikePhi(step.name)) {
    return { ok: false, room, error: CLINICAL };
  }
  const clientId = clientOf(step.clientId);
  if (!clientId) return { ok: false, room, error: "Missing client id." };

  if (step.leave) {
    if (!room) return { ok: true, room: null };
    return {
      ok: true,
      room: { ...room, occupants: room.occupants.filter((person) => person.clientId !== clientId) },
    };
  }

  if (!room) {
    const opener = ownerOf(step.handle);
    if (opener !== owner) return { ok: false, room: null, error: "That room is not open." };
    room = empty(owner);
  }

  let next = prune(room, now);
  const existing = next.occupants.find((person) => person.clientId === clientId);
  const handle = ownerOf(step.handle) || existing?.handle || null;
  if (!handle) return { ok: false, room: next, error: "Save your handle before walking in." };
  if (!existing && next.door === "locked" && handle !== next.owner) {
    return { ok: false, room: next, error: "The door is locked." };
  }
  if (!existing && next.occupants.length >= SPACE_CAP) {
    return { ok: false, room: next, error: `This room is full (${SPACE_CAP}).` };
  }

  const displayName = nameOf(step.displayName || existing?.displayName, handle);
  const doll = dollOf(step.doll || existing?.doll);
  const dir = step.dir && DIRS.has(step.dir) ? step.dir : existing?.dir || "s";
  let notice;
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

  const person = { clientId, handle, displayName, x, y, dir, doll, seenAt: now };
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
  if (owns && step.name) {
    next = { ...next, name: roomNameOf(step.name, owner) };
  }
  if (owns && (step.door === "open" || step.door === "locked")) {
    next = { ...next, door: step.door };
  }
  if (owns && step.place) {
    const kind = step.place.kind;
    const spec = KINDS[kind];
    const px = Number(step.place.x);
    const py = Number(step.place.y);
    if (!spec || !Number.isInteger(px) || !Number.isInteger(py)) notice = notice || "That piece does not fit.";
    else if (next.furniture.length >= SPACE_FURNITURE_MAX) notice = `The room holds ${SPACE_FURNITURE_MAX} pieces.`;
    else {
      const piece = { id: `f${next.seq + 1}`, kind, x: px, y: py };
      const inside = cells(piece).every((cell) => inGrid(cell.x, cell.y));
      if (!inside || overlaps(next, piece)) notice = "That piece does not fit.";
      else if (coversDoor(piece)) notice = "The door stays clear.";
      else next = { ...next, seq: next.seq + 1, furniture: [...next.furniture, piece] };
    }
  }

  const say = sayOf(step.say);
  if (say) {
    const line = { id: `c${next.seq + 1}`, clientId, handle, text: say, at: now };
    next = { ...next, seq: next.seq + 1, chat: [...next.chat, line].slice(-SPACE_CHAT_MAX) };
  }
  return { ok: true, room: next, notice };
}

function cleanRoom(raw, freshSeen) {
  const owner = ownerOf(raw?.owner);
  if (!owner) return null;
  const seqValue = Number(raw?.seq);
  const seq = Number.isSafeInteger(seqValue) && seqValue >= 0 ? seqValue : 0;
  const furniture = [];
  if (Array.isArray(raw?.furniture)) {
    for (const piece of raw.furniture) {
      if (furniture.length >= SPACE_FURNITURE_MAX) break;
      const spec = KINDS[piece?.kind];
      const x = Number(piece?.x);
      const y = Number(piece?.y);
      if (!spec || !Number.isInteger(x) || !Number.isInteger(y)) continue;
      const candidate = {
        id: String(piece.id || `f${furniture.length + 1}`).slice(0, 16),
        kind: piece.kind,
        x,
        y,
      };
      const inside = cells(candidate).every((cell) => inGrid(cell.x, cell.y));
      if (!inside || overlaps({ furniture }, candidate) || coversDoor(candidate)) continue;
      furniture.push(candidate);
    }
  }
  const occupants = [];
  if (Array.isArray(raw?.occupants)) {
    for (const person of raw.occupants) {
      if (occupants.length >= SPACE_CAP) break;
      const clientId = clientOf(person?.clientId);
      const handle = ownerOf(person?.handle);
      if (!clientId || !handle || occupants.some((row) => row.clientId === clientId)) continue;
      const x = Number(person?.x);
      const y = Number(person?.y);
      if (!inGrid(x, y) || solidAt({ furniture }, x, y)) continue;
      if (occupants.some((row) => row.x === x && row.y === y)) continue;
      occupants.push({
        clientId,
        handle,
        displayName: nameOf(person?.displayName, handle),
        x,
        y,
        dir: DIRS.has(person?.dir) ? person.dir : "s",
        doll: dollOf(person?.doll),
        seenAt: freshSeen,
      });
    }
  }
  const chat = [];
  if (Array.isArray(raw?.chat)) {
    for (const line of raw.chat.slice(-SPACE_CHAT_MAX)) {
      const text = sayOf(line?.text);
      const clientId = clientOf(line?.clientId);
      const handle = ownerOf(line?.handle);
      if (!text || !clientId || !handle || looksLikePhi(text)) continue;
      chat.push({
        id: String(line.id || `c${chat.length + 1}`).slice(0, 16),
        clientId,
        handle,
        text,
        at: Number.isFinite(Number(line?.at)) ? Number(line.at) : freshSeen,
      });
    }
  }
  return {
    owner,
    name: roomNameOf(raw?.name, owner),
    door: raw?.door === "locked" ? "locked" : "open",
    seq,
    occupants,
    furniture,
    chat,
  };
}

function publicRoom(room) {
  return {
    owner: room.owner,
    name: room.name,
    door: room.door,
    people: room.occupants.length,
    handles: room.occupants.map((person) => person.handle),
  };
}

export function createLinkSpace({ file } = {}) {
  const rooms = new Map();

  function flush() {
    if (!file) return;
    mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ rooms: [...rooms.values()] }));
    renameSync(tmp, file);
  }

  function load() {
    if (!file) return;
    const freshSeen = Date.now();
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      const list = Array.isArray(parsed?.rooms) ? parsed.rooms : [];
      for (const raw of list) {
        if (rooms.size >= SPACE_ROOM_MAX) break;
        const room = cleanRoom(raw, freshSeen);
        if (room && !rooms.has(room.owner)) rooms.set(room.owner, room);
      }
    } catch {
      /* first run, or a torn file */
    }
    if ([...rooms.values()].some((room) => room.occupants.length > 0)) flush();
  }

  function commit(room) {
    if (!room) return;
    rooms.set(room.owner, room);
    flush();
  }

  load();

  return {
    list(now = Date.now()) {
      for (const [owner, room] of rooms) {
        const current = prune(room, now);
        if (current.occupants.length !== room.occupants.length) commit(current);
        else rooms.set(owner, current);
      }
      return {
        ok: true,
        shared: true,
        cap: SPACE_CAP,
        rooms: [...rooms.values()].map(publicRoom),
      };
    },
    snapshot(ownerId, now = Date.now()) {
      const owner = ownerOf(ownerId);
      if (!owner) return { ok: false, room: null, error: "Name the room's owner.", shared: true, cap: SPACE_CAP };
      const before = rooms.get(owner) || null;
      if (!before) return { ok: true, shared: true, cap: SPACE_CAP, room: null };
      const current = prune(before, now);
      if (current.occupants.length !== before.occupants.length) commit(current);
      else rooms.set(owner, current);
      return { ok: true, shared: true, cap: SPACE_CAP, room: current };
    },
    step(input, now = Date.now()) {
      const owner = ownerOf(input?.owner);
      if (!owner) {
        return { ok: false, room: null, error: "Name the room's owner.", shared: true, cap: SPACE_CAP };
      }
      if (!rooms.has(owner) && rooms.size >= SPACE_ROOM_MAX && ownerOf(input?.handle) === owner) {
        return { ok: false, room: null, error: `The link is holding ${SPACE_ROOM_MAX} rooms.`, shared: true, cap: SPACE_CAP };
      }
      const result = applyLinkStep(rooms.get(owner) || null, input || {}, now);
      if (result.ok && result.room) commit(result.room);
      return { ...result, shared: true, cap: SPACE_CAP };
    },
  };
}
