import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { createApiHandler } from "../api.mjs";
import { createYardWall } from "../yard-wall.mjs";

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

describe("yard wall", () => {
  test("a note stays on the page and a second note does not replace it", () => {
    const wall = createYardWall();
    const first = wall.write(
      { wallHandle: "ada_yard", handle: "beau_yard", content: "Come through." },
      beau,
    );
    const second = wall.write(
      { wallHandle: "ada_yard", handle: "beau_yard", content: "Still here." },
      beau,
    );
    expect(first.note).toMatchObject({
      wallHandle: "ada_yard",
      authorHandle: "beau_yard",
      content: "Come through.",
      approved: true,
    });
    const listed = wall.list("ada_yard");
    expect(listed.notes.map((row) => row.content)).toEqual([
      "Still here.",
      "Come through.",
    ]);
    expect(listed.notes[0].id).toBe(second.note.id);
    expect(() =>
      wall.write(
        { wallHandle: "ada_yard", handle: "beau_yard", content: "patient name Ada" },
        beau,
      ),
    ).toThrow(/clinical/);
    expect(() =>
      wall.write(
        { wallHandle: "ada_yard", handle: "beau_yard", content: "Taken" },
        ada,
      ),
    ).toThrow(/another account/);
    expect(wall.list("ada_yard").notes).toHaveLength(2);
  });

  test("the note is still on the page after a restart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-wall-"));
    const file = path.join(dir, "wall.json");
    const adaKey = generateSecretKey();
    const beauKey = generateSecretKey();
    try {
      const handler = createApiHandler({ YARD_WALL_FILE: file }, { development: true });
      const empty = await call(handler, "GET", "/api/yards/wall?handle=ada_yard");
      expect(empty.status).toBe(200);
      expect(empty.body.notes).toEqual([]);

      const beauBody = {
        wallHandle: "ada_yard",
        handle: "beau_yard",
        content: "Come through.",
      };
      const posted = await call(
        handler,
        "POST",
        "/api/yards/wall",
        beauBody,
        proof("POST", "/api/yards/wall", JSON.stringify(beauBody), beauKey),
      );
      expect(posted.status).toBe(200);
      expect(posted.body.note).toMatchObject({
        wallHandle: "ada_yard",
        authorHandle: "beau_yard",
        content: "Come through.",
        approved: true,
      });

      const againBody = {
        wallHandle: "ada_yard",
        handle: "beau_yard",
        content: "Still here.",
      };
      await call(
        handler,
        "POST",
        "/api/yards/wall",
        againBody,
        proof("POST", "/api/yards/wall", JSON.stringify(againBody), beauKey),
      );

      const lockedBody = {
        wallHandle: "ada_yard",
        handle: "beau_yard",
        content: "Stolen",
      };
      const locked = await call(
        handler,
        "POST",
        "/api/yards/wall",
        lockedBody,
        proof("POST", "/api/yards/wall", JSON.stringify(lockedBody), adaKey),
      );
      expect(locked.status).toBe(409);

      const seen = await call(handler, "GET", "/api/yards/wall?handle=ada_yard");
      expect(seen.body.notes.map((row) => row.content)).toEqual([
        "Still here.",
        "Come through.",
      ]);

      const restarted = createApiHandler({ YARD_WALL_FILE: file }, { development: true });
      const still = await call(restarted, "GET", "/api/yards/wall?handle=ada_yard");
      expect(still.body.notes.map((row) => row.authorHandle)).toEqual([
        "beau_yard",
        "beau_yard",
      ]);
      expect(still.body.notes.map((row) => row.content)).toEqual([
        "Still here.",
        "Come through.",
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
