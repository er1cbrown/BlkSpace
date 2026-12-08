/**
 * Top friends for the dev server when Turso is not configured.
 * The names on a page live in one JSON file.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "./http.mjs";

const MAX_PAGES = 400;
const MAX_FRIENDS = 8;
const HANDLE_RE = /^[a-z0-9_-]{3,30}$/;
const KEY_RE = /^[0-9a-f]{64}$/;

export function defaultYardFriendsFile() {
  return fileURLToPath(new URL("../tmp/yard-friends.json", import.meta.url));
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

function labelOf(handle) {
  return handle.split("_")[0] || handle;
}

function friendList(value) {
  const raw = Array.isArray(value)
    ? value
    : String(value || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
  const friends = [];
  for (const item of raw) {
    const handle = handleOfSafe(
      typeof item === "string" ? item : item?.handle,
    );
    if (!handle) {
      throw new HttpError(400, "Save a handle for each friend.");
    }
    if (!friends.includes(handle)) friends.push(handle);
  }
  if (friends.length > MAX_FRIENDS) {
    throw new HttpError(400, "Top friends hold 8 names.");
  }
  return friends;
}

function safeFriends(value) {
  const friends = [];
  for (const item of Array.isArray(value) ? value : []) {
    const handle = handleOfSafe(typeof item === "string" ? item : item?.handle);
    if (!handle || friends.includes(handle)) continue;
    friends.push(handle);
    if (friends.length >= MAX_FRIENDS) break;
  }
  return friends;
}

function stamp(value) {
  const time = Date.parse(String(value || ""));
  if (Number.isNaN(time)) return "";
  return new Date(time).toISOString();
}

function present(row) {
  return {
    handle: row.handle,
    friends: row.friends.map((handle) => ({ handle, label: labelOf(handle) })),
    updatedAt: row.updatedAt,
  };
}

export function createYardFriends({ file } = {}) {
  const pages = [];
  const handles = new Map();

  function load() {
    if (!file) return;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      for (const row of (Array.isArray(parsed.pages) ? parsed.pages : []).slice(0, MAX_PAGES)) {
        const handle = handleOfSafe(row?.handle);
        const pubkey = String(row?.pubkey || "").trim().toLowerCase();
        if (!handle || !KEY_RE.test(pubkey)) continue;
        if (pages.some((item) => item.handle === handle)) continue;
        pages.push({
          handle,
          pubkey,
          friends: safeFriends(row.friends),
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
        pages: pages.slice(0, MAX_PAGES),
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
      const row = pages.find((item) => item.handle === handle);
      return {
        ok: true,
        storage: "yard",
        handle,
        friends: row ? present(row).friends : [],
      };
    },
    save(body, pubkey) {
      const friends = friendList(body?.friends);
      const who = actor(body, pubkey);
      const row = {
        handle: who.handle,
        pubkey: who.key,
        friends,
        updatedAt: new Date().toISOString(),
      };
      const index = pages.findIndex((item) => item.handle === who.handle);
      if (index < 0) {
        if (pages.length >= MAX_PAGES) throw new HttpError(429, "The yard pages are full.");
        pages.push(row);
      } else {
        pages[index] = row;
      }
      flush();
      return { ok: true, storage: "yard", ...present(row) };
    },
  };
}
