/**
 * Shared Content Hub for the dev server when Turso is not configured.
 * Every topic and kind stays in one file. Sample cards stay labeled samples.
 * An https link travels. A file upload stays in the browser that holds it.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "./http.mjs";

const MAX_ITEMS = 200;
const MAX_DOORS = 400;
const MAX_PAGES = 8;
const HANDLE_RE = /^[a-z0-9_-]{3,30}$/;
const KEY_RE = /^[0-9a-f]{64}$/;
const YARD_RE = /^[a-z0-9-]{2,40}$/;
const SLUG_RE = /^[a-z0-9-]{1,40}$/;
const ITEM_ID_RE = /^hub_[a-z0-9_]{6,80}$/i;
const TOPICS = new Set([
  "chess",
  "fashion",
  "study",
  "med",
  "music",
  "pro",
  "culture",
  "live",
  "gaming",
  "systems",
]);
const KINDS = new Set([
  "post",
  "video",
  "article",
  "stream",
  "portfolio",
  "lesson",
  "playable",
  "audio",
  "pin",
]);
const DOOR_KINDS = new Set(["resume", "transfer", "blkspace"]);
const PAGE_KINDS = new Set(["home", "resume", "transfer", "work", "links", "board"]);
const EARN = {
  chess: "Teach, then host a tournament.",
  fashion: "List the look on Yard Sale.",
  study: "Host a study hour.",
  med: "Peer teaching builds Cred.",
  music: "Play the mix on the yard.",
  pro: "The resume and studio work live here.",
  culture: "Pins and homecoming live here.",
  live: "A stream link gathers the yard.",
  gaming: "Brackets and clips live here.",
  systems: "An https demo opens in the play shell.",
};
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

const SAMPLES = [
  ["hub_sample_chess", "chess", "lesson", "HBCU Chess Night · London System crash course", "15-min intro for club newcomers. Pair over the board or Lichess arena.", "https://lichess.org/learn", "campus_king", "Campus King", "tsu"],
  ["hub_sample_live", "live", "stream", "Watch party · Friday fighters (link-out)", "Drop a Twitch, YouTube, or Discord stage link and the yard gathers here.", "https://www.twitch.tv/", "demo_user", "Demo User", "tsu"],
  ["hub_sample_pro", "pro", "portfolio", "Studio drop · summer internship lookbook", "Portfolio shots for peers.", "", "jane_doe", "Jane Doe", "howard"],
  ["hub_sample_fashion", "fashion", "post", "Tech pack teaser · yard sale this week", "Fashion majors list mockups on Yard Sale.", "", "hbcustudent", "HBCU Student", "tsu"],
  ["hub_sample_med", "med", "lesson", "Meharry Focus · 12-min physiology refresh", "Peer-taught micro-lesson. Pair it with a Focus time budget.", "", "campus_king", "Campus King", "meharry"],
  ["hub_sample_journal", "med", "article", "Health disparities journal club (async)", "Read one abstract and leave one takeaway.", "", "jane_doe", "Jane Doe", "meharry"],
  ["hub_sample_play", "systems", "playable", "Tiny WASM shell demo (sample URL)", "Publish a small HTTPS demo and open it in the play shell.", "https://webassembly.github.io/wabt/demo/", "demo_user", "Demo User", "tsu"],
].map((row, index) => ({
  id: row[0],
  topic: row[1],
  kind: row[2],
  title: row[3],
  body: row[4],
  mediaUrl: row[5],
  authorHandle: row[6],
  authorDisplayName: row[7],
  yardId: row[8],
  createdAt: new Date(Date.UTC(2026, 0, 1, index, 0, 0)).toISOString(),
  sample: true,
}));

export function defaultYardHubFile() {
  return fileURLToPath(new URL("../tmp/yard-hub.json", import.meta.url));
}

function handleOf(value) {
  const handle = String(value || "").trim().toLowerCase();
  if (!HANDLE_RE.test(handle)) {
    throw new HttpError(400, "Save your handle before using this yard.");
  }
  return handle;
}

function handleOfSafe(value) {
  const handle = String(value || "").trim().toLowerCase();
  return HANDLE_RE.test(handle) ? handle : "";
}

function looksLikePhi(text) {
  const lower = String(text || "").toLowerCase();
  return PHI.some((hit) => lower.includes(hit));
}

function plain(value, label, max, required) {
  const text = String(value ?? "").replace(/[\u0000-\u001f]/g, "").trim();
  if (!text && required) throw new HttpError(400, `${label} is required.`);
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
  const text = String(value ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, max);
  if (text && looksLikePhi(text)) return "";
  return text;
}

function choice(value, allowed, label) {
  const id = String(value || "").trim().toLowerCase();
  if (!allowed.has(id)) throw new HttpError(400, `${label} is not on this hub.`);
  return id;
}

function yardOf(value) {
  const id = String(value || "tsu").trim().toLowerCase();
  if (!YARD_RE.test(id)) throw new HttpError(400, "Yard id is not recognized.");
  return id;
}

function mediaOf(value) {
  const url = String(value ?? "").trim();
  if (!url) return "";
  if (url.length > 500) throw new HttpError(400, "That link is too long.");
  if (/^mixtape:[a-z0-9_]{1,64}$/i.test(url)) return url;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new HttpError(400, "Use an https link. An uploaded file stays in this browser.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new HttpError(400, "Use an https link. An uploaded file stays in this browser.");
  }
  return url;
}

function mediaSafe(value) {
  try {
    return mediaOf(value);
  } catch {
    return "";
  }
}

function httpsOf(value) {
  const url = String(value ?? "").trim();
  if (!url) return "";
  if (url.length > 300) throw new HttpError(400, "Page links must be https URLs.");
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new HttpError(400, "Page links must be https URLs.");
  }
  if (parsed.protocol !== "https:") throw new HttpError(400, "Page links must be https URLs.");
  return parsed.toString();
}

function stamp(value) {
  const time = Date.parse(String(value || ""));
  if (Number.isNaN(time)) return "";
  return new Date(time).toISOString();
}

function presentItem(row) {
  return {
    id: row.id,
    topic: row.topic,
    kind: row.kind,
    title: row.title,
    body: row.body,
    mediaUrl: row.mediaUrl,
    authorHandle: row.authorHandle,
    authorDisplayName: row.authorDisplayName || row.authorHandle,
    yardId: row.yardId,
    createdAt: row.createdAt,
    earnHint: EARN[row.topic] || "Create on the yard.",
    sample: row.sample === true,
  };
}

export function createYardHub({ file } = {}) {
  const items = [];
  const doors = [];
  const handles = new Map();

  function load() {
    if (!file) return;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      for (const row of (Array.isArray(parsed.items) ? parsed.items : []).slice(0, MAX_ITEMS)) {
        const id = String(row?.id || "");
        const handle = handleOfSafe(row?.authorHandle || row?.handle);
        const pubkey = String(row?.pubkey || "").trim().toLowerCase();
        const topic = String(row?.topic || "").trim().toLowerCase();
        const kind = String(row?.kind || "").trim().toLowerCase();
        const title = plainSafe(row?.title, 120);
        if (!ITEM_ID_RE.test(id) || id.toLowerCase().startsWith("hub_sample")) continue;
        if (!handle || !KEY_RE.test(pubkey) || !TOPICS.has(topic) || !KINDS.has(kind) || !title) continue;
        if (items.some((item) => item.id === id)) continue;
        items.push({
          id,
          topic,
          kind,
          title,
          body: plainSafe(row.body, 2000),
          mediaUrl: mediaSafe(row.mediaUrl),
          authorHandle: handle,
          authorDisplayName: plainSafe(row.authorDisplayName, 40) || handle,
          yardId: YARD_RE.test(String(row.yardId || "")) ? String(row.yardId).toLowerCase() : "tsu",
          pubkey,
          createdAt: stamp(row.createdAt) || new Date().toISOString(),
          sample: false,
        });
        if (!handles.has(handle)) handles.set(handle, pubkey);
      }
      for (const row of (Array.isArray(parsed.doors) ? parsed.doors : []).slice(0, MAX_DOORS)) {
        const handle = handleOfSafe(row?.handle);
        const pubkey = String(row?.pubkey || "").trim().toLowerCase();
        const headline = plainSafe(row?.headline, 120);
        if (!handle || !KEY_RE.test(pubkey) || !headline) continue;
        if (doors.some((door) => door.handle === handle)) continue;
        const pages = [];
        for (const page of (Array.isArray(row.pages) ? row.pages : []).slice(0, MAX_PAGES)) {
          const slug = String(page?.slug || "").trim().toLowerCase();
          const kind = String(page?.kind || "").trim().toLowerCase();
          const title = plainSafe(page?.title, 80);
          if (!SLUG_RE.test(slug) || !PAGE_KINDS.has(kind) || !title) continue;
          if (pages.some((item) => item.slug === slug)) continue;
          pages.push({
            slug,
            title,
            body: plainSafe(page.body, 4000),
            linkUrl: (() => {
              try {
                return httpsOf(page.linkUrl);
              } catch {
                return "";
              }
            })(),
            kind,
            position: Math.max(0, Math.min(100, Number(page.position) || 0)),
          });
        }
        doors.push({
          handle,
          pubkey,
          headline,
          kind: DOOR_KINDS.has(String(row.kind || "")) ? String(row.kind) : "blkspace",
          pages,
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
        items: items.slice(0, MAX_ITEMS),
        doors: doors.slice(0, MAX_DOORS),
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

  function sortedItems(topic) {
    const rows = [...SAMPLES, ...items].filter((row) => !topic || row.topic === topic);
    rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
    return rows.map(presentItem);
  }

  function doorRow(handle) {
    return doors.find((row) => row.handle === handle);
  }

  function presentDoor(row) {
    return {
      ok: true,
      storage: "yard",
      handle: row.handle,
      headline: row.headline,
      kind: row.kind,
      pages: row.pages
        .slice()
        .sort((a, b) => a.position - b.position || (a.slug < b.slug ? -1 : 1))
        .map((page) => ({
          slug: page.slug,
          title: page.title,
          body: page.body,
          linkUrl: page.linkUrl,
          kind: page.kind,
          position: page.position,
        })),
    };
  }

  load();

  return {
    items(topicRaw) {
      const topic = String(topicRaw || "").trim().toLowerCase();
      if (topic && topic !== "all" && !TOPICS.has(topic)) {
        throw new HttpError(400, "That topic is not on this hub.");
      }
      return {
        ok: true,
        storage: "yard",
        items: sortedItems(topic && topic !== "all" ? topic : ""),
      };
    },
    saveItem(body, pubkey) {
      const topic = choice(body?.topic, TOPICS, "That topic");
      const kind = choice(body?.kind, KINDS, "That kind");
      const title = plain(body?.title, "Title", 120, true);
      const note = plain(body?.body, "Note", 2000, false);
      const mediaUrl = mediaOf(body?.mediaUrl || body?.media_url);
      const yardId = yardOf(body?.yardId || body?.yard_id || body?.townTag);
      const id = String(body?.id || "").trim();
      if (!ITEM_ID_RE.test(id) || id.toLowerCase().startsWith("hub_sample")) {
        throw new HttpError(400, "That hub item id is not recognized.");
      }
      const display = plain(body?.authorDisplayName || body?.author_display_name, "Name", 40, false);
      const who = actor(body, pubkey);
      const existing = items.find((row) => row.id === id);
      if (existing) {
        if (existing.authorHandle !== who.handle) {
          throw new HttpError(409, "That hub item already exists.");
        }
        return { ok: true, storage: "yard", item: presentItem(existing) };
      }
      if (items.length >= MAX_ITEMS) throw new HttpError(429, "The hub shelf is full.");
      const row = {
        id,
        topic,
        kind,
        title,
        body: note,
        mediaUrl,
        authorHandle: who.handle,
        authorDisplayName: display || who.handle,
        yardId,
        pubkey: who.key,
        createdAt: new Date().toISOString(),
        sample: false,
      };
      items.push(row);
      flush();
      return { ok: true, storage: "yard", item: presentItem(row) };
    },
    listDoors() {
      return {
        ok: true,
        storage: "yard",
        hubs: doors
          .slice()
          .sort((a, b) => (a.handle < b.handle ? -1 : 1))
          .map((row) => ({
            handle: row.handle,
            headline: row.headline,
            kind: row.kind,
          })),
      };
    },
    door(handleRaw) {
      const handle = handleOf(handleRaw);
      const row = doorRow(handle);
      if (!row) throw new HttpError(404, "Hub not found.");
      return presentDoor(row);
    },
    page(handleRaw, slugRaw) {
      const found = this.door(handleRaw);
      const slug = String(slugRaw || "").trim().toLowerCase();
      const page = found.pages.find((item) => item.slug === slug);
      if (!page) throw new HttpError(404, "Page not found.");
      return { ok: true, storage: "yard", handle: found.handle, headline: found.headline, page };
    },
    saveDoor(body, pubkey) {
      const headline = plain(body?.headline, "Headline", 120, true);
      const kind = DOOR_KINDS.has(String(body?.kind || "")) ? String(body.kind) : "blkspace";
      const who = actor(body, pubkey);
      let row = doorRow(who.handle);
      if (!row) {
        if (doors.length >= MAX_DOORS) throw new HttpError(429, "The hub doors are full.");
        row = { handle: who.handle, pubkey: who.key, headline, kind, pages: [] };
        doors.push(row);
      } else {
        row.headline = headline;
        row.kind = kind;
      }
      flush();
      return presentDoor(row);
    },
    savePage(body, pubkey) {
      const slug = String(body?.slug || "").trim().toLowerCase();
      if (!SLUG_RE.test(slug)) throw new HttpError(400, "Slug must be a short name.");
      const kind = choice(body?.kind, PAGE_KINDS, "That page kind");
      const title = plain(body?.title, "Title", 80, true);
      const note = plain(body?.body, "Body", 4000, true);
      const linkUrl = httpsOf(body?.linkUrl || body?.link || "");
      const position = Math.max(0, Math.min(100, Number(body?.position) || 0));
      const who = actor(body, pubkey);
      const row = doorRow(who.handle);
      if (!row) throw new HttpError(404, "Create the hub door first.");
      const index = row.pages.findIndex((item) => item.slug === slug);
      if (index < 0 && row.pages.length >= MAX_PAGES) {
        throw new HttpError(400, "A hub holds at most 8 pages.");
      }
      const page = { slug, title, body: note, linkUrl, kind, position };
      if (index < 0) row.pages.push(page);
      else row.pages[index] = page;
      flush();
      return {
        ok: true,
        storage: "yard",
        handle: row.handle,
        headline: row.headline,
        page,
      };
    },
    deletePage(body, pubkey) {
      const slug = String(body?.slug || "").trim().toLowerCase();
      const who = actor(body, pubkey);
      const row = doorRow(who.handle);
      if (!row) throw new HttpError(404, "Page not found.");
      const index = row.pages.findIndex((item) => item.slug === slug);
      if (index < 0) throw new HttpError(404, "Page not found.");
      row.pages.splice(index, 1);
      flush();
      return { ok: true, storage: "yard", handle: who.handle, slug };
    },
  };
}
