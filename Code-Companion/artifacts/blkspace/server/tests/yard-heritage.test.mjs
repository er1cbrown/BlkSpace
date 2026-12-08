import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { createApiHandler } from "../api.mjs";
import { createYardHeritage } from "../yard-heritage.mjs";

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

describe("yard heritage", () => {
  test("the shelf keeps its three entries and a second open stays put", () => {
    const shelf = createYardHeritage();
    expect(shelf.list().entries.map((row) => row.title)).toEqual([
      "B.L.A.C.K.",
      "Liberia",
      "Kwanzaa",
    ]);
    const opened = shelf.save({ handle: "ada_yard", opened: true }, ada);
    expect(opened.opened.handle).toBe("ada_yard");
    expect(opened.opened.pubkey).toBeUndefined();
    const again = shelf.save({ handle: "ada_yard", opened: true }, ada);
    expect(again.opened.openedAt).toBe(opened.opened.openedAt);
    const noted = shelf.save({ handle: "ada_yard", note: "Read the 1999 line." }, ada);
    expect(noted.note.note).toBe("Read the 1999 line.");
    const replaced = shelf.save({ handle: "ada_yard", note: "Still here." }, ada);
    expect(replaced.note.note).toBe("Still here.");
    expect(shelf.list().notes).toHaveLength(1);
    expect(() => shelf.save({ handle: "ada_yard", note: "patient name" }, ada)).toThrow(
      /clinical/,
    );
    expect(() => shelf.save({ handle: "ada_yard", opened: true }, beau)).toThrow(
      /another account/,
    );
  });

  test("two browsers still read the shelf after a restart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-heritage-"));
    const file = path.join(dir, "heritage.json");
    const adaKey = generateSecretKey();
    const beauKey = generateSecretKey();
    try {
      const handler = createApiHandler(
        { YARD_HERITAGE_FILE: file },
        { development: true },
      );
      const empty = await call(handler, "GET", "/api/yards/heritage");
      expect(empty.body.entries.map((row) => row.id)).toEqual([
        "black",
        "liberia",
        "kwanzaa",
      ]);
      expect(empty.body.opened).toEqual([]);

      const body = { handle: "ada_yard", note: "Opened on the yard." };
      const saved = await call(
        handler,
        "POST",
        "/api/yards/heritage",
        body,
        proof("POST", "/api/yards/heritage", JSON.stringify(body), adaKey),
      );
      expect(saved.status).toBe(200);
      expect(saved.body.note.note).toBe("Opened on the yard.");
      expect(saved.body.opened.handle).toBe("ada_yard");

      const stolen = { handle: "ada_yard", opened: true };
      const blocked = await call(
        handler,
        "POST",
        "/api/yards/heritage",
        stolen,
        proof("POST", "/api/yards/heritage", JSON.stringify(stolen), beauKey),
      );
      expect(blocked.status).toBe(409);

      const restarted = createApiHandler(
        { YARD_HERITAGE_FILE: file },
        { development: true },
      );
      const kept = await call(restarted, "GET", "/api/yards/heritage");
      expect(kept.body.entries[0].body).toMatch(/1999/);
      expect(kept.body.opened[0].handle).toBe("ada_yard");
      expect(kept.body.notes[0].note).toBe("Opened on the yard.");
      expect(kept.body.notes[0].pubkey).toBeUndefined();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
