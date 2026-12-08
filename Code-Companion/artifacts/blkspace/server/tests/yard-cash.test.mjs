import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { createApiHandler } from "../api.mjs";
import { createYardCash } from "../yard-cash.mjs";

const ada = "ab".repeat(32);
const beau = "cd".repeat(32);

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

describe("yard cash", () => {
  test("the menu keeps its three dollar prices", () => {
    const menu = createYardCash();
    expect(menu.list().offers.map((row) => [row.id, row.dollars])).toEqual([
      ["photo-set", 50],
      ["org-setup", 125],
      ["club-night", 200],
    ]);
    expect(() =>
      menu.save(
        { action: "open", handle: "ada_yard", paymentUrl: "https://pay.example/ada", currency: "BKSPC" },
        ada,
      ),
    ).toThrow(/dollars/);
    expect(() =>
      menu.save(
        { action: "open", handle: "ada_yard", paymentUrl: "data:text/plain,nope" },
        ada,
      ),
    ).toThrow(/https payment/);
    const opened = menu.save(
      {
        action: "open",
        handle: "ada_yard",
        paymentUrl: "https://pay.example/ada",
        note: "Shoots on Thursday.",
      },
      ada,
    );
    expect(opened.stand.paymentUrl).toBe("https://pay.example/ada");
    expect(opened.stand.pubkey).toBeUndefined();
    const again = menu.save(
      { action: "open", handle: "ada_yard", paymentUrl: "https://pay.example/ada-2" },
      ada,
    );
    expect(again.stand.openedAt).toBe(opened.stand.openedAt);
    expect(again.stand.paymentUrl).toBe("https://pay.example/ada-2");
    expect(() =>
      menu.save({ action: "open", handle: "ada_yard", paymentUrl: "https://pay.example/ada", note: "patient name" }, ada),
    ).toThrow(/clinical/);
    expect(() =>
      menu.save({ action: "open", handle: "ada_yard", paymentUrl: "https://pay.example/beau" }, beau),
    ).toThrow(/another account/);
    expect(() =>
      menu.save(
        { action: "ask", handle: "beau_yard", seller: "ada_yard", offer: "photo-set", dollars: 40 },
        beau,
      ),
    ).toThrow(/price stays/);
  });

  test("a changed price is refused before an order exists", () => {
    const menu = createYardCash();
    menu.save(
      { action: "open", handle: "ada_yard", paymentUrl: "https://pay.example/ada" },
      ada,
    );
    expect(() =>
      menu.save(
        { action: "ask", handle: "beau_yard", seller: "ada_yard", offer: "photo-set", dollars: 40 },
        beau,
      ),
    ).toThrow(/price stays/);
    const asked = menu.save(
      { action: "ask", handle: "beau_yard", seller: "ada_yard", offer: "photo-set" },
      beau,
    );
    expect(asked.order.dollars).toBe(50);
    expect(asked.order.pubkey).toBeUndefined();
    expect(() =>
      menu.save({ action: "paid", handle: "beau_yard", orderId: asked.order.id }, beau),
    ).toThrow(/seller confirms/);
    const paid = menu.save(
      { action: "paid", handle: "ada_yard", orderId: asked.order.id },
      ada,
    );
    expect(paid.order.status).toBe("paid");
    expect(() =>
      menu.save({ action: "delivered", handle: "ada_yard", orderId: "ord_missing" }, ada),
    ).toThrow(/not on the yard/);
    const delivered = menu.save(
      { action: "delivered", handle: "ada_yard", orderId: asked.order.id },
      ada,
    );
    expect(delivered.order.status).toBe("delivered");
    expect(menu.list().orders).toHaveLength(1);
  });

  test("two browsers still read the menu after a restart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-cash-"));
    const file = path.join(dir, "cash.json");
    const adaKey = generateSecretKey();
    const beauKey = generateSecretKey();
    try {
      const handler = createApiHandler({ YARD_CASH_FILE: file }, { development: true });
      const empty = await call(handler, "GET", "/api/yards/cash");
      expect(empty.body.offers.map((row) => row.dollars)).toEqual([50, 125, 200]);
      expect(empty.body.stands).toEqual([]);

      const openBody = {
        action: "open",
        handle: "ada_yard",
        paymentUrl: "https://pay.example/ada",
        note: "Thursday shoots.",
      };
      const opened = await call(
        handler,
        "POST",
        "/api/yards/cash",
        openBody,
        proof("POST", "/api/yards/cash", JSON.stringify(openBody), adaKey),
      );
      expect(opened.status).toBe(200);
      expect(opened.body.stand.handle).toBe("ada_yard");

      const askBody = {
        action: "ask",
        handle: "beau_yard",
        seller: "ada_yard",
        offer: "club-night",
      };
      const asked = await call(
        handler,
        "POST",
        "/api/yards/cash",
        askBody,
        proof("POST", "/api/yards/cash", JSON.stringify(askBody), beauKey),
      );
      expect(asked.status).toBe(200);
      expect(asked.body.order.dollars).toBe(200);
      expect(asked.body.order.status).toBe("asked");

      const restarted = createApiHandler({ YARD_CASH_FILE: file }, { development: true });
      const kept = await call(restarted, "GET", "/api/yards/cash");
      expect(kept.body.stands[0].paymentUrl).toBe("https://pay.example/ada");
      expect(kept.body.orders[0].title).toBe("Club night");
      expect(kept.body.orders[0].dollars).toBe(200);
      expect(kept.body.orders[0].pubkey).toBeUndefined();
      expect(kept.body.stands[0].pubkey).toBeUndefined();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
