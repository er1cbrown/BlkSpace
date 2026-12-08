/**
 * Shared heritage shelf for the dev server when Turso is not configured.
 * The three entries are the shelf. A handle can open it and leave one note.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "./http.mjs";

const MAX_ROWS = 400;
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

const ENTRIES = [
  {
    id: "black",
    title: "B.L.A.C.K.",
    place: "Tennessee State University",
    year: "1999",
    body: "Brothers for Love, Achievement, Culture & Knowledge. Founded in 1999 at Tennessee State University.",
  },
  {
    id: "liberia",
    title: "Liberia",
    place: "Liberia",
    year: "",
    body: "Liberian heritage is named on this shelf beside the campus story.",
  },
  {
    id: "kwanzaa",
    title: "Kwanzaa",
    place: "",
    year: "",
    body: "Kwanzaa is named on this shelf with B.L.A.C.K. and Liberia.",
  },
];

export function defaultYardHeritageFile() {
  return fileURLToPath(new URL("../tmp/yard-heritage.json", import.meta.url));
}

function handleOf(value) {
  const handle = String(value || "").trim().toLowerCase();
  if (!HANDLE_RE.test(handle)) {
    throw new HttpError(400, "Save your handle before using this yard.");
  }
  return handle;
}

function handleOfSafe(value) {
  const handle = String(value || "").trim().toLowerCase();
  return HANDLE_RE.test(handle) ? handle : "";
}

function looksLikePhi(text) {
  const lower = String(text || "").toLowerCase();
  return PHI.some((hit) => lower.includes(hit));
}

function noteOf(value) {
  const text = String(value ?? "").replace(/[\u0000-\u001f]/g, "").trim();
  if (text.length > 280) throw new HttpError(400, "That note is too long.");
  if (text && looksLikePhi(text)) {
    throw new HttpError(
      400,
      "Message blocked: looks like clinical or patient information. Use the hospital system.",
    );
  }
  return text;
}

function stamp(value) {
  const time = Date.parse(String(value || ""));
  if (Number.isNaN(time)) return "";
  return new Date(time).toISOString();
}

export function createYardHeritage({ file } = {}) {
  const opens = [];
  const notes = [];
  const handles = new Map();

  function load() {
    if (!file) return;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      for (const row of (Array.isArray(parsed.opens) ? parsed.opens : []).slice(0, MAX_ROWS)) {
        const handle = handleOfSafe(row?.handle);
        const pubkey = String(row?.pubkey || "").trim().toLowerCase();
        const openedAt = stamp(row?.openedAt);
        if (!handle || !KEY_RE.test(pubkey) || !openedAt) continue;
        if (opens.some((item) => item.handle === handle)) continue;
        opens.push({ handle, pubkey, openedAt });
        if (!handles.has(handle)) handles.set(handle, pubkey);
      }
      for (const row of (Array.isArray(parsed.notes) ? parsed.notes : []).slice(0, MAX_ROWS)) {
        const handle = handleOfSafe(row?.handle);
        const pubkey = String(row?.pubkey || "").trim().toLowerCase();
        const note = String(row?.note || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 280);
        const updatedAt = stamp(row?.updatedAt);
        if (!handle || !KEY_RE.test(pubkey) || !note || looksLikePhi(note) || !updatedAt) continue;
        if (notes.some((item) => item.handle === handle)) continue;
        notes.push({ handle, pubkey, note, updatedAt });
        if (!handles.has(handle)) handles.set(handle, pubkey);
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
        opens: opens.slice(0, MAX_ROWS),
        notes: notes.slice(0, MAX_ROWS),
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

  function presentOpen(row) {
    return { handle: row.handle, openedAt: row.openedAt };
  }

  function presentNote(row) {
    return { handle: row.handle, note: row.note, updatedAt: row.updatedAt };
  }

  function markOpen(who) {
    const index = opens.findIndex((row) => row.handle === who.handle);
    if (index >= 0) return opens[index];
    if (opens.length >= MAX_ROWS) throw new HttpError(429, "The shelf list is full.");
    const row = { handle: who.handle, pubkey: who.key, openedAt: new Date().toISOString() };
    opens.push(row);
    return row;
  }

  load();

  return {
    list() {
      return {
        ok: true,
        storage: "yard",
        entries: ENTRIES,
        opened: opens
          .slice()
          .sort((a, b) => (a.openedAt < b.openedAt ? 1 : -1))
          .map(presentOpen),
        notes: notes
          .slice()
          .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
          .map(presentNote),
      };
    },
    save(body, pubkey) {
      const hasNote = Object.prototype.hasOwnProperty.call(body || {}, "note");
      const note = hasNote ? noteOf(body.note) : null;
      const who = actor(body, pubkey);
      if (body?.opened === true || hasNote) markOpen(who);
      if (hasNote) {
        const index = notes.findIndex((row) => row.handle === who.handle);
        if (!note) {
          if (index >= 0) notes.splice(index, 1);
        } else if (index >= 0) {
          notes[index] = { ...notes[index], note, updatedAt: new Date().toISOString() };
        } else {
          if (notes.length >= MAX_ROWS) throw new HttpError(429, "The shelf notes are full.");
          notes.push({
            handle: who.handle,
            pubkey: who.key,
            note,
            updatedAt: new Date().toISOString(),
          });
        }
      }
      flush();
      const opened = opens.find((row) => row.handle === who.handle);
      const saved = notes.find((row) => row.handle === who.handle);
      return {
        ok: true,
        storage: "yard",
        opened: opened ? presentOpen(opened) : null,
        note: saved ? presentNote(saved) : null,
      };
    },
  };
}
