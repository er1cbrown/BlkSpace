/**
 * Profile wall for the dev server when Turso is not configured.
 * Notes on a page live in one JSON file.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "./http.mjs";

const MAX_NOTES = 400;
const MAX_PER_WALL = 80;
const HANDLE_RE = /^[a-z0-9_-]{3,30}$/;
const KEY_RE = /^[0-9a-f]{64}$/;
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

export function defaultYardWallFile() {
  return fileURLToPath(new URL("../tmp/yard-wall.json", import.meta.url));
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

function looksLikePhi(text) {
  const lower = text.toLowerCase();
  return PHI.some((hit) => lower.includes(hit));
}

function noteText(value) {
  const text = String(value || "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim();
  if (!text) throw new HttpError(400, "A note is required.");
  if (text.length > 2000) throw new HttpError(400, "Note is too long.");
  if (looksLikePhi(text)) {
    throw new HttpError(
      400,
      "Message blocked: looks like clinical or patient information. Use the hospital system.",
    );
  }
  return text;
}

function safeNote(value) {
  const text = String(value || "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim()
    .slice(0, 2000);
  if (!text || looksLikePhi(text)) return "";
  return text;
}

function stamp(value) {
  const time = Date.parse(String(value || ""));
  if (Number.isNaN(time)) return "";
  return new Date(time).toISOString();
}

function present(row) {
  return {
    id: row.id,
    wallHandle: row.wallHandle,
    authorHandle: row.authorHandle,
    authorDisplayName: row.authorHandle,
    content: row.content,
    createdAt: row.createdAt,
    approved: true,
  };
}

export function createYardWall({ file } = {}) {
  const notes = [];
  const handles = new Map();
  let nextId = 1;

  function load() {
    if (!file) return;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      for (const row of (Array.isArray(parsed.notes) ? parsed.notes : []).slice(0, MAX_NOTES)) {
        const wallHandle = handleOfSafe(row?.wallHandle);
        const authorHandle = handleOfSafe(row?.authorHandle);
        const pubkey = String(row?.pubkey || "").trim().toLowerCase();
        const content = safeNote(row?.content);
        const id = Number(row?.id);
        if (!wallHandle || !authorHandle || !KEY_RE.test(pubkey) || !content || !Number.isInteger(id)) {
          continue;
        }
        if (notes.some((item) => item.id === id)) continue;
        notes.push({
          id,
          wallHandle,
          authorHandle,
          pubkey,
          content,
          createdAt: stamp(row.createdAt) || new Date().toISOString(),
        });
        if (!handles.has(authorHandle)) handles.set(authorHandle, pubkey);
        if (id >= nextId) nextId = id + 1;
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
        notes: notes.slice(0, MAX_NOTES),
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

  function onWall(wallHandle) {
    return notes
      .filter((row) => row.wallHandle === wallHandle)
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
  }

  load();

  return {
    list(handleRaw) {
      const wallHandle = handleOf(handleRaw);
      const rows = onWall(wallHandle);
      return {
        ok: true,
        storage: "yard",
        handle: wallHandle,
        notes: rows.map(present),
      };
    },
    write(body, pubkey) {
      const wallHandle = handleOf(body?.wallHandle || body?.wall_handle || body?.owner);
      const content = noteText(body?.content || body?.body);
      if (onWall(wallHandle).length >= MAX_PER_WALL || notes.length >= MAX_NOTES) {
        throw new HttpError(429, "This wall is full.");
      }
      const who = actor(body, pubkey);
      const row = {
        id: nextId++,
        wallHandle,
        authorHandle: who.handle,
        pubkey: who.key,
        content,
        createdAt: new Date().toISOString(),
      };
      notes.push(row);
      flush();
      return { ok: true, storage: "yard", note: present(row) };
    },
  };
}
