/**
 * Shared resume for the dev server when Turso is not configured.
 * One resume per handle. A private GPA is not stored.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "./http.mjs";

const MAX_PROFILES = 400;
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

export function defaultYardProFile() {
  return fileURLToPath(new URL("../tmp/yard-pro.json", import.meta.url));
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
  const lower = String(text || "").toLowerCase();
  return PHI.some((hit) => lower.includes(hit));
}

function plain(value, label, max) {
  const text = String(value ?? "")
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

function plainSafe(value, max) {
  const text = String(value ?? "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim()
    .slice(0, max);
  if (text && looksLikePhi(text)) return "";
  return text;
}

function yearOf(value) {
  const year = String(value ?? "").trim();
  if (!year) return "";
  if (!/^\d{4}$/.test(year)) throw new HttpError(400, "Use a four-digit class year.");
  const n = Number(year);
  if (n < 1900 || n > 2100) throw new HttpError(400, "Use a four-digit class year.");
  return year;
}

function yearSafe(value) {
  const year = String(value ?? "").trim();
  if (!/^\d{4}$/.test(year)) return "";
  const n = Number(year);
  return n >= 1900 && n <= 2100 ? year : "";
}

function portfolioOf(value) {
  const url = String(value ?? "").trim();
  if (!url) return "";
  if (url.length > 500) throw new HttpError(400, "That portfolio link is too long.");
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new HttpError(400, "Use an https portfolio link.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new HttpError(400, "Use an https portfolio link.");
  }
  return url;
}

function portfolioSafe(value) {
  const url = String(value ?? "").trim().slice(0, 500);
  if (!url) return "";
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    return url;
  } catch {
    return "";
  }
}

function skillList(value) {
  const raw = Array.isArray(value) ? value : String(value || "").split(",");
  const out = [];
  for (const item of raw) {
    const skill = String(item || "")
      .replace(/[\u0000-\u001f]/g, "")
      .trim();
    if (!skill) continue;
    if (skill.length > 40) throw new HttpError(400, "A skill name is too long.");
    if (looksLikePhi(skill)) {
      throw new HttpError(
        400,
        "Message blocked: looks like clinical or patient information. Use the hospital system.",
      );
    }
    if (out.some((row) => row.toLowerCase() === skill.toLowerCase())) continue;
    out.push(skill);
  }
  if (out.length > 12) throw new HttpError(400, "Skills hold 12 names.");
  return out;
}

function skillsSafe(value) {
  const raw = Array.isArray(value) ? value : [];
  const out = [];
  for (const item of raw) {
    const skill = plainSafe(item, 40);
    if (!skill) continue;
    if (out.some((row) => row.toLowerCase() === skill.toLowerCase())) continue;
    out.push(skill);
    if (out.length >= 12) break;
  }
  return out;
}

function visibilityOf(value) {
  const visibility = String(value || "").trim().toLowerCase();
  if (visibility === "public" || visibility === "connect_leads" || visibility === "private") {
    return visibility;
  }
  return "private";
}

function gpaOf(value, visibility) {
  if (visibility !== "public") return "";
  const text = String(value ?? "").trim();
  if (!text) return "";
  if (!/^\d(\.\d{1,2})?$/.test(text)) {
    throw new HttpError(400, "GPA stays a number from 0 to 4.5.");
  }
  const n = Number(text);
  if (n > 4.5) throw new HttpError(400, "GPA stays a number from 0 to 4.5.");
  return text;
}

function gpaSafe(value, visibility) {
  if (visibility !== "public") return "";
  const text = String(value ?? "").trim();
  if (!/^\d(\.\d{1,2})?$/.test(text)) return "";
  return Number(text) <= 4.5 ? text : "";
}

function flag(value) {
  return value === true || value === "true" || value === 1;
}

function stamp(value) {
  const time = Date.parse(String(value || ""));
  if (Number.isNaN(time)) return "";
  return new Date(time).toISOString();
}

function present(row) {
  const out = {
    headline: row.headline,
    openToWork: row.openToWork === true,
    openToResearch: row.openToResearch === true,
    major: row.major,
    graduationYear: row.graduationYear,
    skills: row.skills,
    experience: row.experience,
    portfolioUrl: row.portfolioUrl,
    gpaVisibility: row.gpaVisibility,
  };
  if (row.gpaVisibility === "public" && row.gpa) out.gpa = row.gpa;
  return out;
}

export function createYardPro({ file } = {}) {
  const profiles = [];
  const handles = new Map();

  function load() {
    if (!file) return;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      for (const row of (Array.isArray(parsed.profiles) ? parsed.profiles : []).slice(0, MAX_PROFILES)) {
        const handle = handleOfSafe(row?.handle);
        const pubkey = String(row?.pubkey || "").trim().toLowerCase();
        const visibility = visibilityOf(row?.gpaVisibility);
        if (!handle || !KEY_RE.test(pubkey)) continue;
        if (profiles.some((item) => item.handle === handle)) continue;
        profiles.push({
          handle,
          pubkey,
          headline: plainSafe(row.headline, 160),
          openToWork: flag(row.openToWork),
          openToResearch: flag(row.openToResearch),
          major: plainSafe(row.major, 80),
          graduationYear: yearSafe(row.graduationYear),
          skills: skillsSafe(row.skills),
          experience: plainSafe(row.experience, 2000),
          portfolioUrl: portfolioSafe(row.portfolioUrl),
          gpaVisibility: visibility,
          gpa: gpaSafe(row.gpa, visibility),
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
        profiles: profiles.slice(0, MAX_PROFILES),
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

  function readBody(body) {
    const gpaVisibility = visibilityOf(body?.gpaVisibility || body?.gpa_visibility);
    return {
      headline: plain(body?.headline, "Headline", 160),
      openToWork: flag(body?.openToWork ?? body?.open_to_work),
      openToResearch: flag(body?.openToResearch ?? body?.open_to_research),
      major: plain(body?.major, "Major", 80),
      graduationYear: yearOf(body?.graduationYear || body?.graduation_year),
      skills: skillList(body?.skills),
      experience: plain(body?.experience, "Experience", 2000),
      portfolioUrl: portfolioOf(body?.portfolioUrl || body?.portfolio_url),
      gpaVisibility,
      gpa: gpaOf(body?.gpa, gpaVisibility),
    };
  }

  load();

  return {
    get(handleRaw) {
      const handle = handleOf(handleRaw);
      const row = profiles.find((item) => item.handle === handle);
      return {
        ok: true,
        storage: "yard",
        handle,
        pro: row ? present(row) : null,
      };
    },
    save(body, pubkey) {
      const fields = readBody(body);
      const who = actor(body, pubkey);
      const index = profiles.findIndex((item) => item.handle === who.handle);
      if (index < 0 && profiles.length >= MAX_PROFILES) {
        throw new HttpError(429, "The yard resumes are full.");
      }
      const row = {
        handle: who.handle,
        pubkey: who.key,
        ...fields,
        updatedAt: new Date().toISOString(),
      };
      if (index < 0) profiles.push(row);
      else profiles[index] = row;
      flush();
      return { ok: true, storage: "yard", pro: present(row) };
    },
  };
}
