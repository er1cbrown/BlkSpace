/**
 * Shared Yard Sale handoff for the dev server when Turso is not configured.
 * Practice WeixBucks pay for every item: a ready-now sale settles, a made-to-order
 * sale locks until delivery, and a passed copy uses the same purse.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "./http.mjs";

const PURSE = 500;
const MAX_LISTINGS = 200;
const MAX_ESCROWS = 200;
const MAX_COPIES = 400;
const MAX_LEDGER = 2000;
const READY_NOW = new Set([
  "mix",
  "logos-deck",
  "theme",
  "media",
  "ticket",
  "service",
]);
const YARD_RE = /^[a-z0-9-]{2,40}$/;
const HANDLE_RE = /^[a-z0-9_-]{3,30}$/;
const KEY_RE = /^[0-9a-f]{64}$/;

export function defaultYardSaleFile() {
  return fileURLToPath(new URL("../tmp/yard-sale.json", import.meta.url));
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

function requiredText(value, label, max) {
  const out = String(value ?? "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim();
  if (!out) throw new HttpError(400, `${label} is required.`);
  if (out.length > max) throw new HttpError(400, `${label} is too long.`);
  return out;
}

function optionalRef(value) {
  const out = String(value ?? "").trim();
  if (!out) return "";
  if (out.length > 200) throw new HttpError(400, "That reference is too long.");
  if (/[\u0000-\u001f]/.test(out)) {
    throw new HttpError(400, "That reference is not valid.");
  }
  return out;
}

function priceOf(value) {
  const price = Number(value);
  if (!Number.isInteger(price) || price < 1 || price > 100000) {
    throw new HttpError(
      400,
      "Price must be a whole WeixBucks amount from 1 to 100000.",
    );
  }
  return price;
}

function splitFee(price) {
  const platformFee = Math.floor((price * 5) / 100);
  return { platformFee, sellerNet: price - platformFee };
}

function fulfillmentOf(itemType, requested) {
  if (requested === "instant") return "instant";
  if (requested === "escrow") return "escrow";
  return READY_NOW.has(itemType) ? "instant" : "escrow";
}

function assertWbPrice(body) {
  const raw = body?.priceSymbol ?? body?.currency ?? body?.symbol ?? body?.book;
  if (raw == null || String(raw).trim() === "") return;
  const symbol = String(raw).trim().toUpperCase();
  if (symbol === "WB" || symbol === "WEIXBUCKS") return;
  throw new HttpError(400, "Listings are priced in WeixBucks.");
}

function rowId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}

export function createYardSale({ file } = {}) {
  const listings = [];
  const escrows = [];
  const copies = [];
  const ledger = [];
  const handles = new Map();
  let nextListingId = 1;
  let nextEscrowId = 1;
  let nextLedgerId = 1;

  function load() {
    if (!file) return;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      for (const row of (Array.isArray(parsed.listings) ? parsed.listings : []).slice(0, MAX_LISTINGS)) {
        const id = rowId(row?.id);
        const sellerHandle = handleOfSafe(row?.sellerHandle);
        const sellerPubkey = String(row?.sellerPubkey || "").trim().toLowerCase();
        const price = Number(row?.price);
        const yard = String(row?.yardId || "").trim().toLowerCase();
        if (!id || !sellerHandle || !KEY_RE.test(sellerPubkey) || !YARD_RE.test(yard)) continue;
        if (!Number.isInteger(price) || price < 1 || price > 100000) continue;
        if (listings.some((item) => item.id === id)) continue;
        listings.push({
          id,
          yardId: yard,
          sellerHandle,
          sellerPubkey,
          title: requiredTextSafe(row.title, 120) || "Listing",
          description: String(row.description || "").slice(0, 2000),
          price,
          itemType: String(row.itemType || "item").slice(0, 40) || "item",
          itemRef: String(row.itemRef || "").slice(0, 200),
          deliveryHint: String(row.deliveryHint || "").slice(0, 200),
          isNft: row.isNft === true && String(row.itemType || "") !== "mix",
          fulfillmentMode: row.fulfillmentMode === "instant" ? "instant" : "escrow",
          soldTo: handleOfSafe(row.soldTo),
          createdAt: stamp(row.createdAt),
        });
        if (!handles.has(sellerHandle)) handles.set(sellerHandle, sellerPubkey);
      }
      for (const row of (Array.isArray(parsed.escrows) ? parsed.escrows : []).slice(0, MAX_ESCROWS)) {
        const id = rowId(row?.id);
        const listingId = rowId(row?.listingId);
        const buyerHandle = handleOfSafe(row?.buyerHandle);
        const sellerHandle = handleOfSafe(row?.sellerHandle);
        const buyerPubkey = String(row?.buyerPubkey || "").trim().toLowerCase();
        const sellerPubkey = String(row?.sellerPubkey || "").trim().toLowerCase();
        const yard = String(row?.yardId || "").trim().toLowerCase();
        const amount = Number(row?.amount);
        const status = String(row?.status || "");
        if (
          !id ||
          !listingId ||
          !buyerHandle ||
          !sellerHandle ||
          !KEY_RE.test(buyerPubkey) ||
          !KEY_RE.test(sellerPubkey) ||
          !YARD_RE.test(yard) ||
          !Number.isInteger(amount) ||
          !["funds_locked", "delivered", "released"].includes(status)
        ) {
          continue;
        }
        if (escrows.some((item) => item.id === id)) continue;
        escrows.push({
          id,
          listingId,
          yardId: yard,
          buyerHandle,
          sellerHandle,
          buyerPubkey,
          sellerPubkey,
          amount,
          platformFee: Number.isInteger(Number(row.platformFee)) ? Number(row.platformFee) : 0,
          sellerNet: Number.isInteger(Number(row.sellerNet)) ? Number(row.sellerNet) : amount,
          status,
          deliveryRef: String(row.deliveryRef || "").slice(0, 200),
          title: requiredTextSafe(row.title, 120) || "Listing",
          itemType: String(row.itemType || "item").slice(0, 40) || "item",
          createdAt: stamp(row.createdAt),
          updatedAt: stamp(row.updatedAt),
        });
      }
      for (const row of (Array.isArray(parsed.copies) ? parsed.copies : []).slice(0, MAX_COPIES)) {
        const listingId = rowId(row?.listingId);
        const holder = handleOfSafe(row?.holder);
        const holderPubkey = String(row?.holderPubkey || "").trim().toLowerCase();
        const yard = String(row?.yardId || "").trim().toLowerCase();
        const ask = Number(row?.askWb);
        const copyNumber = rowId(row?.copyNumber);
        if (!listingId || !holder || !KEY_RE.test(holderPubkey) || !YARD_RE.test(yard)) continue;
        if (!Number.isInteger(ask) || ask < 0 || ask > 100000) continue;
        if (copies.some((item) => item.listingId === listingId && item.holder === holder)) continue;
        copies.push({
          listingId,
          yardId: yard,
          holder,
          holderPubkey,
          copyNumber: copyNumber || 1,
          askWb: ask,
          itemRef: String(row.itemRef || "").slice(0, 200),
          title: requiredTextSafe(row.title, 120) || "Listing",
          createdAt: stamp(row.createdAt),
        });
      }
      for (const row of (Array.isArray(parsed.ledger) ? parsed.ledger : []).slice(0, MAX_LEDGER)) {
        const id = rowId(row?.id);
        const handle = handleOfSafe(row?.handle);
        const yard = String(row?.yardId || row?.yard || "").trim().toLowerCase();
        const amount = Number(row?.amount);
        const ref = String(row?.ref || "").slice(0, 80);
        if (!id || !handle || !YARD_RE.test(yard) || !Number.isInteger(amount) || !ref) continue;
        if (ledger.some((item) => item.ref === ref || item.id === id)) continue;
        ledger.push({
          id,
          yard,
          handle,
          amount,
          reason: String(row.reason || "").slice(0, 160),
          ref,
          createdAt: stamp(row.createdAt),
        });
      }
      for (const [handle, pubkey] of Object.entries(parsed.handles || {})) {
        const name = handleOfSafe(handle);
        const key = String(pubkey || "").trim().toLowerCase();
        if (name && KEY_RE.test(key)) handles.set(name, key);
      }
      nextListingId = bump(parsed.nextListingId, listings);
      nextEscrowId = bump(parsed.nextEscrowId, escrows);
      nextLedgerId = bump(parsed.nextLedgerId, ledger);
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
        listings: listings.slice(0, MAX_LISTINGS),
        escrows: escrows.slice(0, MAX_ESCROWS),
        copies: copies.slice(0, MAX_COPIES),
        ledger: ledger.slice(0, MAX_LEDGER),
        handles: Object.fromEntries(handles),
        nextListingId,
        nextEscrowId,
        nextLedgerId,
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

  function grantPurse(yard, handle) {
    const ref = `purse:${yard}:${handle}`;
    if (ledger.some((row) => row.ref === ref)) return false;
    pushLedger({
      yard,
      handle,
      amount: PURSE,
      reason: "Practice purse",
      ref,
    });
    return true;
  }

  function pushLedger(entry) {
    if (ledger.length >= MAX_LEDGER) {
      throw new HttpError(429, "The practice ledger is full.");
    }
    ledger.push({
      id: nextLedgerId++,
      createdAt: new Date().toISOString(),
      ...entry,
    });
  }

  function balanceOf(yard, handle) {
    return ledger
      .filter((row) => row.yard === yard && row.handle === handle)
      .reduce((sum, row) => sum + row.amount, 0);
  }

  function listingById(id) {
    return listings.find((row) => row.id === id);
  }

  function escrowById(id) {
    const row = escrows.find((item) => item.id === id);
    if (!row) throw new HttpError(404, "Escrow not found.");
    return row;
  }

  function mapListing(row) {
    return {
      id: row.id,
      sellerHandle: row.sellerHandle,
      itemType: row.itemType,
      itemRef: row.itemRef || null,
      price: row.price,
      title: row.title,
      description: row.description || "",
      isNft: row.isNft === true,
      townTag: row.yardId,
      fulfillmentMode: row.fulfillmentMode,
      deliveryHint: row.deliveryHint || null,
      soldTo: row.soldTo || null,
      createdAt: row.createdAt,
    };
  }

  function mapEscrow(row) {
    return {
      id: row.id,
      listingId: row.listingId,
      buyerHandle: row.buyerHandle,
      sellerHandle: row.sellerHandle,
      amount: row.amount,
      platformFee: row.platformFee,
      orgFee: 0,
      sellerNet: row.sellerNet,
      status: row.status,
      deliveryRef: row.deliveryRef || "",
      listingTitle: row.title,
      itemType: row.itemType || "item",
      townTag: row.yardId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  function mapPass(row) {
    return {
      listingId: row.listingId,
      holder: row.holder,
      copyNumber: row.copyNumber,
      askWb: row.askWb,
      itemRef: row.itemRef || "",
      title: row.title,
      yardId: row.yardId,
    };
  }

  function recordCopy(listing, holder, holderKey) {
    if (copies.some((row) => row.listingId === listing.id && row.holder === holder)) return;
    if (copies.length >= MAX_COPIES) return;
    copies.push({
      listingId: listing.id,
      yardId: listing.yardId,
      holder,
      holderPubkey: holderKey,
      copyNumber: copies.filter((row) => row.listingId === listing.id).length + 1,
      askWb: 0,
      itemRef: listing.itemRef || "",
      title: listing.title,
      createdAt: new Date().toISOString(),
    });
  }

  load();

  return {
    listings(id) {
      const yard = id ? yardId(id) : "";
      const open = listings
        .filter((row) => !row.soldTo && (!yard || row.yardId === yard))
        .slice()
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : b.id - a.id));
      return {
        ok: true,
        storage: "yard",
        listings: open.map(mapListing),
        passes: copies
          .filter((row) => row.askWb > 0 && (!yard || row.yardId === yard))
          .slice()
          .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
          .map(mapPass),
      };
    },
    create(body, pubkey) {
      assertWbPrice(body);
      const yard = yardId(body?.yardId || body?.townTag || body?.town_tag);
      const title = requiredText(body?.title, "Title", 120);
      const description = String(body?.description || "")
        .replace(/[\u0000-\u001f]/g, "")
        .trim()
        .slice(0, 2000);
      const price = priceOf(body?.price);
      const itemType = String(body?.itemType || body?.item_type || "item").slice(0, 40) || "item";
      const itemRef = optionalRef(body?.itemRef || body?.item_ref);
      const deliveryHint = optionalRef(body?.deliveryHint || body?.delivery_hint);
      const requested = String(body?.fulfillmentMode || body?.fulfillment_mode || "");
      const fulfillmentMode = fulfillmentOf(itemType, requested);
      const isNft = body?.isNft === true && itemType !== "mix";
      if (listings.length >= MAX_LISTINGS) {
        throw new HttpError(429, "The yard sale board is full.");
      }
      const who = actor(body, pubkey);
      grantPurse(yard, who.handle);
      const row = {
        id: nextListingId++,
        yardId: yard,
        sellerHandle: who.handle,
        sellerPubkey: who.key,
        title,
        description,
        price,
        itemType,
        itemRef,
        deliveryHint,
        isNft,
        fulfillmentMode,
        soldTo: "",
        createdAt: new Date().toISOString(),
      };
      listings.push(row);
      flush();
      return { ok: true, storage: "yard", id: row.id };
    },
    buy(body, pubkey) {
      const listing = listingById(rowId(body?.listingId || body?.id));
      if (!listing || listing.soldTo) throw new HttpError(404, "Listing not found.");
      const who = actor(body, pubkey);
      if (listing.sellerHandle === who.handle) {
        throw new HttpError(400, "You cannot buy your own listing.");
      }
      grantPurse(listing.yardId, who.handle);
      if (balanceOf(listing.yardId, who.handle) < listing.price) {
        throw new HttpError(400, "Not enough WeixBucks in this yard.");
      }
      const { platformFee, sellerNet } = splitFee(listing.price);
      const now = new Date().toISOString();
      listing.soldTo = who.handle;
      if (listing.fulfillmentMode === "instant") {
        pushLedger({
          yard: listing.yardId,
          handle: who.handle,
          amount: -listing.price,
          reason: `Yard Sale: ${listing.title}`,
          ref: `sale:${listing.id}`,
        });
        grantPurse(listing.yardId, listing.sellerHandle);
        pushLedger({
          yard: listing.yardId,
          handle: listing.sellerHandle,
          amount: sellerNet,
          reason: `Yard Sale release: ${listing.title}`,
          ref: `sale-net:${listing.id}`,
        });
        recordCopy(listing, who.handle, who.key);
        flush();
        return {
          ok: true,
          storage: "yard",
          listingId: listing.id,
          status: "released",
          fulfillmentMode: "instant",
          amount: listing.price,
          platformFee,
          sellerNet,
          title: listing.title,
          deliveryHint: listing.deliveryHint || "",
        };
      }
      if (escrows.length >= MAX_ESCROWS) {
        listing.soldTo = "";
        throw new HttpError(429, "Too many handoffs on this yard.");
      }
      const escrow = {
        id: nextEscrowId++,
        listingId: listing.id,
        yardId: listing.yardId,
        buyerHandle: who.handle,
        sellerHandle: listing.sellerHandle,
        buyerPubkey: who.key,
        sellerPubkey: listing.sellerPubkey,
        amount: listing.price,
        platformFee,
        sellerNet,
        status: "funds_locked",
        deliveryRef: "",
        title: listing.title,
        itemType: listing.itemType,
        createdAt: now,
        updatedAt: now,
      };
      escrows.push(escrow);
      pushLedger({
        yard: listing.yardId,
        handle: who.handle,
        amount: -listing.price,
        reason: `Yard Sale: ${listing.title}`,
        ref: `escrow:${escrow.id}`,
      });
      flush();
      return {
        ok: true,
        storage: "yard",
        escrowId: escrow.id,
        listingId: listing.id,
        status: "funds_locked",
        fulfillmentMode: "escrow",
        amount: listing.price,
        platformFee,
        sellerNet,
        title: listing.title,
      };
    },
    deliver(body, pubkey) {
      const row = escrowById(rowId(body?.escrowId || body?.id));
      const who = actor(body, pubkey);
      if (row.sellerHandle !== who.handle || row.sellerPubkey !== who.key) {
        throw new HttpError(403, "Only the seller can mark this delivered.");
      }
      if (row.status !== "funds_locked") {
        throw new HttpError(400, "This sale is not waiting on delivery.");
      }
      row.deliveryRef = requiredText(
        body?.deliveryRef || body?.delivery_ref,
        "Delivery reference",
        200,
      );
      row.status = "delivered";
      row.updatedAt = new Date().toISOString();
      flush();
      return {
        ok: true,
        storage: "yard",
        escrowId: row.id,
        status: "delivered",
        deliveryRef: row.deliveryRef,
      };
    },
    release(body, pubkey) {
      const row = escrowById(rowId(body?.escrowId || body?.id));
      const who = actor(body, pubkey);
      if (row.buyerHandle !== who.handle || row.buyerPubkey !== who.key) {
        throw new HttpError(403, "Only the buyer can release payment.");
      }
      if (row.status !== "delivered") {
        throw new HttpError(400, "Wait until the seller marks it delivered.");
      }
      grantPurse(row.yardId, row.sellerHandle);
      pushLedger({
        yard: row.yardId,
        handle: row.sellerHandle,
        amount: row.sellerNet,
        reason: `Yard Sale release: ${row.title}`,
        ref: `release:${row.id}`,
      });
      row.status = "released";
      row.updatedAt = new Date().toISOString();
      const listing = listingById(row.listingId);
      recordCopy(
        listing || {
          id: row.listingId,
          yardId: row.yardId,
          itemRef: "",
          title: row.title,
        },
        row.buyerHandle,
        row.buyerPubkey,
      );
      flush();
      return {
        ok: true,
        storage: "yard",
        escrowId: row.id,
        status: "released",
        sellerNet: row.sellerNet,
      };
    },
    escrows(pubkey) {
      const key = String(pubkey || "").trim().toLowerCase();
      const mine = escrows
        .filter((row) => row.buyerPubkey === key || row.sellerPubkey === key)
        .slice()
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
      return { ok: true, storage: "yard", escrows: mine.map(mapEscrow) };
    },
    balance(yard, handle) {
      return balanceOf(yardId(yard), handleOf(handle));
    },
    wb(pubkey, yardRaw, handleRaw) {
      const yard = yardId(yardRaw);
      const key = String(pubkey || "").trim().toLowerCase();
      if (!KEY_RE.test(key)) {
        throw new HttpError(401, "Sign in again to save posts or upload media.");
      }
      const handle = handleOf(handleRaw);
      const owner = handles.get(handle);
      if (owner && owner !== key) {
        throw new HttpError(
          409,
          "This handle belongs to another account. Restore its backup or choose another handle.",
        );
      }
      const locked = !owner;
      if (locked) handles.set(handle, key);
      const granted = grantPurse(yard, handle);
      if (locked || granted) flush();
      return {
        ok: true,
        storage: "yard",
        yardId: yard,
        handle,
        balance: balanceOf(yard, handle),
      };
    },
    copies(pubkey) {
      const key = String(pubkey || "").trim().toLowerCase();
      const mine = copies
        .filter((row) => row.holderPubkey === key)
        .slice()
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      return { ok: true, storage: "yard", copies: mine.map(mapPass) };
    },
    offerPass(body, pubkey) {
      const price = priceOf(body?.price);
      const listingId = rowId(body?.listingId || body?.id);
      const who = actor(body, pubkey);
      const copy = copies.find(
        (row) => row.listingId === listingId && row.holder === who.handle && row.holderPubkey === who.key,
      );
      if (!copy) throw new HttpError(404, "You do not hold a copy to pass.");
      copy.askWb = price;
      flush();
      return {
        ok: true,
        storage: "yard",
        listingId,
        askWb: price,
        copyNumber: copy.copyNumber,
        holderPaid: false,
      };
    },
    buyPass(body, pubkey) {
      const holder = handleOf(body?.holder);
      const listingId = rowId(body?.listingId || body?.id);
      const who = actor(body, pubkey);
      if (holder === who.handle) throw new HttpError(400, "You already hold this copy.");
      const copy = copies.find((row) => row.listingId === listingId && row.holder === holder && row.askWb > 0);
      if (!copy) throw new HttpError(404, "That copy is not being passed.");
      if (copies.some((row) => row.listingId === listingId && row.holder === who.handle)) {
        throw new HttpError(400, "You already hold a copy of this edition.");
      }
      const listing = listingById(listingId);
      if (!listing) throw new HttpError(404, "Listing not found.");
      grantPurse(listing.yardId, who.handle);
      if (balanceOf(listing.yardId, who.handle) < copy.askWb) {
        throw new HttpError(400, "Not enough WeixBucks in this yard.");
      }
      const { platformFee, sellerNet } = splitFee(copy.askWb);
      const amount = copy.askWb;
      grantPurse(listing.yardId, listing.sellerHandle);
      const stampId = nextLedgerId;
      pushLedger({
        yard: listing.yardId,
        handle: who.handle,
        amount: -amount,
        reason: `Yard Sale pass: ${listing.title}`,
        ref: `pass:${listingId}:${stampId}`,
      });
      pushLedger({
        yard: listing.yardId,
        handle: listing.sellerHandle,
        amount: sellerNet,
        reason: `Yard Sale release: ${listing.title}`,
        ref: `pass-net:${listingId}:${stampId}`,
      });
      copy.holder = who.handle;
      copy.holderPubkey = who.key;
      copy.askWb = 0;
      flush();
      return {
        ok: true,
        storage: "yard",
        listingId,
        status: "released",
        fulfillmentMode: "instant",
        passed: true,
        holderPaid: false,
        amount,
        platformFee,
        sellerNet,
        copyNumber: copy.copyNumber,
        title: listing.title,
      };
    },
  };
}

function handleOfSafe(value) {
  const handle = String(value || "")
    .trim()
    .toLowerCase();
  return HANDLE_RE.test(handle) ? handle : "";
}

function requiredTextSafe(value, max) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim()
    .slice(0, max);
}

function stamp(value) {
  const time = Date.parse(String(value || ""));
  if (Number.isNaN(time)) return new Date().toISOString();
  return new Date(time).toISOString();
}

function bump(stored, rows) {
  const next = Number(stored);
  const fromRows = rows.reduce((max, row) => Math.max(max, row.id), 0) + 1;
  return Number.isSafeInteger(next) && next > fromRows - 1 ? Math.max(next, fromRows) : fromRows;
}
