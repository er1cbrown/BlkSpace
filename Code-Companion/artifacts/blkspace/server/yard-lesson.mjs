/**
 * Shared Markets 101 completion for the dev server when Turso is not configured.
 * One finished mark per handle. The lesson text stays in the app.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "./http.mjs";

const MAX_MARKS = 400;
const LESSON = "markets-101";
const HANDLE_RE = /^[a-z0-9_-]{3,30}$/;
const KEY_RE = /^[0-9a-f]{64}$/;

export function defaultYardLessonFile() {
  return fileURLToPath(new URL("../tmp/yard-lesson.json", import.meta.url));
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

function lessonOf(value) {
  const lesson = String(value || "")
    .trim()
    .toLowerCase();
  if (lesson !== LESSON) {
    throw new HttpError(400, "That lesson is not on this yard.");
  }
  return lesson;
}

function stamp(value) {
  const time = Date.parse(String(value || ""));
  if (Number.isNaN(time)) return "";
  return new Date(time).toISOString();
}

function present(row) {
  return {
    handle: row.handle,
    lesson: row.lesson,
    finishedAt: row.finishedAt,
  };
}

export function createYardLesson({ file } = {}) {
  const marks = [];
  const handles = new Map();

  function load() {
    if (!file) return;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      for (const row of (Array.isArray(parsed.marks) ? parsed.marks : []).slice(0, MAX_MARKS)) {
        const handle = handleOfSafe(row?.handle);
        const pubkey = String(row?.pubkey || "").trim().toLowerCase();
        const lesson = String(row?.lesson || "").trim().toLowerCase();
        const finishedAt = stamp(row?.finishedAt);
        if (!handle || !KEY_RE.test(pubkey) || lesson !== LESSON || !finishedAt) continue;
        if (marks.some((item) => item.handle === handle && item.lesson === lesson)) continue;
        marks.push({ handle, pubkey, lesson, finishedAt });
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
        marks: marks.slice(0, MAX_MARKS),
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

  function listFinished() {
    return marks
      .filter((row) => row.lesson === LESSON)
      .slice()
      .sort((a, b) => (a.finishedAt < b.finishedAt ? 1 : a.finishedAt > b.finishedAt ? -1 : 0))
      .map(present);
  }

  load();

  return {
    list() {
      return {
        ok: true,
        storage: "yard",
        lesson: LESSON,
        finished: listFinished(),
      };
    },
    save(body, pubkey) {
      const lesson = lessonOf(body?.lesson);
      const who = actor(body, pubkey);
      const index = marks.findIndex((row) => row.handle === who.handle && row.lesson === lesson);
      if (body?.finished === false) {
        if (index >= 0) marks.splice(index, 1);
        flush();
        return { ok: true, storage: "yard", mark: null, finished: listFinished() };
      }
      if (index >= 0) {
        return {
          ok: true,
          storage: "yard",
          mark: present(marks[index]),
          finished: listFinished(),
        };
      }
      if (marks.length >= MAX_MARKS) {
        throw new HttpError(429, "The lesson list is full.");
      }
      const row = {
        handle: who.handle,
        pubkey: who.key,
        lesson,
        finishedAt: new Date().toISOString(),
      };
      marks.push(row);
      flush();
      return {
        ok: true,
        storage: "yard",
        mark: present(row),
        finished: listFinished(),
      };
    },
  };
}
