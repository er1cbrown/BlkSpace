/**
 * Shared dollar menu for the dev server when Turso is not configured.
 * The three prices stay on the menu. The buyer pays on the seller's https link.
 * This file does not charge a card and does not price anything in BKSPC.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "./http.mjs";

const MAX_ROWS = 400;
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

const OFFERS = [
  {
    id: "photo-set",
    title: "Photo set",
    dollars: 50,
    delivers: "8 edited photos",
    due: "3 days after the shoot",
  },
  {
    id: "org-setup",
    title: "Org setup",
    dollars: 125,
    delivers: "Hub page, one flyer, one event posted",
    due: "5 days after payment",
  },
  {
    id: "club-night",
    title: "Club night",
    dollars: 200,
    delivers: "The night posted, the going list, 15 photos",
    due: "Photos the next day",
  },
];

export function defaultYardCashFile() {
  return fileURLToPath(new URL("../tmp/yard-cash.json", import.meta.url));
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

function noteOf(value) {
  const text = String(value ?? "").replace(/[\u0000-\u001f]/g, "").trim();
  if (text.length > 280) throw new HttpError(400, "That note is too long.");
  if (text && looksLikePhi(text)) {
    throw new HttpError(
      400,
      "Message blocked: looks like clinical or patient information. Use the hospital system.",
    );
  }
  return text;
}

function paymentUrlOf(value) {
  const url = String(value || "").trim();
  if (!url) throw new HttpError(400, "Add the payment link first.");
  if (url.length > 500 || !/^https:\/\//i.test(url)) {
    throw new HttpError(400, "Use an https payment link.");
  }
  return url;
}

function offerOf(value) {
  const id = String(value || "").trim().toLowerCase();
  const offer = OFFERS.find((row) => row.id === id);
  if (!offer) throw new HttpError(400, "That offer is not on this menu.");
  return offer;
}

function assertMenuPrice(body, offer) {
  const raw = body?.currency || body?.priceSymbol || body?.symbol || body?.book;
  if (raw != null && String(raw).trim() && String(raw).trim().toUpperCase() !== "USD") {
    throw new HttpError(400, "This menu is priced in dollars.");
  }
  if (body?.dollars == null || body.dollars === "") return;
  const dollars = Number(body.dollars);
  if (!Number.isInteger(dollars) || (offer && dollars !== offer.dollars) || (!offer && !OFFERS.some((row) => row.dollars === dollars))) {
    throw new HttpError(400, "The price stays on the menu.");
  }
}

function stamp(value) {
  const time = Date.parse(String(value || ""));
  if (Number.isNaN(time)) return "";
  return new Date(time).toISOString();
}

export function createYardCash({ file } = {}) {
  const stands = [];
  const orders = [];
  const handles = new Map();
  let seq = 0;

  function load() {
    if (!file) return;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      for (const row of (Array.isArray(parsed.stands) ? parsed.stands : []).slice(0, MAX_ROWS)) {
        const handle = handleOfSafe(row?.handle);
        const pubkey = String(row?.pubkey || "").trim().toLowerCase();
        const paymentUrl = String(row?.paymentUrl || "").trim();
        const note = String(row?.note || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 280);
        const openedAt = stamp(row?.openedAt);
        if (!handle || !KEY_RE.test(pubkey) || !/^https:\/\//i.test(paymentUrl) || !openedAt) continue;
        if (looksLikePhi(note)) continue;
        if (stands.some((item) => item.handle === handle)) continue;
        stands.push({ handle, pubkey, paymentUrl, note, openedAt });
        if (!handles.has(handle)) handles.set(handle, pubkey);
      }
      for (const row of (Array.isArray(parsed.orders) ? parsed.orders : []).slice(0, MAX_ROWS)) {
        const id = String(row?.id || "");
        const offer = OFFERS.find((item) => item.id === String(row?.offer || ""));
        const buyer = handleOfSafe(row?.buyer);
        const seller = handleOfSafe(row?.seller);
        const pubkey = String(row?.pubkey || "").trim().toLowerCase();
        const status = String(row?.status || "");
        const askedAt = stamp(row?.askedAt);
        if (!/^ord_\d+$/.test(id) || !offer || !buyer || !seller || !KEY_RE.test(pubkey) || !askedAt) continue;
        if (!["asked", "paid", "delivered", "cancelled"].includes(status)) continue;
        if (orders.some((item) => item.id === id)) continue;
        orders.push({
          id,
          offer: offer.id,
          dollars: offer.dollars,
          buyer,
          seller,
          pubkey,
          status,
          askedAt,
          paidAt: stamp(row?.paidAt),
          deliveredAt: stamp(row?.deliveredAt),
        });
        const n = Number(id.slice(4));
        if (n > seq) seq = n;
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
        stands: stands.slice(0, MAX_ROWS),
        orders: orders.slice(0, MAX_ROWS),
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

  function presentStand(row) {
    return {
      handle: row.handle,
      paymentUrl: row.paymentUrl,
      note: row.note,
      openedAt: row.openedAt,
    };
  }

  function presentOrder(row) {
    const offer = OFFERS.find((item) => item.id === row.offer);
    return {
      id: row.id,
      offer: row.offer,
      title: offer ? offer.title : "",
      dollars: row.dollars,
      buyer: row.buyer,
      seller: row.seller,
      status: row.status,
      askedAt: row.askedAt,
      paidAt: row.paidAt || "",
      deliveredAt: row.deliveredAt || "",
    };
  }

  function openStand(body, pubkey) {
    assertMenuPrice(body, null);
    const paymentUrl = paymentUrlOf(body?.paymentUrl);
    const hasNote = Object.prototype.hasOwnProperty.call(body || {}, "note");
    const note = hasNote ? noteOf(body.note) : null;
    const who = actor(body, pubkey);
    const index = stands.findIndex((row) => row.handle === who.handle);
    if (index >= 0) {
      stands[index] = {
        ...stands[index],
        paymentUrl,
        note: note == null ? stands[index].note : note,
      };
    } else {
      if (stands.length >= MAX_ROWS) throw new HttpError(429, "The stands are full.");
      stands.push({
        handle: who.handle,
        pubkey: who.key,
        paymentUrl,
        note: note || "",
        openedAt: new Date().toISOString(),
      });
    }
    flush();
    return { stand: presentStand(stands.find((row) => row.handle === who.handle)), order: null };
  }

  function ask(body, pubkey) {
    const offer = offerOf(body?.offer);
    assertMenuPrice(body, offer);
    const seller = handleOf(body?.seller);
    const who = actor(body, pubkey);
    if (who.handle === seller) {
      throw new HttpError(400, "Ask another stand for this offer.");
    }
    if (!stands.some((row) => row.handle === seller)) {
      throw new HttpError(404, "That stand is not open.");
    }
    if (orders.some((row) => row.buyer === who.handle && row.seller === seller && row.offer === offer.id && row.status === "asked")) {
      throw new HttpError(409, "You already asked for that offer.");
    }
    if (orders.length >= MAX_ROWS) throw new HttpError(429, "The order list is full.");
    seq += 1;
    const row = {
      id: `ord_${seq}`,
      offer: offer.id,
      dollars: offer.dollars,
      buyer: who.handle,
      seller,
      pubkey: who.key,
      status: "asked",
      askedAt: new Date().toISOString(),
      paidAt: "",
      deliveredAt: "",
    };
    orders.push(row);
    flush();
    return { stand: null, order: presentOrder(row) };
  }

  function findOrder(body) {
    const id = String(body?.orderId || body?.id || "");
    const row = orders.find((item) => item.id === id);
    if (!row) throw new HttpError(404, "That order is not on the yard.");
    return row;
  }

  function markPaid(body, pubkey) {
    const who = actor(body, pubkey);
    const row = findOrder(body);
    if (row.seller !== who.handle) {
      throw new HttpError(403, "The seller confirms the dollars.");
    }
    if (row.status !== "asked") {
      throw new HttpError(400, "That order is no longer waiting on payment.");
    }
    row.status = "paid";
    row.paidAt = new Date().toISOString();
    flush();
    return { stand: null, order: presentOrder(row) };
  }

  function markDelivered(body, pubkey) {
    const who = actor(body, pubkey);
    const row = findOrder(body);
    if (row.seller !== who.handle) {
      throw new HttpError(403, "The seller confirms the delivery.");
    }
    if (row.status !== "paid") {
      throw new HttpError(400, "Confirm the payment before delivery.");
    }
    row.status = "delivered";
    row.deliveredAt = new Date().toISOString();
    flush();
    return { stand: null, order: presentOrder(row) };
  }

  function cancel(body, pubkey) {
    const who = actor(body, pubkey);
    const row = findOrder(body);
    if (row.buyer !== who.handle && row.seller !== who.handle) {
      throw new HttpError(403, "The buyer or the seller can cancel that ask.");
    }
    if (row.status !== "asked") {
      throw new HttpError(400, "That order is no longer an open ask.");
    }
    row.status = "cancelled";
    flush();
    return { stand: null, order: presentOrder(row) };
  }

  load();

  return {
    list() {
      return {
        ok: true,
        storage: "yard",
        offers: OFFERS,
        stands: stands
          .slice()
          .sort((a, b) => (a.openedAt < b.openedAt ? 1 : -1))
          .map(presentStand),
        orders: orders
          .slice()
          .sort((a, b) => (a.askedAt < b.askedAt ? 1 : -1))
          .map(presentOrder),
      };
    },
    save(body, pubkey) {
      const action = String(body?.action || "").trim().toLowerCase();
      const done =
        action === "open"
          ? openStand(body, pubkey)
          : action === "ask"
            ? ask(body, pubkey)
            : action === "paid"
              ? markPaid(body, pubkey)
              : action === "delivered"
                ? markDelivered(body, pubkey)
                : action === "cancel"
                  ? cancel(body, pubkey)
                  : null;
      if (!done) throw new HttpError(400, "That action is not on this menu.");
      return { ok: true, storage: "yard", ...done };
    },
  };
}
