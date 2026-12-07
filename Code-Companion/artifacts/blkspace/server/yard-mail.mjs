/**
 * Private yard notes for the dev server when Turso is not configured.
 * The file keeps the sealed text. Each browser keeps the key that opens it.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "./http.mjs";
import { assertSealedEnvelope, DM_PREFIX } from "../src/lib/dm-seal.ts";

const MAX_MESSAGES = 400;
const YARD_RE = /^[a-z0-9-]{2,40}$/;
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

export function defaultYardMailFile() {
  return fileURLToPath(new URL("../tmp/yard-mail.json", import.meta.url));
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

function publicJwk(value) {
  if (!value || typeof value !== "object") return null;
  if (value.kty !== "EC" || value.crv !== "P-256") return null;
  if (typeof value.x !== "string" || typeof value.y !== "string" || value.d) return null;
  if (value.x.length < 8 || value.x.length > 200 || value.y.length < 8 || value.y.length > 200) {
    return null;
  }
  return { kty: "EC", crv: "P-256", x: value.x, y: value.y };
}

function looksLikePhi(body) {
  const lower = body.toLowerCase();
  return PHI.some((hit) => lower.includes(hit));
}

function messageBody(value) {
  const raw = String(value || "").trim();
  if (!raw) throw new HttpError(400, "Message is required.");
  if (raw.startsWith(DM_PREFIX)) {
    try {
      return assertSealedEnvelope(raw);
    } catch (err) {
      throw new HttpError(
        400,
        err instanceof Error ? err.message : "That sealed message is not valid.",
      );
    }
  }
  if (raw.length > 2000) throw new HttpError(400, "Message is too long.");
  if (looksLikePhi(raw)) {
    throw new HttpError(
      400,
      "Message blocked: looks like clinical or patient information. Use the hospital system.",
    );
  }
  return raw;
}

function stamp(value) {
  const time = Date.parse(String(value || ""));
  if (Number.isNaN(time)) return new Date().toISOString();
  return new Date(time).toISOString();
}

export function createYardMail({ file } = {}) {
  const messages = [];
  const keys = new Map();
  const handles = new Map();
  let nextId = 1;

  function load() {
    if (!file) return;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      for (const row of (Array.isArray(parsed.messages) ? parsed.messages : []).slice(0, MAX_MESSAGES)) {
        const id = Number(row?.id);
        const fromHandle = handleOfSafe(row?.fromHandle);
        const toHandle = handleOfSafe(row?.toHandle);
        const fromPubkey = String(row?.fromPubkey || "").trim().toLowerCase();
        const yard = String(row?.yardId || "").trim().toLowerCase();
        const body = String(row?.body || "");
        if (!Number.isSafeInteger(id) || id < 1 || !fromHandle || !toHandle || !KEY_RE.test(fromPubkey)) {
          continue;
        }
        if (!YARD_RE.test(yard) || !body || body.length > 12000) continue;
        if (messages.some((item) => item.id === id)) continue;
        messages.push({
          id,
          yardId: yard,
          fromHandle,
          fromPubkey,
          toHandle,
          body,
          createdAt: stamp(row.createdAt),
        });
        if (!handles.has(fromHandle)) handles.set(fromHandle, fromPubkey);
      }
      for (const [handle, stored] of Object.entries(parsed.keys || {})) {
        const name = handleOfSafe(handle);
        const jwk = publicJwk(stored);
        if (name && jwk) keys.set(name, jwk);
      }
      for (const [handle, pubkey] of Object.entries(parsed.handles || {})) {
        const name = handleOfSafe(handle);
        const key = String(pubkey || "").trim().toLowerCase();
        if (name && KEY_RE.test(key)) handles.set(name, key);
      }
      const storedNext = Number(parsed.nextId);
      const fromRows = messages.reduce((max, row) => Math.max(max, row.id), 0) + 1;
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
        messages: messages.slice(0, MAX_MESSAGES),
        keys: Object.fromEntries(keys),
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

  function namesFor(pubkey) {
    const key = String(pubkey || "").trim().toLowerCase();
    const names = [];
    for (const [name, owner] of handles) {
      if (owner === key) names.push(name);
    }
    return names;
  }

  function present(row) {
    const threadId = [row.yardId, row.fromHandle, row.toHandle].sort().join(":");
    return {
      id: `dm_${row.id}`,
      threadId,
      fromHandle: row.fromHandle,
      toHandle: row.toHandle,
      body: row.body,
      phiAck: true,
      ethicalAck: true,
      createdAt: row.createdAt,
    };
  }

  load();

  return {
    saveKey(body, pubkey) {
      const jwk = publicJwk(body?.publicJwk);
      if (!jwk) throw new HttpError(400, "That message key is not valid.");
      const who = actor(body, pubkey);
      keys.set(who.handle, jwk);
      flush();
      return { ok: true, storage: "yard" };
    },
    key(_pubkey, yardRaw, handleRaw) {
      yardId(yardRaw);
      const peer = handleOf(handleRaw);
      return {
        ok: true,
        storage: "yard",
        handle: peer,
        publicJwk: keys.get(peer) || null,
      };
    },
    send(body, pubkey) {
      const yard = yardId(body?.yardId || body?.yard_id);
      const text = messageBody(body?.body);
      const who = actor(body, pubkey);
      const to = handleOf(body?.toHandle || body?.to);
      if (to === who.handle) {
        throw new HttpError(400, "Choose someone else in this yard.");
      }
      if (messages.length >= MAX_MESSAGES) {
        throw new HttpError(429, "The yard message box is full.");
      }
      const row = {
        id: nextId++,
        yardId: yard,
        fromHandle: who.handle,
        fromPubkey: who.key,
        toHandle: to,
        body: text,
        createdAt: new Date().toISOString(),
      };
      messages.push(row);
      flush();
      return { ok: true, storage: "yard", message: present(row) };
    },
    messages(pubkey, yardRaw, peerRaw) {
      const yard = yardId(yardRaw);
      const mine = new Set(namesFor(pubkey));
      const peer = peerRaw ? handleOf(peerRaw) : "";
      const mineRows = messages.filter(
        (row) => row.yardId === yard && (mine.has(row.fromHandle) || mine.has(row.toHandle)),
      );
      if (peer) {
        const rows = mineRows
          .filter(
            (row) =>
              (mine.has(row.fromHandle) && row.toHandle === peer) ||
              (mine.has(row.toHandle) && row.fromHandle === peer),
          )
          .slice()
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        return { ok: true, storage: "yard", messages: rows.map(present) };
      }
      const threads = [];
      const seen = new Set();
      const ordered = mineRows.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      for (const row of ordered) {
        const peerHandle = mine.has(row.fromHandle) ? row.toHandle : row.fromHandle;
        const me = mine.has(row.fromHandle) ? row.fromHandle : row.toHandle;
        if (seen.has(peerHandle)) continue;
        seen.add(peerHandle);
        const rawBody = row.body;
        threads.push({
          threadId: [yard, me, peerHandle].sort().join(":"),
          peerHandle,
          lastBody: rawBody.startsWith(DM_PREFIX) ? "Encrypted message" : rawBody.slice(0, 120),
          lastAt: row.createdAt,
          unread: 0,
          yardId: yard,
        });
      }
      return { ok: true, storage: "yard", threads };
    },
  };
}
