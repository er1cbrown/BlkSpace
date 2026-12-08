import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { createApiHandler } from "../api.mjs";
import { createYardLinks } from "../yard-links.mjs";

const ada = "ab".repeat(32);
const beau = "cd".repeat(32);
const photo = "https://media.example.test/yard.jpg";
const nextPhoto = "https://media.example.test/still.jpg";
const audio = "https://media.example.test/anthem.mp3";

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

describe("yard links", () => {
  test("an https photo and an https song stay, and a data URL stays out", () => {
    const links = createYardLinks();
    const photos = links.save({ handle: "ada_yard", photos: [photo] }, ada);
    expect(photos.links).toMatchObject({
      handle: "ada_yard",
      photos: [photo],
      audioUrl: "",
    });
    expect(photos.links.pubkey).toBeUndefined();
    const withSong = links.save(
      {
        handle: "ada_yard",
        audioUrl: audio,
        dataUrl: "data:audio/mpeg;base64,aaaa",
      },
      ada,
    );
    expect(withSong.links).toMatchObject({
      photos: [photo],
      audioUrl: audio,
      trackName: "anthem",
    });
    expect(withSong.links.dataUrl).toBeUndefined();
    const replaced = links.save(
      { handle: "ada_yard", photos: [nextPhoto] },
      ada,
    );
    expect(replaced.links.photos).toEqual([nextPhoto]);
    expect(replaced.links.audioUrl).toBe(audio);
    expect(() =>
      links.save(
        { handle: "ada_yard", photos: ["data:image/png;base64,aaaa"] },
        ada,
      ),
    ).toThrow(/stays in this browser/);
    expect(() =>
      links.save(
        { handle: "ada_yard", audioUrl: "http://media.example.test/anthem.mp3" },
        ada,
      ),
    ).toThrow(/https song link/);
    expect(() =>
      links.save({ handle: "ada_yard", photos: [photo] }, beau),
    ).toThrow(/another account/);
    expect(() =>
      links.save(
        { handle: "ada_yard", trackName: "patient name Ada" },
        ada,
      ),
    ).toThrow(/clinical/);
    const clearedSong = links.save({ handle: "ada_yard", audioUrl: "" }, ada);
    expect(clearedSong.links.audioUrl).toBe("");
    expect(clearedSong.links.photos).toEqual([nextPhoto]);
    const cleared = links.save({ handle: "ada_yard", photos: [] }, ada);
    expect(cleared.links).toBe(null);
    expect(links.get("ada_yard").links).toBe(null);
  });

  test("the photo link and the song link are still on the page after a restart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-links-"));
    const file = path.join(dir, "links.json");
    const adaKey = generateSecretKey();
    const beauKey = generateSecretKey();
    try {
      const handler = createApiHandler({ YARD_LINKS_FILE: file }, { development: true });
      const empty = await call(handler, "GET", "/api/yards/links?handle=ada_yard");
      expect(empty.status).toBe(200);
      expect(empty.body.links).toBe(null);

      const body = {
        handle: "ada_yard",
        photos: [photo, "data:image/png;base64,aaaa"],
        audioUrl: audio,
      };
      const posted = await call(
        handler,
        "POST",
        "/api/yards/links",
        body,
        proof("POST", "/api/yards/links", JSON.stringify(body), adaKey),
      );
      expect(posted.status).toBe(400);

      const kept = {
        handle: "ada_yard",
        photos: [photo],
        audioUrl: audio,
      };
      const saved = await call(
        handler,
        "POST",
        "/api/yards/links",
        kept,
        proof("POST", "/api/yards/links", JSON.stringify(kept), adaKey),
      );
      expect(saved.status).toBe(200);
      expect(saved.body.links).toMatchObject({
        handle: "ada_yard",
        photos: [photo],
        audioUrl: audio,
        trackName: "anthem",
      });
      expect(saved.body.links.dataUrl).toBeUndefined();

      const locked = {
        handle: "ada_yard",
        photos: [nextPhoto],
      };
      const stolen = await call(
        handler,
        "POST",
        "/api/yards/links",
        locked,
        proof("POST", "/api/yards/links", JSON.stringify(locked), beauKey),
      );
      expect(stolen.status).toBe(409);

      const restarted = createApiHandler({ YARD_LINKS_FILE: file }, { development: true });
      const still = await call(restarted, "GET", "/api/yards/links?handle=ada_yard");
      expect(still.body.links).toMatchObject({
        handle: "ada_yard",
        photos: [photo],
        audioUrl: audio,
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
