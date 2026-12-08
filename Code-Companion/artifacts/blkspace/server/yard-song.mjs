/**
 * Profile song name for the dev server when Turso is not configured.
 * The file stores the track name. The audio file stays in the browser.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "./http.mjs";

const MAX_SONGS = 400;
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

export function defaultYardSongFile() {
  return fileURLToPath(new URL("../tmp/yard-song.json", import.meta.url));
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

function trackName(value) {
  const text = String(value || "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim();
  if (text.length > 80) throw new HttpError(400, "Song name is too long.");
  if (text && looksLikePhi(text)) {
    throw new HttpError(
      400,
      "Message blocked: looks like clinical or patient information. Use the hospital system.",
    );
  }
  return text;
}

function safeName(value) {
  const text = String(value || "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim()
    .slice(0, 80);
  if (text && looksLikePhi(text)) return "";
  return text;
}

function stamp(value) {
  const time = Date.parse(String(value || ""));
  if (Number.isNaN(time)) return "";
  return new Date(time).toISOString();
}

function present(row) {
  return {
    handle: row.handle,
    trackName: row.trackName,
    updatedAt: row.updatedAt,
  };
}

export function createYardSong({ file } = {}) {
  const songs = [];
  const handles = new Map();

  function load() {
    if (!file) return;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      for (const row of (Array.isArray(parsed.songs) ? parsed.songs : []).slice(0, MAX_SONGS)) {
        const handle = handleOfSafe(row?.handle);
        const pubkey = String(row?.pubkey || "").trim().toLowerCase();
        const name = safeName(row?.trackName);
        if (!handle || !KEY_RE.test(pubkey) || !name) continue;
        if (songs.some((item) => item.handle === handle)) continue;
        songs.push({
          handle,
          pubkey,
          trackName: name,
          updatedAt: stamp(row.updatedAt) || new Date().toISOString(),
        });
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
        songs: songs.slice(0, MAX_SONGS),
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
    get(handleRaw) {
      const handle = handleOf(handleRaw);
      const row = songs.find((item) => item.handle === handle);
      return {
        ok: true,
        storage: "yard",
        handle,
        song: row ? present(row) : null,
      };
    },
    save(body, pubkey) {
      const name = trackName(body?.trackName || body?.track_name || body?.title);
      const who = actor(body, pubkey);
      const index = songs.findIndex((item) => item.handle === who.handle);
      if (!name) {
        if (index >= 0) songs.splice(index, 1);
        flush();
        return { ok: true, storage: "yard", song: null };
      }
      const row = {
        handle: who.handle,
        pubkey: who.key,
        trackName: name,
        updatedAt: new Date().toISOString(),
      };
      if (index < 0) {
        if (songs.length >= MAX_SONGS) throw new HttpError(429, "The yard songs are full.");
        songs.push(row);
      } else {
        songs[index] = row;
      }
      flush();
      return { ok: true, storage: "yard", song: present(row) };
    },
  };
}
