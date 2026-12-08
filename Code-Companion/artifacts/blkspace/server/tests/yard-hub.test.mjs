import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { createApiHandler } from "../api.mjs";
import { createYardHub } from "../yard-hub.mjs";

const ada = "ab".repeat(32);
const beau = "cd".repeat(32);
const TOPICS = ["chess", "fashion", "study", "med", "music", "pro", "culture", "live", "gaming", "systems"];
const KINDS = ["post", "lesson", "video", "stream", "article", "portfolio", "playable", "audio", "pin"];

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

describe("yard hub", () => {
  test("every topic and kind stays on the shelf and a file upload stays out", () => {
    const hub = createYardHub();
    const samples = hub.items("").items.filter((item) => item.sample);
    expect(samples.length).toBeGreaterThan(0);
    expect(samples.every((item) => item.sample)).toBe(true);
    for (const topic of TOPICS) {
      for (const kind of KINDS) {
        const saved = hub.saveItem(
          {
            id: `hub_${topic}_${kind}_1`,
            handle: "ada_yard",
            topic,
            kind,
            title: `${topic} ${kind}`,
            body: "A campus note",
            mediaUrl: kind === "playable" ? "https://play.example.test/demo" : "",
            yardId: "tsu",
          },
          ada,
        );
        expect(saved.item).toMatchObject({ topic, kind, authorHandle: "ada_yard", sample: false });
        expect(saved.item.pubkey).toBeUndefined();
      }
    }
    expect(() =>
      hub.saveItem(
        {
          id: "hub_baddata1",
          handle: "ada_yard",
          topic: "culture",
          kind: "pin",
          title: "Local photo",
          mediaUrl: "data:image/png;base64,aaaa",
        },
        ada,
      ),
    ).toThrow(/uploaded file stays in this browser/);
    expect(() =>
      hub.saveItem(
        {
          id: "hub_sample_chess",
          handle: "ada_yard",
          topic: "chess",
          kind: "lesson",
          title: "Overwrite",
        },
        ada,
      ),
    ).toThrow(/not recognized/);
    expect(() =>
      hub.saveItem(
        {
          id: "hub_taken_lesson1",
          handle: "ada_yard",
          topic: "chess",
          kind: "lesson",
          title: "Taken",
        },
        beau,
      ),
    ).toThrow(/another account/);
  });

  test("two browsers still open the shelf and the hub door after a restart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-hub-"));
    const file = path.join(dir, "hub.json");
    const adaKey = generateSecretKey();
    const beauKey = generateSecretKey();
    try {
      const handler = createApiHandler({ YARD_HUB_FILE: file }, { development: true });
      const lesson = {
        id: "hub_friday_lesson1",
        handle: "ada_yard",
        topic: "chess",
        kind: "lesson",
        title: "Friday lesson",
        body: "Open the link.",
        mediaUrl: "https://lichess.org/learn",
        yardId: "tsu",
      };
      const saved = await call(
        handler,
        "POST",
        "/api/yards/hub",
        lesson,
        proof("POST", "/api/yards/hub", JSON.stringify(lesson), adaKey),
      );
      expect(saved.status).toBe(200);
      expect(saved.body.item).toMatchObject({
        title: "Friday lesson",
        kind: "lesson",
        mediaUrl: "https://lichess.org/learn",
        sample: false,
      });

      const board = await call(handler, "GET", "/api/yards/hub?topic=chess");
      expect(board.body.items.some((item) => item.title === "Friday lesson")).toBe(true);
      expect(board.body.items.some((item) => item.sample && item.topic === "chess")).toBe(true);

      const doorBody = { handle: "ada_yard", headline: "Ada hub", kind: "blkspace" };
      const door = await call(
        handler,
        "POST",
        "/api/portfolio/hub",
        doorBody,
        proof("POST", "/api/portfolio/hub", JSON.stringify(doorBody), adaKey),
      );
      expect(door.status).toBe(200);
      const pageBody = {
        handle: "ada_yard",
        slug: "friday-lesson",
        title: "Friday lesson",
        body: "Open the link.",
        kind: "board",
        linkUrl: "https://lichess.org/learn",
        position: 0,
      };
      const page = await call(
        handler,
        "POST",
        "/api/portfolio/hub/page",
        pageBody,
        proof("POST", "/api/portfolio/hub/page", JSON.stringify(pageBody), adaKey),
      );
      expect(page.status).toBe(200);
      expect(page.body.page.slug).toBe("friday-lesson");

      const stolen = { ...lesson, id: "hub_stolen_lesson1" };
      const blocked = await call(
        handler,
        "POST",
        "/api/yards/hub",
        stolen,
        proof("POST", "/api/yards/hub", JSON.stringify(stolen), beauKey),
      );
      expect(blocked.status).toBe(409);

      const restarted = createApiHandler({ YARD_HUB_FILE: file }, { development: true });
      const kept = await call(restarted, "GET", "/api/yards/hub");
      expect(kept.body.items.some((item) => item.title === "Friday lesson")).toBe(true);
      const doorSeen = await call(restarted, "GET", "/api/portfolio/hub/ada_yard");
      expect(doorSeen.body).toMatchObject({ handle: "ada_yard", headline: "Ada hub" });
      expect(doorSeen.body.pages[0].title).toBe("Friday lesson");
      const hubs = await call(restarted, "GET", "/api/portfolio/hubs");
      expect(hubs.body.hubs.map((row) => row.handle)).toContain("ada_yard");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
