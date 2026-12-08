import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { createApiHandler } from "../api.mjs";
import { createYardFriends } from "../yard-friends.mjs";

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

describe("yard friends", () => {
  test("a new list replaces the old one and holds eight names", () => {
    const friends = createYardFriends();
    const saved = friends.save(
      { handle: "ada_yard", friends: ["beau_yard", "beau_yard", "cam_yard"] },
      ada,
    );
    expect(saved.friends).toEqual([
      { handle: "beau_yard", label: "beau" },
      { handle: "cam_yard", label: "cam" },
    ]);
    const again = friends.save(
      { handle: "ada_yard", friends: ["dee_yard"] },
      ada,
    );
    expect(again.friends.map((row) => row.handle)).toEqual(["dee_yard"]);
    expect(() =>
      friends.save(
        {
          handle: "ada_yard",
          friends: ["a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8", "a9"].map(
            (name) => `${name}_yard`,
          ),
        },
        ada,
      ),
    ).toThrow(/8 names/);
    expect(() =>
      friends.save({ handle: "ada_yard", friends: ["beau_yard"] }, beau),
    ).toThrow(/another account/);
    const cleared = friends.save({ handle: "ada_yard", friends: [] }, ada);
    expect(cleared.friends).toEqual([]);
    expect(friends.get("ada_yard").friends).toEqual([]);
  });

  test("the names are still on the page after a restart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-friends-"));
    const file = path.join(dir, "friends.json");
    const adaKey = generateSecretKey();
    const beauKey = generateSecretKey();
    try {
      const handler = createApiHandler({ YARD_FRIENDS_FILE: file }, { development: true });
      const empty = await call(handler, "GET", "/api/yards/friends?handle=ada_yard");
      expect(empty.status).toBe(200);
      expect(empty.body.friends).toEqual([]);

      const body = { handle: "ada_yard", friends: ["beau_yard", "cam_yard"] };
      const posted = await call(
        handler,
        "POST",
        "/api/yards/friends",
        body,
        proof("POST", "/api/yards/friends", JSON.stringify(body), adaKey),
      );
      expect(posted.status).toBe(200);
      expect(posted.body.friends.map((row) => row.handle)).toEqual([
        "beau_yard",
        "cam_yard",
      ]);

      const locked = await call(
        handler,
        "POST",
        "/api/yards/friends",
        { handle: "ada_yard", friends: ["dee_yard"] },
        proof(
          "POST",
          "/api/yards/friends",
          JSON.stringify({ handle: "ada_yard", friends: ["dee_yard"] }),
          beauKey,
        ),
      );
      expect(locked.status).toBe(409);

      const restarted = createApiHandler({ YARD_FRIENDS_FILE: file }, { development: true });
      const still = await call(restarted, "GET", "/api/yards/friends?handle=ada_yard");
      expect(still.body.friends).toEqual([
        { handle: "beau_yard", label: "beau" },
        { handle: "cam_yard", label: "cam" },
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
