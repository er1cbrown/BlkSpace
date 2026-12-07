/**
 * MyYard look for the dev server when Turso is not configured.
 * Mood, about, banner, and accent live in one JSON file.
 * Picture files and the profile song stay in the browser.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "./http.mjs";

const MAX_LOOKS = 400;
const HANDLE_RE = /^[a-z0-9_-]{3,30}$/;
const KEY_RE = /^[0-9a-f]{64}$/;
const COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const GRADIENTS = new Set([
  "sunset",
  "night",
  "gold",
  "forest",
  "ocean",
  "rose",
  "neon",
  "classic",
]);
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

export function defaultYardLookFile() {
  return fileURLToPath(new URL("../tmp/yard-look.json", import.meta.url));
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

function safePlain(value, max) {
  const text = String(value || "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim()
    .slice(0, max);
  if (text && looksLikePhi(text)) return "";
  return text;
}

function plain(value, label, max) {
  const text = String(value || "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim();
  if (text.length > max) throw new HttpError(400, `${label} is too long.`);
  if (text && looksLikePhi(text)) {
    throw new HttpError(
      400,
      "Message blocked: looks like clinical or patient information. Use the hospital system.",
    );
  }
  return text;
}

function color(value) {
  const text = String(value || "").trim();
  return COLOR_RE.test(text) ? text.toLowerCase() : "#ea580c";
}

function bannerMode(value) {
  return String(value || "").trim().toLowerCase() === "solid" ? "solid" : "gradient";
}

function gradientId(value) {
  const id = String(value || "").trim().toLowerCase();
  return GRADIENTS.has(id) ? id : "classic";
}

function stamp(value) {
  const time = Date.parse(String(value || ""));
  if (Number.isNaN(time)) return "";
  return new Date(time).toISOString();
}

function present(row) {
  return {
    handle: row.handle,
    mood: row.mood,
    about: row.about,
    bannerMode: row.bannerMode,
    bannerGradientId: row.bannerGradientId,
    bannerSolid: row.bannerSolid,
    accent: row.accent,
    updatedAt: row.updatedAt,
  };
}

export function createYardLook({ file } = {}) {
  const looks = [];
  const handles = new Map();

  function load() {
    if (!file) return;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      for (const row of (Array.isArray(parsed.looks) ? parsed.looks : []).slice(0, MAX_LOOKS)) {
        const handle = handleOfSafe(row?.handle);
        const pubkey = String(row?.pubkey || "").trim().toLowerCase();
        if (!handle || !KEY_RE.test(pubkey)) continue;
        if (looks.some((item) => item.handle === handle)) continue;
        looks.push({
          handle,
          pubkey,
          mood: safePlain(row.mood, 120),
          about: safePlain(row.about, 2000),
          bannerMode: bannerMode(row.bannerMode),
          bannerGradientId: gradientId(row.bannerGradientId),
          bannerSolid: color(row.bannerSolid),
          accent: color(row.accent),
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
        looks: looks.slice(0, MAX_LOOKS),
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
      const row = looks.find((item) => item.handle === handle);
      return {
        ok: true,
        storage: "yard",
        handle,
        look: row ? present(row) : null,
      };
    },
    save(body, pubkey) {
      const who = actor(body, pubkey);
      const next = {
        handle: who.handle,
        pubkey: who.key,
        mood: plain(body?.mood, "Mood", 120),
        about: plain(body?.about, "About", 2000),
        bannerMode: bannerMode(body?.bannerMode),
        bannerGradientId: gradientId(body?.bannerGradientId),
        bannerSolid: color(body?.bannerSolid),
        accent: color(body?.accent),
        updatedAt: new Date().toISOString(),
      };
      const index = looks.findIndex((item) => item.handle === who.handle);
      if (index < 0) {
        if (looks.length >= MAX_LOOKS) throw new HttpError(429, "The yard pages are full.");
        looks.push(next);
      } else {
        looks[index] = next;
      }
      flush();
      return { ok: true, storage: "yard", look: present(next) };
    },
  };
}
