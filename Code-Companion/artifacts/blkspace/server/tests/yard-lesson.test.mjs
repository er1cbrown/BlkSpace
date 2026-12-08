import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { createApiHandler } from "../api.mjs";
import { createYardLesson } from "../yard-lesson.mjs";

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

describe("yard lesson", () => {
  test("a finished Markets 101 mark stays and a second save does not move it", () => {
    const lesson = createYardLesson();
    expect(() => lesson.save({ handle: "ada_yard", lesson: "bi9" }, ada)).toThrow(
      /not on this yard/,
    );
    const saved = lesson.save({ handle: "ada_yard", lesson: "markets-101" }, ada);
    expect(saved.mark).toMatchObject({ handle: "ada_yard", lesson: "markets-101" });
    expect(saved.mark.pubkey).toBeUndefined();
    const again = lesson.save({ handle: "ada_yard", lesson: "markets-101" }, ada);
    expect(again.mark.finishedAt).toBe(saved.mark.finishedAt);
    expect(lesson.list().finished).toHaveLength(1);
    expect(() =>
      lesson.save({ handle: "ada_yard", lesson: "markets-101" }, beau),
    ).toThrow(/another account/);
  });

  test("two browsers still see the finished mark after a restart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-lesson-"));
    const file = path.join(dir, "lesson.json");
    const adaKey = generateSecretKey();
    const beauKey = generateSecretKey();
    try {
      const handler = createApiHandler({ YARD_LESSON_FILE: file }, { development: true });
      const empty = await call(handler, "GET", "/api/yards/lesson");
      expect(empty.status).toBe(200);
      expect(empty.body.finished).toEqual([]);

      const body = { handle: "ada_yard", lesson: "markets-101" };
      const raw = JSON.stringify(body);
      const saved = await call(
        handler,
        "POST",
        "/api/yards/lesson",
        body,
        proof("POST", "/api/yards/lesson", raw, adaKey),
      );
      expect(saved.status).toBe(200);
      expect(saved.body.mark).toMatchObject({
        handle: "ada_yard",
        lesson: "markets-101",
      });
      expect(saved.body.mark.pubkey).toBeUndefined();

      const seen = await call(handler, "GET", "/api/yards/lesson");
      expect(seen.body.finished.map((row) => row.handle)).toEqual(["ada_yard"]);

      const stolen = { handle: "ada_yard", lesson: "markets-101" };
      const blocked = await call(
        handler,
        "POST",
        "/api/yards/lesson",
        stolen,
        proof("POST", "/api/yards/lesson", JSON.stringify(stolen), beauKey),
      );
      expect(blocked.status).toBe(409);

      const restarted = createApiHandler({ YARD_LESSON_FILE: file }, { development: true });
      const kept = await call(restarted, "GET", "/api/yards/lesson");
      expect(kept.body.finished[0]).toMatchObject({
        handle: "ada_yard",
        lesson: "markets-101",
        finishedAt: saved.body.mark.finishedAt,
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
