/**
 * Yard board for the dev server when Turso is not configured.
 * One file holds the boards and the pins whose images are links.
 * Uploaded photo bytes stay in the browser.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "./http.mjs";

const MAX_BOARDS = 24;
const MAX_PINS = 200;
const YARD_RE = /^[a-z0-9-]{2,40}$/;
const HANDLE_RE = /^[a-z0-9_-]{3,30}$/;
const KEY_RE = /^[0-9a-f]{64}$/;
const ID_RE = /^[a-z][a-z0-9_]{3,64}$/i;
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

export function defaultYardBoardFile() {
  return fileURLToPath(new URL("../tmp/yard-board.json", import.meta.url));
}

function yardOf(value) {
  const id = String(value || "")
    .trim()
    .toLowerCase();
  if (!YARD_RE.test(id)) throw new HttpError(400, "Yard id is not recognized.");
  return id;
}

function handleOf(value) {
  const handle = String(value || "")
    .trim()
    .toLowerCase();
  if (!HANDLE_RE.test(handle)) {
    throw new HttpError(400, "Save your handle before using this yard.");
  }
  return handle;
}

function handleOfSafe(value) {
  const handle = String(value || "")
    .trim()
    .toLowerCase();
  return HANDLE_RE.test(handle) ? handle : "";
}

function rowId(value, label) {
  const id = String(value || "").trim();
  if (!ID_RE.test(id)) throw new HttpError(400, `${label} id is not valid.`);
  return id;
}

function looksLikePhi(text) {
  const lower = text.toLowerCase();
  return PHI.some((hit) => lower.includes(hit));
}

function plain(value, label, max, required) {
  const text = String(value || "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim();
  if (!text && required) throw new HttpError(400, `${label} is required.`);
  if (text.length > max) throw new HttpError(400, `${label} is too long.`);
  if (text && looksLikePhi(text)) {
    throw new HttpError(
      400,
      "Message blocked: looks like clinical or patient information. Use the hospital system.",
    );
  }
  return text;
}

function safePlain(value, max) {
  const text = String(value || "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim()
    .slice(0, max);
  if (text && looksLikePhi(text)) return "";
  return text;
}

function imageRef(value) {
  const out = String(value || "").trim();
  if (!out) throw new HttpError(400, "Add a photo or an https image link.");
  if (out.startsWith("data:") || /^web_[a-z0-9]+$/i.test(out)) {
    throw new HttpError(
      400,
      "That photo stays in this browser. Use an https image link.",
    );
  }
  if (out.length > 500) throw new HttpError(400, "That media link is too long.");
  let url;
  try {
    url = new URL(out);
  } catch {
    throw new HttpError(400, "Add a photo or an https image link.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new HttpError(400, "Add a photo or an https image link.");
  }
  return out;
}

function stamp(value) {
  const time = Date.parse(String(value || ""));
  if (Number.isNaN(time)) return "";
  return new Date(time).toISOString();
}

function presentBoard(row) {
  return {
    id: row.id,
    yardId: row.yardId,
    title: row.title,
    authorHandle: row.authorHandle,
    createdAt: row.createdAt,
  };
}

function presentPin(row) {
  return {
    id: row.id,
    yardId: row.yardId,
    boardId: row.boardId,
    title: row.title,
    note: row.note,
    image: row.image,
    authorHandle: row.authorHandle,
    createdAt: row.createdAt,
    hubItemId: null,
  };
}

export function createYardBoard({ file } = {}) {
  const boards = [];
  const pins = [];
  const handles = new Map();

  function load() {
    if (!file) return;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      for (const row of Array.isArray(parsed.boards) ? parsed.boards : []) {
        const id = String(row?.id || "").trim();
        const yardId = String(row?.yardId || "").trim().toLowerCase();
        const title = safePlain(row?.title, 40);
        const authorHandle = handleOfSafe(row?.authorHandle);
        const pubkey = String(row?.pubkey || "").trim().toLowerCase();
        if (!ID_RE.test(id) || !YARD_RE.test(yardId) || !title || !authorHandle || !KEY_RE.test(pubkey)) {
          continue;
        }
        if (boards.some((item) => item.id === id)) continue;
        boards.push({
          id,
          yardId,
          title,
          authorHandle,
          pubkey,
          createdAt: stamp(row.createdAt) || new Date().toISOString(),
        });
        if (!handles.has(authorHandle)) handles.set(authorHandle, pubkey);
      }
      for (const row of Array.isArray(parsed.pins) ? parsed.pins : []) {
        const id = String(row?.id || "").trim();
        const yardId = String(row?.yardId || "").trim().toLowerCase();
        const boardId = String(row?.boardId || "").trim();
        const title = safePlain(row?.title, 80);
        const authorHandle = handleOfSafe(row?.authorHandle);
        const pubkey = String(row?.pubkey || "").trim().toLowerCase();
        const image = String(row?.image || "").trim();
        let link = "";
        try {
          link = imageRef(image);
        } catch {
          link = "";
        }
        if (
          !ID_RE.test(id) ||
          !YARD_RE.test(yardId) ||
          !ID_RE.test(boardId) ||
          !title ||
          !authorHandle ||
          !KEY_RE.test(pubkey) ||
          !link
        ) {
          continue;
        }
        if (pins.some((item) => item.id === id)) continue;
        pins.push({
          id,
          yardId,
          boardId,
          title,
          note: safePlain(row?.note, 280),
          image: link,
          authorHandle,
          pubkey,
          createdAt: stamp(row.createdAt) || new Date().toISOString(),
        });
        if (!handles.has(authorHandle)) handles.set(authorHandle, pubkey);
      }
      for (const [handle, pubkey] of Object.entries(parsed.handles || {})) {
        const name = handleOfSafe(handle);
        const key = String(pubkey || "").trim().toLowerCase();
        if (name && KEY_RE.test(key)) handles.set(name, key);
      }
    } catch {
      /* first run, or a torn file */
    }
  }

  function flush() {
    if (!file) return;
    mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(
      tmp,
      JSON.stringify({
        boards,
        pins,
        handles: Object.fromEntries(handles),
      }),
    );
    renameSync(tmp, file);
  }

  function actor(body, pubkey) {
    const key = String(pubkey || "").trim().toLowerCase();
    if (!KEY_RE.test(key)) {
      throw new HttpError(401, "Sign in again to save posts or upload media.");
    }
    const handle = handleOf(body?.handle || body?.authorHandle || body?.author_handle);
    const owner = handles.get(handle);
    if (owner && owner !== key) {
      throw new HttpError(
        409,
        "This handle belongs to another account. Restore its backup or choose another handle.",
      );
    }
    handles.set(handle, key);
    return { key, handle };
  }

  load();

  return {
    boards(yardRaw) {
      const yardId = yardOf(yardRaw);
      const rows = boards
        .filter((row) => row.yardId === yardId)
        .slice()
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
      return { ok: true, storage: "yard", boards: rows.map(presentBoard) };
    },
    pins(yardRaw) {
      const yardId = yardOf(yardRaw);
      const rows = pins
        .filter((row) => row.yardId === yardId)
        .slice()
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
      return { ok: true, storage: "yard", pins: rows.map(presentPin) };
    },
    saveBoard(body, pubkey) {
      const yardId = yardOf(body?.yardId || body?.yard_id);
      const id = rowId(body?.id, "Board");
      const existing = boards.find((row) => row.id === id);
      if (existing) return { ok: true, storage: "yard", board: presentBoard(existing) };
      const title = plain(body?.title, "Board name", 40, true);
      const onYard = boards.filter((row) => row.yardId === yardId);
      if (onYard.length >= MAX_BOARDS) throw new HttpError(400, "This yard already has 24 boards");
      if (onYard.some((row) => row.title.toLowerCase() === title.toLowerCase())) {
        throw new HttpError(400, "That board already exists");
      }
      const who = actor(body, pubkey);
      const row = {
        id,
        yardId,
        title,
        authorHandle: who.handle,
        pubkey: who.key,
        createdAt: stamp(body?.createdAt) || new Date().toISOString(),
      };
      boards.push(row);
      flush();
      return { ok: true, storage: "yard", board: presentBoard(row) };
    },
    savePin(body, pubkey) {
      const yardId = yardOf(body?.yardId || body?.yard_id);
      const id = rowId(body?.id, "Pin");
      const existing = pins.find((row) => row.id === id);
      if (existing) return { ok: true, storage: "yard", pin: presentPin(existing) };
      const boardId = rowId(body?.boardId, "Board");
      const title = plain(body?.title, "Title", 80, true);
      const note = plain(body?.note, "Note", 280, false);
      const image = imageRef(body?.image);
      if (!boards.some((row) => row.id === boardId && row.yardId === yardId)) {
        throw new HttpError(400, "Pick a board on this yard");
      }
      if (pins.filter((row) => row.yardId === yardId).length >= MAX_PINS) {
        throw new HttpError(400, "This yard board is full");
      }
      const who = actor(body, pubkey);
      const row = {
        id,
        yardId,
        boardId,
        title,
        note,
        image,
        authorHandle: who.handle,
        pubkey: who.key,
        createdAt: stamp(body?.createdAt) || new Date().toISOString(),
      };
      pins.push(row);
      flush();
      return { ok: true, storage: "yard", pin: presentPin(row) };
    },
  };
}
