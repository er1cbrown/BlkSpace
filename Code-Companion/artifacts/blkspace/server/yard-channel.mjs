/**
 * Yard channels for the dev server when Turso is not configured.
 * A channel is a shared scroll. #general, #events, and #study-hall start open.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "./http.mjs";

const MAX_LINES = 400;
const MAX_CHANNELS = 80;
const YARD_RE = /^[a-z0-9-]{2,40}$/;
const HANDLE_RE = /^[a-z0-9_-]{3,30}$/;
const KEY_RE = /^[0-9a-f]{64}$/;
const DEFAULTS = [
  ["general", "#general"],
  ["events", "#events"],
  ["study-hall", "#study-hall"],
];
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

export function defaultYardChannelFile() {
  return fileURLToPath(new URL("../tmp/yard-channel.json", import.meta.url));
}

function yardId(value) {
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

function channelSlug(value) {
  const id = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^#/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  if (!/^[a-z0-9][a-z0-9-]{1,31}$/.test(id)) {
    throw new HttpError(400, "Channel name needs letters or numbers.");
  }
  return id;
}

function looksLikePhi(body) {
  const lower = body.toLowerCase();
  return PHI.some((hit) => lower.includes(hit));
}

function lineText(value) {
  const text = String(value || "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim();
  if (!text) throw new HttpError(400, "Message is required.");
  if (text.length > 2000) throw new HttpError(400, "Message is too long.");
  if (looksLikePhi(text)) {
    throw new HttpError(
      400,
      "Message blocked: looks like clinical or patient information. Use the hospital system.",
    );
  }
  return text;
}

function stamp(value) {
  const time = Date.parse(String(value || ""));
  if (Number.isNaN(time)) return new Date().toISOString();
  return new Date(time).toISOString();
}

export function createYardChannel({ file } = {}) {
  const channels = [];
  const lines = [];
  const handles = new Map();
  let nextId = 1;

  function load() {
    if (!file) return;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      for (const row of (Array.isArray(parsed.channels) ? parsed.channels : []).slice(0, MAX_CHANNELS)) {
        const yard = String(row?.yardId || "").trim().toLowerCase();
        const id = channelSlugSafe(row?.id);
        const createdBy = handleOfSafe(row?.createdBy);
        if (!YARD_RE.test(yard) || !id) continue;
        if (channels.some((item) => item.yardId === yard && item.id === id)) continue;
        channels.push({
          yardId: yard,
          id,
          name: `#${id}`,
          createdBy,
          createdAt: stamp(row.createdAt),
        });
      }
      for (const row of (Array.isArray(parsed.lines) ? parsed.lines : []).slice(-MAX_LINES)) {
        const id = Number(row?.id);
        const yard = String(row?.yardId || "").trim().toLowerCase();
        const channelId = channelSlugSafe(row?.channelId);
        const handle = handleOfSafe(row?.handle);
        const pubkey = String(row?.pubkey || "").trim().toLowerCase();
        const body = String(row?.body || "").slice(0, 2000);
        if (!Number.isSafeInteger(id) || id < 1 || !YARD_RE.test(yard) || !channelId || !handle || !body) {
          continue;
        }
        if (!KEY_RE.test(pubkey)) continue;
        if (lines.some((item) => item.id === id)) continue;
        lines.push({
          id,
          yardId: yard,
          channelId,
          handle,
          pubkey,
          body,
          createdAt: stamp(row.createdAt),
        });
        if (!handles.has(handle)) handles.set(handle, pubkey);
      }
      for (const [handle, pubkey] of Object.entries(parsed.handles || {})) {
        const name = handleOfSafe(handle);
        const key = String(pubkey || "").trim().toLowerCase();
        if (name && KEY_RE.test(key)) handles.set(name, key);
      }
      const storedNext = Number(parsed.nextId);
      const fromRows = lines.reduce((max, row) => Math.max(max, row.id), 0) + 1;
      nextId = Number.isSafeInteger(storedNext) ? Math.max(storedNext, fromRows) : fromRows;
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
        channels: channels.slice(0, MAX_CHANNELS),
        lines: lines.slice(-MAX_LINES),
        handles: Object.fromEntries(handles),
        nextId,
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

  function present(row) {
    return {
      id: row.id,
      yardId: row.yardId,
      channelId: row.channelId,
      handle: row.handle,
      body: row.body,
      createdAt: row.createdAt,
    };
  }

  load();

  return {
    channels(id) {
      const yard = yardId(id);
      const seen = new Set();
      const list = [];
      for (const [channelId, name] of DEFAULTS) {
        seen.add(channelId);
        list.push({ id: channelId, name, createdBy: "" });
      }
      for (const row of channels) {
        if (row.yardId !== yard || seen.has(row.id)) continue;
        seen.add(row.id);
        list.push({ id: row.id, name: row.name, createdBy: row.createdBy });
      }
      return { ok: true, storage: "yard", yardId: yard, channels: list };
    },
    create(body, pubkey) {
      const yard = yardId(body?.yardId || body?.yard_id || body?.communityId);
      const who = actor(body, pubkey);
      const rawNames = Array.isArray(body?.names)
        ? body.names
        : [body?.name || body?.channel || ""];
      if (!rawNames.length) throw new HttpError(400, "Channel name is required.");
      const created = [];
      for (const raw of rawNames) {
        const id = channelSlug(raw);
        created.push(id);
        if (DEFAULTS.some(([channelId]) => channelId === id)) continue;
        if (channels.some((row) => row.yardId === yard && row.id === id)) continue;
        if (channels.length >= MAX_CHANNELS) {
          throw new HttpError(429, "This yard has enough channels.");
        }
        channels.push({
          yardId: yard,
          id,
          name: `#${id}`,
          createdBy: who.handle,
          createdAt: new Date().toISOString(),
        });
      }
      flush();
      return { ok: true, storage: "yard", yardId: yard, channelsCreated: created };
    },
    lines(yardRaw, channelRaw) {
      const yard = yardId(yardRaw);
      const channelId = channelSlug(channelRaw);
      const rows = lines
        .filter((row) => row.yardId === yard && row.channelId === channelId)
        .slice()
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id);
      return { ok: true, storage: "yard", yardId: yard, channelId, lines: rows.map(present) };
    },
    post(body, pubkey) {
      const yard = yardId(body?.yardId || body?.yard_id || body?.communityId);
      const channelId = channelSlug(body?.channelId || body?.channel || body?.name);
      const text = lineText(body?.body || body?.content || body?.text);
      const who = actor(body, pubkey);
      if (lines.length >= MAX_LINES) throw new HttpError(429, "The yard channel log is full.");
      const row = {
        id: nextId++,
        yardId: yard,
        channelId,
        handle: who.handle,
        pubkey: who.key,
        body: text,
        createdAt: new Date().toISOString(),
      };
      lines.push(row);
      flush();
      return { ok: true, storage: "yard", line: present(row) };
    },
  };
}

function channelSlugSafe(value) {
  const id = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^#/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return /^[a-z0-9][a-z0-9-]{1,31}$/.test(id) ? id : "";
}
