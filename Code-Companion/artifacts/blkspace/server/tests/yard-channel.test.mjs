import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { createApiHandler } from "../api.mjs";
import { createYardChannel } from "../yard-channel.mjs";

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

describe("yard channels", () => {
  test("two handles share #general and a new channel stays separate", () => {
    const room = createYardChannel();
    expect(room.channels("tsu").channels.map((row) => row.id)).toEqual([
      "general",
      "events",
      "study-hall",
    ]);
    room.post({ yardId: "tsu", channelId: "general", handle: "ada_yard", body: "Lab at 7" }, ada);
    room.post(
      { yardId: "tsu", channelId: "general", handle: "beau_yard", body: "I'll be there" },
      beau,
    );
    expect(room.lines("tsu", "general").lines.map((row) => row.body)).toEqual([
      "Lab at 7",
      "I'll be there",
    ]);
    expect(room.lines("tsu", "events").lines).toEqual([]);
    const created = room.create(
      { yardId: "tsu", names: ["#office-hours"], handle: "beau_yard" },
      beau,
    );
    expect(created.channelsCreated).toEqual(["office-hours"]);
    room.post(
      { yardId: "tsu", channelId: "office-hours", handle: "ada_yard", body: "Bring the notes" },
      ada,
    );
    expect(room.lines("tsu", "general").lines).toHaveLength(2);
    expect(room.lines("tsu", "office-hours").lines[0].handle).toBe("ada_yard");
    expect(() =>
      room.post(
        { yardId: "tsu", channelId: "general", handle: "ada_yard", body: "patient name Ada" },
        ada,
      ),
    ).toThrow(/clinical/);
    expect(() =>
      room.post({ yardId: "tsu", channelId: "general", handle: "ada_yard", body: "nope" }, beau),
    ).toThrow(/another account/);
  });

  test("the channel scroll is still there after a restart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-channel-"));
    const file = path.join(dir, "channel.json");
    const adaKey = generateSecretKey();
    const beauKey = generateSecretKey();
    try {
      const handler = createApiHandler({ YARD_CHANNEL_FILE: file }, { development: true });
      const listed = await call(handler, "GET", "/api/yards/channels?yard=tsu");
      expect(listed.body.channels.map((row) => row.name)).toEqual([
        "#general",
        "#events",
        "#study-hall",
      ]);
      const adaBody = {
        yardId: "tsu",
        channelId: "general",
        handle: "ada_yard",
        body: "Lab at 7",
      };
      const adaRaw = JSON.stringify(adaBody);
      const sent = await call(
        handler,
        "POST",
        "/api/yards/channels/lines",
        adaBody,
        proof("POST", "/api/yards/channels/lines", adaRaw, adaKey),
      );
      expect(sent.status).toBe(200);
      expect(sent.body.storage).toBe("yard");
      const beauBody = {
        yardId: "tsu",
        channelId: "general",
        handle: "beau_yard",
        body: "I'll be there",
      };
      const beauRaw = JSON.stringify(beauBody);
      await call(
        handler,
        "POST",
        "/api/yards/channels/lines",
        beauBody,
        proof("POST", "/api/yards/channels/lines", beauRaw, beauKey),
      );
      const makeBody = { yardId: "tsu", names: ["office-hours"], handle: "beau_yard" };
      const makeRaw = JSON.stringify(makeBody);
      const made = await call(
        handler,
        "POST",
        "/api/yards/channels",
        makeBody,
        proof("POST", "/api/yards/channels", makeRaw, beauKey),
      );
      expect(made.body.channelsCreated).toEqual(["office-hours"]);

      const restarted = createApiHandler({ YARD_CHANNEL_FILE: file }, { development: true });
      const scroll = await call(
        restarted,
        "GET",
        "/api/yards/channels/lines?yard=tsu&channel=general",
      );
      expect(scroll.body.lines.map((row) => row.handle)).toEqual(["ada_yard", "beau_yard"]);
      const names = await call(restarted, "GET", "/api/yards/channels?yard=tsu");
      expect(names.body.channels.map((row) => row.id)).toContain("office-hours");
      const elsewhere = await call(
        restarted,
        "GET",
        "/api/yards/channels/lines?yard=tsu&channel=events",
      );
      expect(elsewhere.body.lines).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
