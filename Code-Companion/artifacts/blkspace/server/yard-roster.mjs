/**
 * Yard roster for the dev server when Turso is not configured.
 * Joined handles live in one JSON file. The 5 practice credits stay in the browser.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "./http.mjs";

const MAX_MEMBERS = 400;
const YARD_RE = /^[a-z0-9-]{2,40}$/;
const HANDLE_RE = /^[a-z0-9_-]{3,30}$/;
const KEY_RE = /^[0-9a-f]{64}$/;

export function defaultYardRosterFile() {
  return fileURLToPath(new URL("../tmp/yard-roster.json", import.meta.url));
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

function stamp(value) {
  const time = Date.parse(String(value || ""));
  if (Number.isNaN(time)) return "";
  return new Date(time).toISOString();
}

export function createYardRoster({ file } = {}) {
  const members = [];
  const handles = new Map();

  function load() {
    if (!file) return;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      for (const row of (Array.isArray(parsed.members) ? parsed.members : []).slice(0, MAX_MEMBERS)) {
        const yardId = String(row?.yardId || "").trim().toLowerCase();
        const handle = handleOfSafe(row?.handle);
        const pubkey = String(row?.pubkey || "").trim().toLowerCase();
        if (!YARD_RE.test(yardId) || !handle || !KEY_RE.test(pubkey)) continue;
        if (members.some((item) => item.yardId === yardId && item.handle === handle)) continue;
        members.push({
          yardId,
          handle,
          pubkey,
          joinedAt: stamp(row.joinedAt) || new Date().toISOString(),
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
        members: members.slice(0, MAX_MEMBERS),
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

  function namesFor(pubkey) {
    const key = String(pubkey || "").trim().toLowerCase();
    const names = new Set();
    for (const [name, owner] of handles) {
      if (owner === key) names.add(name);
    }
    return names;
  }

  function list(yardId) {
    return members
      .filter((row) => row.yardId === yardId)
      .slice()
      .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt) || a.handle.localeCompare(b.handle));
  }

  load();

  return {
    members(id) {
      const yardId = yardOf(id);
      const rows = list(yardId);
      return {
        ok: true,
        storage: "yard",
        yardId,
        count: rows.length,
        members: rows.map((row) => ({ handle: row.handle, joinedAt: row.joinedAt })),
      };
    },
    mine(pubkey) {
      const names = namesFor(pubkey);
      const yards = [
        ...new Set(members.filter((row) => names.has(row.handle)).map((row) => row.yardId)),
      ].sort();
      return { ok: true, storage: "yard", yards };
    },
    counts() {
      const counts = {};
      for (const row of members) counts[row.yardId] = (counts[row.yardId] || 0) + 1;
      return { ok: true, storage: "yard", counts };
    },
    join(body, pubkey) {
      const yardId = yardOf(body?.yardId || body?.yard_id || body?.communityId);
      const who = actor(body, pubkey);
      const existing = members.find((row) => row.yardId === yardId && row.handle === who.handle);
      if (!existing) {
        if (members.length >= MAX_MEMBERS) throw new HttpError(429, "The yard roster is full.");
        members.push({
          yardId,
          handle: who.handle,
          pubkey: who.key,
          joinedAt: new Date().toISOString(),
        });
        flush();
      }
      return {
        ok: true,
        storage: "yard",
        joined: true,
        yardId,
        handle: who.handle,
        memberCount: list(yardId).length,
      };
    },
  };
}
