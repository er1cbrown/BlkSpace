import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { createApiHandler } from "../api.mjs";
import { createYardConnect } from "../yard-connect.mjs";

const ada = "ab".repeat(32);
const beau = "cd".repeat(32);

function hand(extra = {}) {
  return {
    opportunityId: 11,
    handle: "ada_yard",
    message: "I can come tonight",
    skillsSnapshot: "circuits",
    classification: "Junior",
    ...extra,
  };
}

function proof(urlPath, raw, key) {
  const event = finalizeEvent(
    {
      kind: 27235,
      created_at: Math.floor(Date.now() / 1000),
      content: "",
      tags: [
        ["u", `http://127.0.0.1:24442${urlPath}`],
        ["method", "POST"],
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

describe("yard connect hands", () => {
  test("a raised hand survives a reload and stays one per account", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-connect-"));
    const file = path.join(dir, "connect.json");
    try {
      const yard = createYardConnect({ file });
      const first = yard.express(hand(), ada);
      expect(first.interest.handle).toBe("ada_yard");
      expect(first.interest.gpa).toBe("");
      expect(first.interestCount).toBe(1);
      expect(yard.express(hand({ message: "still tonight" }), ada).interestCount).toBe(1);
      expect(yard.interests(11).interests[0].message).toBe("still tonight");
      yard.express(hand({ handle: "beau_yard", message: "me too" }), beau);
      const again = createYardConnect({ file });
      const listed = again.interests(11);
      expect(listed.interests.map((row) => row.handle).sort()).toEqual([
        "ada_yard",
        "beau_yard",
      ]);
      expect(again.opportunity(11).opportunity.interestCount).toBe(2);
      expect(again.interests(11).interests.every((row) => row.gpa === "")).toBe(true);
      expect(again.mine(ada).interests).toHaveLength(1);
      expect(() => again.express(hand({ handle: "ada_yard" }), beau)).toThrow(
        /another account/,
      );
      expect(() => again.express(hand({ opportunityId: 99 }), ada)).toThrow(
        /not found/,
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("two signed browsers see the same hand after a restart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-connect-http-"));
    const file = path.join(dir, "connect.json");
    const adaKey = generateSecretKey();
    const beauKey = generateSecretKey();
    try {
      const handler = createApiHandler(
        { YARD_CONNECT_FILE: file },
        { development: true },
      );
      const body = hand();
      const raw = JSON.stringify(body);
      const raised = await call(
        handler,
        "POST",
        "/api/connect/interest",
        body,
        proof("/api/connect/interest", raw, adaKey),
      );
      expect(raised.status).toBe(200);
      expect(raised.body.storage).toBe("yard");
      expect(raised.body.interest.handle).toBe("ada_yard");
      const seen = await call(handler, "GET", "/api/connect/interests?opportunityId=11");
      expect(seen.body.interests.map((row) => row.handle)).toEqual(["ada_yard"]);
      const cards = await call(handler, "GET", "/api/connect/opportunities");
      expect(cards.body.opportunities.find((row) => row.id === 11).interestCount).toBe(1);
      const beauBody = hand({ handle: "beau_yard", message: "I see Ada" });
      const beauRaw = JSON.stringify(beauBody);
      const second = await call(
        handler,
        "POST",
        "/api/connect/interest",
        beauBody,
        proof("/api/connect/interest", beauRaw, beauKey),
      );
      expect(second.body.interestCount).toBe(2);
      const restarted = createApiHandler(
        { YARD_CONNECT_FILE: file },
        { development: true },
      );
      const kept = await call(restarted, "GET", "/api/connect/interests?opportunityId=11");
      expect(kept.body.interests).toHaveLength(2);
      const card = await call(restarted, "GET", "/api/connect/opportunity?id=11");
      expect(card.body.opportunity.interestCount).toBe(2);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
