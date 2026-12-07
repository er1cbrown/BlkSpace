import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { createApiHandler } from "../api.mjs";
import { createYardRoster } from "../yard-roster.mjs";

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

describe("yard roster", () => {
  test("two handles share one yard and a second join keeps the count", () => {
    const roster = createYardRoster();
    const adaJoin = roster.join({ yardId: "tsu", handle: "ada_yard" }, ada);
    const beauJoin = roster.join({ yardId: "tsu", handle: "beau_yard" }, beau);
    expect(adaJoin.memberCount).toBe(1);
    expect(beauJoin.memberCount).toBe(2);
    expect(beauJoin.balance).toBeUndefined();
    const again = roster.join({ yardId: "tsu", handle: "ada_yard" }, ada);
    expect(again.memberCount).toBe(2);
    expect(roster.members("tsu").members.map((row) => row.handle)).toEqual([
      "ada_yard",
      "beau_yard",
    ]);
    expect(roster.mine(ada).yards).toEqual(["tsu"]);
    expect(roster.counts().counts).toEqual({ tsu: 2 });
    roster.join({ yardId: "howard", handle: "ada_yard" }, ada);
    expect(roster.mine(ada).yards).toEqual(["howard", "tsu"]);
    expect(roster.counts().counts).toEqual({ howard: 1, tsu: 2 });
    expect(() => roster.join({ yardId: "tsu", handle: "ada_yard" }, beau)).toThrow(
      /another account/,
    );
  });

  test("the names are still on the yard after a restart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-roster-"));
    const file = path.join(dir, "roster.json");
    const adaKey = generateSecretKey();
    const beauKey = generateSecretKey();
    try {
      const handler = createApiHandler({ YARD_ROSTER_FILE: file }, { development: true });
      const empty = await call(handler, "GET", "/api/yards/members?yard=tsu");
      expect(empty.status).toBe(200);
      expect(empty.body.members).toEqual([]);
      const emptyCounts = await call(handler, "GET", "/api/yards/counts");
      expect(emptyCounts.body.counts).toEqual({});

      const adaBody = { yardId: "tsu", handle: "ada_yard" };
      const posted = await call(
        handler,
        "POST",
        "/api/yards/join",
        adaBody,
        proof("POST", "/api/yards/join", JSON.stringify(adaBody), adaKey),
      );
      expect(posted.status).toBe(200);
      expect(posted.body).toMatchObject({
        storage: "yard",
        joined: true,
        yardId: "tsu",
        handle: "ada_yard",
        memberCount: 1,
      });
      expect(posted.body.balance).toBeUndefined();

      const beauBody = { yardId: "tsu", handle: "beau_yard" };
      const beauJoin = await call(
        handler,
        "POST",
        "/api/yards/join",
        beauBody,
        proof("POST", "/api/yards/join", JSON.stringify(beauBody), beauKey),
      );
      expect(beauJoin.body.memberCount).toBe(2);

      const again = await call(
        handler,
        "POST",
        "/api/yards/join",
        beauBody,
        proof("POST", "/api/yards/join", JSON.stringify(beauBody), beauKey),
      );
      expect(again.body.memberCount).toBe(2);

      const locked = await call(
        handler,
        "POST",
        "/api/yards/join",
        adaBody,
        proof("POST", "/api/yards/join", JSON.stringify(adaBody), beauKey),
      );
      expect(locked.status).toBe(409);

      const listed = await call(handler, "GET", "/api/yards/members?yard=tsu");
      expect(listed.body.members.map((row) => row.handle)).toEqual(["ada_yard", "beau_yard"]);

      const beauMine = await call(
        handler,
        "GET",
        "/api/yards/mine",
        null,
        proof("GET", "/api/yards/mine", "", beauKey),
      );
      expect(beauMine.body.yards).toEqual(["tsu"]);

      const restarted = createApiHandler({ YARD_ROSTER_FILE: file }, { development: true });
      const still = await call(restarted, "GET", "/api/yards/members?yard=tsu");
      expect(still.body.members.map((row) => row.handle)).toEqual(["ada_yard", "beau_yard"]);
      const counts = await call(restarted, "GET", "/api/yards/counts");
      expect(counts.body.counts).toEqual({ tsu: 2 });
      const adaMine = await call(
        restarted,
        "GET",
        "/api/yards/mine",
        null,
        proof("GET", "/api/yards/mine", "", adaKey),
      );
      expect(adaMine.body.yards).toEqual(["tsu"]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
