/**
 * Shared Connect hands for the dev server when Turso is not configured.
 * The campus cards stay the built-in nine. A raised hand is one JSON file.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "./http.mjs";

const MAX_INTERESTS = 400;
const MAX_OPEN = 8;
const MAX_PER_DAY = 12;
const HANDLE_RE = /^[a-z0-9_-]{3,30}$/;
const OPEN = new Set(["pending", "contacted", "accepted"]);

const CARDS = [
  card(11, "org_nsbe_tsu", "NSBE @ TSU", "professional", "NSBE project night", "Bring a campus project and find a teammate for the evening.", "one evening", "demo_user"),
  card(12, "org_meharry_research", "Meharry Medical Research Network", "research", "Health disparities micro-lab", "Short async reading and a write-up. No patient records.", "2-4 hr/week", "demo_user"),
  card(13, "org_ieee_tsu", "IEEE Student Branch @ TSU", "professional", "Beta: post a yard photo", "Upload one picture on the wall. Open the post and confirm the photo loads from this yard.", "15 min", "demo_user"),
  card(14, "org_ieee_tsu", "IEEE Student Branch @ TSU", "professional", "Beta: release a numbered copy", "On Records, publish a track. The free listen stays open. Price the numbered copy in WeixBucks only. The label reads Bermuda Boyz Records.", "20 min", "demo_user"),
  card(15, "org_ieee_tsu", "IEEE Student Branch @ TSU", "professional", "Beta: close a LogosDecks round", "Load two showcases, tracks or a reading you host. Build the flow meter. The higher score when the set closes wins.", "20 min", "demo_user"),
  card(16, "org_snma_meharry", "SNMA @ Meharry", "professional", "Pipeline mentorship", "Mentor a premed with one async message thread each week.", "1 thread/week", "campus_king"),
  card(17, "org_fisk_finance", "Fisk Investment & Finance Club", "professional", "Mock equity note (educational)", "Write a one-page note from public filings and news. Peer feedback in the club. Educational only. Not a stock recommendation or a brokerage service.", "2 weeks", "demo_user"),
  card(18, "org_tsu_fashion_society", "TSU Fashion Society", "club", "Lookbook shoot", "The campus brand needs models, a shooter assist, and styling hands for a TSU lookbook. List the drop on Yard Sale in WeixBucks.", "1 weekend", "demo_user"),
  card(19, "org_service", "Tiger Community Service Hub", "service", "Saturday STEM tutoring", "Tutor middle-school STEM in Nashville. Two-hour Saturday shifts. Service hours available.", "ongoing", "jane_doe"),
];

function card(id, orgId, orgName, orgType, title, description, durationText, createdBy) {
  return {
    id,
    orgId,
    orgName,
    orgType,
    title,
    description,
    durationText,
    tagsJson: "[]",
    status: "open",
    createdBy,
    createdAt: "2026-10-28T12:00:00.000Z",
  };
}

export function defaultYardConnectFile() {
  return fileURLToPath(new URL("../tmp/yard-connect.json", import.meta.url));
}

function clean(value, max) {
  return String(value || "")
    .replace(/[\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function handleOf(value) {
  const handle = clean(value, 30).toLowerCase();
  return HANDLE_RE.test(handle) ? handle : "";
}

function findCard(id) {
  const opportunityId = Number(id);
  return CARDS.find((item) => item.id === opportunityId);
}

export function createYardConnect({ file } = {}) {
  const interests = [];
  const handles = new Map();

  function load() {
    if (!file) return;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      if (Array.isArray(parsed.interests)) {
        for (const row of parsed.interests.slice(0, MAX_INTERESTS)) {
          const opportunityId = Number(row?.opportunityId);
          const handle = handleOf(row?.handle);
          const pubkey = String(row?.pubkey || "").trim().toLowerCase();
          if (!findCard(opportunityId) || !handle || !/^[0-9a-f]{64}$/.test(pubkey)) continue;
          if (interests.some((item) => item.opportunityId === opportunityId && item.handle === handle)) {
            continue;
          }
          interests.push({
            id: Number.isSafeInteger(Number(row.id)) && Number(row.id) > 0 ? Number(row.id) : interests.length + 1,
            opportunityId,
            handle,
            pubkey,
            message: clean(row.message, 2000),
            skillsSnapshot: clean(row.skillsSnapshot, 500),
            classification: clean(row.classification, 40),
            gpa: clean(row.gpa, 8),
            gpaShared: Boolean(row.gpaShared) && Boolean(clean(row.gpa, 8)),
            status: "pending",
            createdAt: clean(row.createdAt, 40) || new Date().toISOString(),
          });
          if (!handles.has(handle)) handles.set(handle, pubkey);
        }
      }
      for (const [handle, pubkey] of Object.entries(parsed.handles || {})) {
        const key = String(pubkey || "").trim().toLowerCase();
        if (handleOf(handle) && /^[0-9a-f]{64}$/.test(key)) handles.set(handleOf(handle), key);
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
        interests: interests.slice(0, MAX_INTERESTS),
        handles: Object.fromEntries(handles),
      }),
    );
    renameSync(tmp, file);
  }

  function count(opportunityId) {
    return interests.filter((row) => row.opportunityId === opportunityId).length;
  }

  function present(row, revealGpa) {
    const opp = findCard(row.opportunityId);
    return {
      id: row.id,
      opportunityId: row.opportunityId,
      opportunityTitle: opp?.title || "",
      orgName: opp?.orgName || "",
      handle: row.handle,
      displayName: row.handle,
      message: row.message,
      skillsSnapshot: row.skillsSnapshot,
      classification: row.classification,
      gpa: revealGpa && row.gpaShared ? row.gpa : "",
      gpaShared: row.gpaShared,
      status: row.status,
      createdAt: row.createdAt,
      yardCred: 0,
    };
  }

  function publicCard(item, orgType) {
    if (orgType && orgType !== "all" && item.orgType !== orgType) return null;
    return { ...item, interestCount: count(item.id) };
  }

  load();

  return {
    opportunities({ orgId = "", orgType = "" } = {}) {
      const rows = CARDS.map((item) => publicCard(item, orgType)).filter(
        (item) => item && (!orgId || item.orgId === orgId),
      );
      return { ok: true, storage: "yard", opportunities: rows };
    },
    opportunity(id) {
      const item = findCard(id);
      if (!item) throw new HttpError(404, "Opportunity not found.");
      return { ok: true, storage: "yard", opportunity: { ...item, interestCount: count(item.id) } };
    },
    interests(opportunityId) {
      const item = findCard(opportunityId);
      if (!item) throw new HttpError(404, "Opportunity not found.");
      const rows = interests
        .filter((row) => row.opportunityId === item.id)
        .map((row) => present(row, false));
      return { ok: true, storage: "yard", interests: rows };
    },
    mine(pubkey) {
      const key = String(pubkey || "").trim().toLowerCase();
      const rows = interests
        .filter((row) => row.pubkey === key)
        .map((row) => present(row, true));
      return { ok: true, storage: "yard", interests: rows };
    },
    inbox(pubkey) {
      const key = String(pubkey || "").trim().toLowerCase();
      let handle = "";
      for (const [name, owner] of handles) {
        if (owner === key) handle = name;
      }
      const rows = handle
        ? interests
            .filter((row) => findCard(row.opportunityId)?.createdBy === handle)
            .map((row) => present(row, true))
        : [];
      return { ok: true, storage: "yard", interests: rows };
    },
    express(body, pubkey) {
      const key = String(pubkey || "").trim().toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(key)) {
        throw new HttpError(401, "Sign in again to save posts or upload media.");
      }
      const handle = handleOf(body?.handle || body?.authorHandle || body?.author_handle);
      if (!handle) throw new HttpError(400, "Use a valid handle.");
      const owner = handles.get(handle);
      if (owner && owner !== key) {
        throw new HttpError(
          409,
          "This handle belongs to another account. Restore its backup or choose another handle.",
        );
      }
      const item = findCard(body?.opportunityId || body?.opportunity_id);
      if (!item) throw new HttpError(404, "Opportunity not found.");
      const share = Boolean(body?.gpaShared || body?.gpa_shared) && Boolean(clean(body?.gpa, 8));
      const next = {
        message: clean(body?.message, 2000),
        skillsSnapshot: clean(body?.skillsSnapshot || body?.skills_snapshot, 500),
        classification: clean(body?.classification, 40),
        gpa: share ? clean(body?.gpa, 8) : "",
        gpaShared: share,
      };
      const existing = interests.find(
        (row) => row.opportunityId === item.id && row.handle === handle,
      );
      if (!existing) {
        const open = interests.filter((row) => row.handle === handle && OPEN.has(row.status)).length;
        if (open >= MAX_OPEN) {
          throw new HttpError(429, `Interest limit: at most ${MAX_OPEN} open applications.`);
        }
        const today = new Date().toISOString().slice(0, 10);
        const day = interests.filter(
          (row) => row.handle === handle && String(row.createdAt).startsWith(today),
        ).length;
        if (day >= MAX_PER_DAY) {
          throw new HttpError(429, `Daily interest limit (${MAX_PER_DAY}/day) reached.`);
        }
        let id = Date.now();
        while (interests.some((row) => row.id === id)) id += 1;
        interests.unshift({
          id,
          opportunityId: item.id,
          handle,
          pubkey: key,
          ...next,
          status: "pending",
          createdAt: new Date().toISOString(),
        });
        if (interests.length > MAX_INTERESTS) interests.length = MAX_INTERESTS;
      } else {
        Object.assign(existing, next, { status: "pending" });
      }
      handles.set(handle, key);
      flush();
      const saved = interests.find((row) => row.opportunityId === item.id && row.handle === handle);
      return {
        ok: true,
        storage: "yard",
        interest: present(saved, true),
        interestCount: count(item.id),
      };
    },
  };
}
