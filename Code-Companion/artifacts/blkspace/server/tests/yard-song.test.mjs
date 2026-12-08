import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { createApiHandler } from "../api.mjs";
import { createYardSong } from "../yard-song.mjs";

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

describe("yard song", () => {
  test("a second name replaces the first and the audio stays out", () => {
    const song = createYardSong();
    const saved = song.save(
      {
        handle: "ada_yard",
        trackName: "Yard Anthem",
        dataUrl: "data:audio/mpeg;base64,aaaa",
      },
      ada,
    );
    expect(saved.song).toMatchObject({
      handle: "ada_yard",
      trackName: "Yard Anthem",
    });
    expect(saved.song.dataUrl).toBeUndefined();
    const again = song.save(
      { handle: "ada_yard", trackName: "Still Here" },
      ada,
    );
    expect(again.song.trackName).toBe("Still Here");
    expect(song.get("ada_yard").song.trackName).toBe("Still Here");
    expect(() =>
      song.save({ handle: "ada_yard", trackName: "Stolen" }, beau),
    ).toThrow(/another account/);
    expect(() =>
      song.save({ handle: "ada_yard", trackName: "patient name Ada" }, ada),
    ).toThrow(/clinical/);
    const cleared = song.save({ handle: "ada_yard", trackName: "" }, ada);
    expect(cleared.song).toBe(null);
    expect(song.get("ada_yard").song).toBe(null);
  });

  test("the song name is still on the page after a restart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-song-"));
    const file = path.join(dir, "song.json");
    const adaKey = generateSecretKey();
    const beauKey = generateSecretKey();
    try {
      const handler = createApiHandler({ YARD_SONG_FILE: file }, { development: true });
      const empty = await call(handler, "GET", "/api/yards/song?handle=ada_yard");
      expect(empty.status).toBe(200);
      expect(empty.body.song).toBe(null);

      const body = {
        handle: "ada_yard",
        trackName: "Yard Anthem",
        dataUrl: "data:audio/mpeg;base64,aaaa",
      };
      const posted = await call(
        handler,
        "POST",
        "/api/yards/song",
        body,
        proof("POST", "/api/yards/song", JSON.stringify(body), adaKey),
      );
      expect(posted.status).toBe(200);
      expect(posted.body.song).toMatchObject({
        handle: "ada_yard",
        trackName: "Yard Anthem",
      });
      expect(posted.body.song.dataUrl).toBeUndefined();

      const renamed = {
        handle: "ada_yard",
        trackName: "Still Here",
      };
      const again = await call(
        handler,
        "POST",
        "/api/yards/song",
        renamed,
        proof("POST", "/api/yards/song", JSON.stringify(renamed), adaKey),
      );
      expect(again.body.song.trackName).toBe("Still Here");

      const locked = await call(
        handler,
        "POST",
        "/api/yards/song",
        { handle: "ada_yard", trackName: "Stolen" },
        proof(
          "POST",
          "/api/yards/song",
          JSON.stringify({ handle: "ada_yard", trackName: "Stolen" }),
          beauKey,
        ),
      );
      expect(locked.status).toBe(409);

      const restarted = createApiHandler({ YARD_SONG_FILE: file }, { development: true });
      const still = await call(restarted, "GET", "/api/yards/song?handle=ada_yard");
      expect(still.body.song).toMatchObject({
        handle: "ada_yard",
        trackName: "Still Here",
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
