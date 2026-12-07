import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { createApiHandler } from "../api.mjs";
import { createYardSale } from "../yard-sale.mjs";

const ada = "ab".repeat(32);
const beau = "cd".repeat(32);

function listing(extra = {}) {
  return {
    yardId: "tsu",
    handle: "ada_yard",
    title: "Practice tee",
    description: "A campus shirt",
    price: 40,
    itemType: "merch",
    deliveryHint: "locker",
    ...extra,
  };
}

function proof(method, urlPath, raw, key) {
  const event = finalizeEvent(
    {
      kind: 27235,
      created_at: Math.floor(Date.now() / 1000),
      content: "",
      tags: [
        ["u", `http://127.0.0.1:24442${urlPath}`],
        ["method", method],
        ["payload", createHash("sha256").update(raw).digest("hex")],
      ],
    },
    key,
  );
  return `Nostr ${Buffer.from(JSON.stringify(event)).toString("base64")}`;
}

function call(handler, method, urlPath, body, authorization) {
  const payload = body ? JSON.stringify(body) : "";
  const req = {
    method,
    url: urlPath,
    headers: {
      host: "127.0.0.1:24442",
      origin: "http://127.0.0.1:24442",
      "content-type": "application/json",
      ...(authorization ? { authorization } : {}),
    },
    async *[Symbol.asyncIterator]() {
      if (payload) yield Buffer.from(payload);
    },
  };
  return new Promise((resolve, reject) => {
    const res = {
      writeHead(status) {
        this.status = status;
      },
      setHeader() {},
      end(raw) {
        resolve({ status: this.status, body: raw ? JSON.parse(String(raw)) : null });
      },
    };
    Promise.resolve(handler(req, res)).catch(reject);
  });
}

describe("yard sale handoff", () => {
  test("a practice purchase and delivery note survive a reload", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-sale-"));
    const file = path.join(dir, "sale.json");
    try {
      const sale = createYardSale({ file });
      const listed = sale.create(listing(), ada);
      expect(sale.listings("tsu").listings.map((row) => row.title)).toEqual([
        "Practice tee",
      ]);
      expect(sale.balance("tsu", "ada_yard")).toBe(500);
      expect(() => sale.buy({ listingId: listed.id, handle: "ada_yard" }, ada)).toThrow(
        /own listing/,
      );
      const rich = sale.create(listing({ title: "Big drop", price: 600 }), ada);
      expect(() => sale.buy({ listingId: rich.id, handle: "beau_yard" }, beau)).toThrow(
        /Not enough WeixBucks/,
      );

      const bought = sale.buy({ listingId: listed.id, handle: "beau_yard" }, beau);
      expect(bought.status).toBe("funds_locked");
      expect(bought.platformFee).toBe(2);
      expect(bought.sellerNet).toBe(38);
      expect(sale.listings("tsu").listings.map((row) => row.id)).toEqual([rich.id]);
      expect(sale.balance("tsu", "beau_yard")).toBe(460);
      expect(sale.balance("tsu", "ada_yard")).toBe(500);
      expect(() =>
        sale.deliver(
          { escrowId: bought.escrowId, deliveryRef: "locker 12", handle: "beau_yard" },
          beau,
        ),
      ).toThrow(/seller/);

      const delivered = sale.deliver(
        { escrowId: bought.escrowId, deliveryRef: "locker 12", handle: "ada_yard" },
        ada,
      );
      expect(delivered.status).toBe("delivered");
      expect(() => sale.release({ escrowId: bought.escrowId, handle: "ada_yard" }, ada)).toThrow(
        /buyer/,
      );

      const again = createYardSale({ file });
      expect(again.escrows(ada).escrows[0]).toMatchObject({
        status: "delivered",
        deliveryRef: "locker 12",
        buyerHandle: "beau_yard",
        sellerHandle: "ada_yard",
      });
      expect(again.escrows(beau).escrows[0].deliveryRef).toBe("locker 12");
      const released = again.release({ escrowId: bought.escrowId, handle: "beau_yard" }, beau);
      expect(released).toMatchObject({ status: "released", sellerNet: 38 });
      expect(again.balance("tsu", "ada_yard")).toBe(538);
      expect(again.balance("tsu", "beau_yard")).toBe(460);

      const kept = createYardSale({ file });
      expect(kept.balance("tsu", "ada_yard")).toBe(538);
      expect(kept.escrows(ada).escrows[0].status).toBe("released");
      expect(() => kept.create(listing({ title: "Nope" }), beau)).toThrow(/another account/);

      const mix = kept.create(
        listing({
          title: "Friday mix",
          price: 10,
          itemType: "mix",
          fulfillmentMode: "instant",
        }),
        ada,
      );
      const settled = kept.buy({ listingId: mix.id, handle: "beau_yard" }, beau);
      expect(settled).toMatchObject({
        fulfillmentMode: "instant",
        status: "released",
        sellerNet: 10,
      });
      expect(kept.listings("tsu").listings.some((row) => row.id === mix.id)).toBe(false);
      expect(kept.balance("tsu", "beau_yard")).toBe(450);
      expect(kept.balance("tsu", "ada_yard")).toBe(548);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("two signed browsers keep the handoff after a restart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-sale-http-"));
    const file = path.join(dir, "sale.json");
    const adaKey = generateSecretKey();
    const beauKey = generateSecretKey();
    try {
      const handler = createApiHandler({ YARD_SALE_FILE: file }, { development: true });
      const body = listing();
      const raw = JSON.stringify(body);
      const raised = await call(
        handler,
        "POST",
        "/api/yards/sale",
        body,
        proof("POST", "/api/yards/sale", raw, adaKey),
      );
      expect(raised.status).toBe(200);
      expect(raised.body.storage).toBe("yard");
      expect(raised.body.id).toBeGreaterThan(0);

      const board = await call(handler, "GET", "/api/yards/sale?yard=tsu");
      expect(board.body.listings.map((row) => row.title)).toEqual(["Practice tee"]);
      expect(board.body.passes).toEqual([]);

      const buyBody = { listingId: raised.body.id, handle: "beau_yard" };
      const buyRaw = JSON.stringify(buyBody);
      const bought = await call(
        handler,
        "POST",
        "/api/yards/sale/buy",
        buyBody,
        proof("POST", "/api/yards/sale/buy", buyRaw, beauKey),
      );
      expect(bought.status).toBe(200);
      expect(bought.body).toMatchObject({
        storage: "yard",
        status: "funds_locked",
        sellerNet: 38,
        fulfillmentMode: "escrow",
      });

      const after = await call(handler, "GET", "/api/yards/sale?yard=tsu");
      expect(after.body.listings).toEqual([]);

      const escrowPath = "/api/yards/sale/escrows";
      const adaEscrow = await call(
        handler,
        "GET",
        escrowPath,
        undefined,
        proof("GET", escrowPath, "", adaKey),
      );
      expect(adaEscrow.body.escrows[0]).toMatchObject({
        status: "funds_locked",
        buyerHandle: "beau_yard",
        sellerHandle: "ada_yard",
        listingTitle: "Practice tee",
      });

      const deliverBody = {
        escrowId: bought.body.escrowId,
        deliveryRef: "locker 12",
        handle: "ada_yard",
      };
      const deliverRaw = JSON.stringify(deliverBody);
      const delivered = await call(
        handler,
        "POST",
        "/api/yards/sale/deliver",
        deliverBody,
        proof("POST", "/api/yards/sale/deliver", deliverRaw, adaKey),
      );
      expect(delivered.body).toMatchObject({ status: "delivered", deliveryRef: "locker 12" });

      const restarted = createApiHandler({ YARD_SALE_FILE: file }, { development: true });
      const seen = await call(
        restarted,
        "GET",
        escrowPath,
        undefined,
        proof("GET", escrowPath, "", beauKey),
      );
      expect(seen.body.escrows[0]).toMatchObject({
        status: "delivered",
        deliveryRef: "locker 12",
      });

      const releaseBody = { escrowId: bought.body.escrowId, handle: "beau_yard" };
      const releaseRaw = JSON.stringify(releaseBody);
      const released = await call(
        restarted,
        "POST",
        "/api/yards/sale/release",
        releaseBody,
        proof("POST", "/api/yards/sale/release", releaseRaw, beauKey),
      );
      expect(released.body).toMatchObject({ status: "released", sellerNet: 38 });

      const finalHandler = createApiHandler({ YARD_SALE_FILE: file }, { development: true });
      const finalSeen = await call(
        finalHandler,
        "GET",
        escrowPath,
        undefined,
        proof("GET", escrowPath, "", adaKey),
      );
      expect(finalSeen.body.escrows[0].status).toBe("released");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
