/**
 * HTTPS photo links and one HTTPS audio link when Turso is not configured.
 * The file stores the links. The picture file and the audio file stay in the browser.
 * A second laptop across the internet still needs Turso.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "./http.mjs";

const MAX_LINKS = 400;
const MAX_PHOTOS = 8;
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

export function defaultYardLinksFile() {
  return fileURLToPath(new URL("../tmp/yard-links.json", import.meta.url));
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

function httpsLink(value, kind) {
  const out = String(value || "").trim();
  if (!out) return "";
  if (
    out.startsWith("data:") ||
    out.startsWith("blob:") ||
    /^web_[a-z0-9]+$/i.test(out)
  ) {
    throw new HttpError(
      400,
      "That file stays in this browser. Use an https link.",
    );
  }
  if (out.length > 500) throw new HttpError(400, "That link is too long.");
  let url;
  try {
    url = new URL(out);
  } catch {
    throw new HttpError(400, `Use an https ${kind} link.`);
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new HttpError(400, `Use an https ${kind} link.`);
  }
  return url.href;
}

function photoList(value) {
  if (!Array.isArray(value)) {
    throw new HttpError(400, "Add an https photo link.");
  }
  const out = [];
  for (const item of value) {
    const raw = typeof item === "string" ? item : item?.url;
    const url = httpsLink(raw, "photo");
    if (!url || out.includes(url)) continue;
    if (out.length >= MAX_PHOTOS) {
      throw new HttpError(400, "The gallery holds 8 photos.");
    }
    out.push(url);
  }
  return out;
}

function safePhotos(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value) {
    try {
      const url = httpsLink(item, "photo");
      if (url && !out.includes(url)) out.push(url);
    } catch {
      /* a hand-edited file can hold a data URL; leave it out */
    }
    if (out.length >= MAX_PHOTOS) break;
  }
  return out;
}

function trackNameOf(value) {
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

function nameFromAudio(url) {
  try {
    const last = decodeURIComponent(
      new URL(url).pathname.split("/").filter(Boolean).pop() || "",
    );
    return safeName(last.replace(/\.[^.]+$/, ""));
  } catch {
    return "";
  }
}

function stamp(value) {
  const time = Date.parse(String(value || ""));
  if (Number.isNaN(time)) return "";
  return new Date(time).toISOString();
}

function present(row) {
  return {
    handle: row.handle,
    photos: row.photos,
    audioUrl: row.audioUrl,
    trackName: row.trackName,
    updatedAt: row.updatedAt,
  };
}

function hasField(body, key) {
  return Object.prototype.hasOwnProperty.call(body || {}, key);
}

export function createYardLinks({ file } = {}) {
  const rows = [];
  const handles = new Map();

  function load() {
    if (!file) return;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      for (const row of (Array.isArray(parsed.links) ? parsed.links : []).slice(0, MAX_LINKS)) {
        const handle = handleOfSafe(row?.handle);
        const pubkey = String(row?.pubkey || "").trim().toLowerCase();
        const photos = safePhotos(row?.photos);
        let audioUrl = "";
        try {
          audioUrl = httpsLink(row?.audioUrl, "song");
        } catch {
          audioUrl = "";
        }
        if (!handle || !KEY_RE.test(pubkey) || (!photos.length && !audioUrl)) continue;
        if (rows.some((item) => item.handle === handle)) continue;
        rows.push({
          handle,
          pubkey,
          photos,
          audioUrl,
          trackName: safeName(row?.trackName) || (audioUrl ? nameFromAudio(audioUrl) : ""),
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
        links: rows.slice(0, MAX_LINKS),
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
      const row = rows.find((item) => item.handle === handle);
      return {
        ok: true,
        storage: "yard",
        handle,
        links: row ? present(row) : null,
      };
    },
    save(body, pubkey) {
      const hasPhotos = hasField(body, "photos");
      const hasAudio = hasField(body, "audioUrl") || hasField(body, "audio_url");
      const hasName = hasField(body, "trackName") || hasField(body, "track_name");
      if (!hasPhotos && !hasAudio && !hasName) {
        throw new HttpError(400, "Add an https photo or an https song link.");
      }
      const who = actor(body, pubkey);
      const index = rows.findIndex((item) => item.handle === who.handle);
      const prev = index >= 0 ? rows[index] : null;
      const photos = hasPhotos ? photoList(body.photos) : prev?.photos || [];
      let audioUrl = prev?.audioUrl || "";
      let name = prev?.trackName || "";
      if (hasAudio) {
        audioUrl = httpsLink(body.audioUrl ?? body.audio_url, "song");
        if (!audioUrl) name = "";
        else if (!hasName) name = nameFromAudio(audioUrl);
      }
      if (hasName) name = trackNameOf(body.trackName ?? body.track_name);
      if (!photos.length && !audioUrl) {
        if (index >= 0) rows.splice(index, 1);
        flush();
        return { ok: true, storage: "yard", links: null };
      }
      const row = {
        handle: who.handle,
        pubkey: who.key,
        photos,
        audioUrl,
        trackName: audioUrl ? name : "",
        updatedAt: new Date().toISOString(),
      };
      if (index < 0) {
        if (rows.length >= MAX_LINKS) {
          throw new HttpError(429, "The yard links are full.");
        }
        rows.push(row);
      } else {
        rows[index] = row;
      }
      flush();
      return { ok: true, storage: "yard", links: present(row) };
    },
  };
}
