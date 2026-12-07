/**
 * Club nights for the dev server when Turso is not configured.
 * One event and its "going" list live in one JSON file. Ticket price stays 0.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "./http.mjs";

const MAX_EVENTS = 100;
const MAX_RSVPS = 400;
const YARD_RE = /^[a-z0-9-]{2,40}$/;
const HANDLE_RE = /^[a-z0-9_-]{3,30}$/;
const KEY_RE = /^[0-9a-f]{64}$/;

export function defaultYardNightFile() {
  return fileURLToPath(new URL("../tmp/yard-night.json", import.meta.url));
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

function required(value, label, max) {
  const text = String(value || "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim();
  if (!text) throw new HttpError(400, `${label} is required.`);
  if (text.length > max) throw new HttpError(400, `${label} is too long.`);
  return text;
}

function stamp(value) {
  const time = Date.parse(String(value || ""));
  if (Number.isNaN(time)) return "";
  return new Date(time).toISOString();
}

function rowId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}

export function createYardNight({ file } = {}) {
  const events = [];
  const rsvps = [];
  const handles = new Map();
  let nextId = 1;

  function load() {
    if (!file) return;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      for (const row of (Array.isArray(parsed.events) ? parsed.events : []).slice(0, MAX_EVENTS)) {
        const id = rowId(row?.id);
        const yard = String(row?.yardId || "").trim().toLowerCase();
        const createdBy = handleOfSafe(row?.createdBy);
        const pubkey = String(row?.pubkey || "").trim().toLowerCase();
        const title = String(row?.title || "").trim().slice(0, 140);
        const startsAt = stamp(row?.startsAt);
        if (!id || !YARD_RE.test(yard) || !createdBy || !KEY_RE.test(pubkey) || !title || !startsAt) {
          continue;
        }
        if (events.some((item) => item.id === id)) continue;
        const capacity = row.capacity == null || row.capacity === "" ? null : Math.max(1, Number(row.capacity) || 1);
        events.push({
          id,
          yardId: yard,
          title,
          description: String(row.description || "").slice(0, 4000),
          location: String(row.location || "").slice(0, 140),
          startsAt,
          endsAt: stamp(row.endsAt) || null,
          capacity: Number.isFinite(capacity) ? capacity : null,
          createdBy,
          pubkey,
          createdAt: stamp(row.createdAt) || startsAt,
        });
        if (!handles.has(createdBy)) handles.set(createdBy, pubkey);
      }
      for (const row of (Array.isArray(parsed.rsvps) ? parsed.rsvps : []).slice(0, MAX_RSVPS)) {
        const eventId = rowId(row?.eventId);
        const handle = handleOfSafe(row?.handle);
        const pubkey = String(row?.pubkey || "").trim().toLowerCase();
        const status = ["going", "interested", "waitlist"].includes(row?.status) ? row.status : "";
        if (!eventId || !handle || !KEY_RE.test(pubkey) || !status) continue;
        if (rsvps.some((item) => item.eventId === eventId && item.handle === handle)) continue;
        rsvps.push({
          eventId,
          handle,
          pubkey,
          status,
          createdAt: stamp(row.createdAt) || new Date().toISOString(),
        });
        if (!handles.has(handle)) handles.set(handle, pubkey);
      }
      for (const [handle, pubkey] of Object.entries(parsed.handles || {})) {
        const name = handleOfSafe(handle);
        const key = String(pubkey || "").trim().toLowerCase();
        if (name && KEY_RE.test(key)) handles.set(name, key);
      }
      const storedNext = Number(parsed.nextId);
      const fromRows = events.reduce((max, row) => Math.max(max, row.id), 0) + 1;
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
        events: events.slice(0, MAX_EVENTS),
        rsvps: rsvps.slice(0, MAX_RSVPS),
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
    const names = new Set();
    for (const [name, owner] of handles) {
      if (owner === key) names.add(name);
    }
    return names;
  }

  function present(event, viewerNames) {
    const rows = rsvps.filter((row) => row.eventId === event.id);
    const going = rows.filter((row) => row.status === "going").length;
    const wait = rows.filter((row) => row.status === "waitlist").length;
    const mine = rows.find((row) => viewerNames.has(row.handle));
    return {
      id: event.id,
      communityId: event.yardId,
      title: event.title,
      description: event.description,
      location: event.location,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      createdBy: event.createdBy,
      createdByDisplayName: event.createdBy,
      rsvpCount: rows.length,
      goingCount: going,
      waitlistCount: wait,
      capacity: event.capacity,
      spotsRemaining: event.capacity == null ? null : Math.max(0, event.capacity - going),
      userRsvp: mine ? mine.status : null,
      userWaitlisted: mine ? mine.status === "waitlist" : false,
      ticketPriceWb: 0,
      eventKind: "general",
    };
  }

  function findEvent(id) {
    const event = events.find((row) => row.id === id);
    if (!event) throw new HttpError(404, "Event not found.");
    return event;
  }

  load();

  return {
    events(id, pubkey) {
      const yard = yardId(id);
      const viewer = namesFor(pubkey);
      const rows = events
        .filter((row) => row.yardId === yard)
        .slice()
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id - b.id);
      return { ok: true, storage: "yard", events: rows.map((row) => present(row, viewer)) };
    },
    create(body, pubkey) {
      const yard = yardId(body?.communityId || body?.yardId || body?.yard_id);
      const title = required(body?.title, "Title", 140);
      const startsAt = stamp(required(body?.startsAt || body?.starts_at, "Start time", 40));
      if (!startsAt) throw new HttpError(400, "Start time is required.");
      const who = actor(body, pubkey);
      if (events.length >= MAX_EVENTS) throw new HttpError(429, "The yard calendar is full.");
      const capacityRaw = body?.capacity;
      const capacity =
        capacityRaw == null || capacityRaw === "" ? null : Math.max(1, Math.floor(Number(capacityRaw) || 1));
      const event = {
        id: nextId++,
        yardId: yard,
        title,
        description: String(body?.description || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 4000),
        location: String(body?.location || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 140),
        startsAt,
        endsAt: stamp(body?.endsAt || body?.ends_at) || null,
        capacity,
        createdBy: who.handle,
        pubkey: who.key,
        createdAt: new Date().toISOString(),
      };
      events.push(event);
      flush();
      return { ok: true, storage: "yard", event: present(event, new Set([who.handle])) };
    },
    rsvp(body, pubkey) {
      const event = findEvent(rowId(body?.eventId || body?.event_id));
      const who = actor(body, pubkey);
      let status = body?.status === "interested" ? "interested" : "going";
      let waitlisted = false;
      const othersGoing = rsvps.filter(
        (row) => row.eventId === event.id && row.status === "going" && row.handle !== who.handle,
      ).length;
      if (status === "going" && event.capacity != null && othersGoing >= event.capacity) {
        status = "waitlist";
        waitlisted = true;
      }
      const existing = rsvps.find((row) => row.eventId === event.id && row.handle === who.handle);
      if (existing) {
        existing.status = status;
        existing.pubkey = who.key;
        existing.createdAt = new Date().toISOString();
      } else {
        if (rsvps.length >= MAX_RSVPS) throw new HttpError(429, "The guest list is full.");
        rsvps.push({
          eventId: event.id,
          handle: who.handle,
          pubkey: who.key,
          status,
          createdAt: new Date().toISOString(),
        });
      }
      flush();
      return {
        ok: true,
        storage: "yard",
        rsvped: true,
        status,
        waitlisted,
        eventId: event.id,
        handle: who.handle,
      };
    },
    cancel(body, pubkey) {
      const eventId = rowId(body?.eventId || body?.event_id);
      findEvent(eventId);
      const who = actor(body, pubkey);
      const index = rsvps.findIndex((row) => row.eventId === eventId && row.handle === who.handle);
      if (index >= 0) rsvps.splice(index, 1);
      flush();
      return { ok: true, storage: "yard", rsvped: false, eventId };
    },
    guests(eventIdRaw) {
      const event = findEvent(rowId(eventIdRaw));
      const rows = rsvps
        .filter((row) => row.eventId === event.id)
        .slice()
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      return {
        ok: true,
        storage: "yard",
        guests: rows.map((row) => ({
          handle: row.handle,
          displayName: row.handle,
          status: row.status,
          paidWb: 0,
          checkedIn: false,
          waitlisted: row.status === "waitlist",
          createdAt: row.createdAt,
          yardCred: 0,
        })),
      };
    },
  };
}
