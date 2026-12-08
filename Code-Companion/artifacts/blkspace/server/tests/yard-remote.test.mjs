import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { createApiHandler } from "../api.mjs";
import { createYardLook } from "../yard-look.mjs";
import { createYardRemote, withYardDoc } from "../yard-remote.mjs";

const actualFetch = globalThis.fetch;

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

function fakeTurso(db) {
  globalThis.fetch = async (url, options) => {
    if (String(url) !== "https://test.turso/v2/pipeline") {
      return actualFetch(url, options);
    }
    const stmt = JSON.parse(options.body).requests[0].stmt;
    const rows = db
      .query(stmt.sql)
      .all(
        ...stmt.args.map((item) =>
          item.type === "integer"
            ? Number(item.value)
            : item.type === "null"
              ? null
              : item.value,
        ),
      );
    const names = rows.length ? Object.keys(rows[0]) : [];
    return Response.json({
      results: [
        {
          type: "ok",
          response: {
            type: "execute",
            result: {
              cols: names.map((name) => ({ name })),
              rows: rows.map((row) =>
                names.map((name) => ({
                  type: "text",
                  value: row[name] == null ? null : String(row[name]),
                })),
              ),
            },
          },
        },
      ],
    });
  };
}

describe("yard remote", () => {
  afterEach(() => {
    globalThis.fetch = actualFetch;
  });

  test("a missing database keeps the yard file", async () => {
    const remote = createYardRemote({});
    await expect(remote.read("look")).rejects.toThrow(/not configured/);
    const dir = await mkdtemp(path.join(tmpdir(), "yard-remote-file-"));
    const file = path.join(dir, "look.json");
    const look = createYardLook({ file });
    try {
      const saved = await withYardDoc(
        remote,
        "look",
        createYardLook,
        look,
        (store) =>
          store.save(
            { handle: "ada_yard", mood: "On this laptop" },
            "ab".repeat(32),
          ),
      );
      expect(saved.storage).toBe("yard");
      expect(saved.look.mood).toBe("On this laptop");
      const text = await readFile(file, "utf8");
      expect(text).toContain("On this laptop");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("a second handler reads the page and the room from Turso", async () => {
    const db = new Database(":memory:");
    const adaKey = generateSecretKey();
    const dir = await mkdtemp(path.join(tmpdir(), "yard-remote-turso-"));
    fakeTurso(db);
    const env = {
      TURSO_DATABASE_URL: "libsql://test.turso",
      TURSO_AUTH_TOKEN: "test-only",
      YARD_LOOK_FILE: path.join(dir, "one-look.json"),
      YARD_HOTEL_FILE: path.join(dir, "one-room.json"),
    };
    const other = {
      ...env,
      YARD_LOOK_FILE: path.join(dir, "two-look.json"),
      YARD_HOTEL_FILE: path.join(dir, "two-room.json"),
    };
    try {
      const here = createApiHandler(env, { development: true });
      const there = createApiHandler(other, { development: true });
      const body = {
        handle: "ada_yard",
        mood: "Still here",
        about: "Come through.",
        bannerMode: "gradient",
        bannerGradientId: "night",
      };
      const posted = await call(
        here,
        "POST",
        "/api/yards/look",
        body,
        proof("POST", "/api/yards/look", JSON.stringify(body), adaKey),
      );
      expect(posted.status).toBe(200);
      expect(posted.body.storage).toBe("turso");
      expect(posted.body.look.mood).toBe("Still here");

      const seen = await call(there, "GET", "/api/yards/look?handle=ada_yard");
      expect(seen.status).toBe(200);
      expect(seen.body.storage).toBe("turso");
      expect(seen.body.look.mood).toBe("Still here");
      const local = await readFile(other.YARD_LOOK_FILE, "utf8").catch(() => "");
      expect(local).not.toContain("Still here");

      const joined = await call(here, "POST", "/api/yards/hotel", {
        yardId: "tsu",
        clientId: "c_ada1",
        handle: "ada",
        say: "in the yard",
      });
      expect(joined.status).toBe(200);
      expect(joined.body.storage).toBe("turso");
      const room = await call(there, "GET", "/api/yards/hotel?yard=tsu");
      expect(room.body.storage).toBe("turso");
      expect(room.body.room.occupants).toHaveLength(1);
      expect(room.body.room.chat[0].text).toBe("in the yard");
    } finally {
      db.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
