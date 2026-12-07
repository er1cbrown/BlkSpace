import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createApiHandler } from "../api.mjs";
import { HOTEL_CAP, HOTEL_STALE_MS, createYardHotel } from "../yard-hotel.mjs";

function call(handler, method, path, body) {
  const payload = body ? JSON.stringify(body) : "";
  const req = {
    method,
    url: path,
    headers: {
      host: "127.0.0.1:24442",
      origin: "http://127.0.0.1:24442",
      "content-type": "application/json",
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

describe("yard hotel server", () => {
  test("two browsers share one room and cannot teleport", () => {
    const hotel = createYardHotel();
    const a = hotel.step({ yardId: "tsu", clientId: "c_aaa1", handle: "ada" }, 1_000);
    const b = hotel.step({ yardId: "tsu", clientId: "c_bbb2", handle: "beau", say: "in the yard" }, 1_100);
    expect(b.ok).toBe(true);
    expect(hotel.snapshot("tsu", 1_200).room.occupants).toHaveLength(2);
    expect(b.room.chat[0].text).toBe("in the yard");
    const me = a.room.occupants[0];
    const leap = hotel.step(
      { yardId: "tsu", clientId: "c_aaa1", x: me.x + 3, y: me.y, dir: "e" },
      1_300,
    );
    expect(leap.notice).toMatch(/One tile/);
    const seen = hotel.snapshot("tsu", 1_400).room.occupants.find((person) => person.clientId === "c_aaa1");
    expect(seen.x).toBe(me.x);
  });

  test("the 26th person waits until someone goes stale", () => {
    const hotel = createYardHotel();
    for (let i = 0; i < HOTEL_CAP; i++) {
      const result = hotel.step({ yardId: "tsu", clientId: `c_${String(i).padStart(4, "0")}`, handle: `h${i}` }, 5_000);
      expect(result.ok).toBe(true);
    }
    expect(hotel.step({ yardId: "tsu", clientId: "c_extra", handle: "extra" }, 5_000).ok).toBe(false);
    const later = hotel.step(
      { yardId: "tsu", clientId: "c_extra", handle: "extra" },
      5_000 + HOTEL_STALE_MS + 1,
    );
    expect(later.ok).toBe(true);
    expect(later.room.occupants).toHaveLength(1);
  });

  test("the hotel route is open without a signed-in key", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-hotel-http-"));
    try {
      const handler = createApiHandler(
        { YARD_HOTEL_FILE: path.join(dir, "room.json") },
        { development: true },
      );
      const ada = await call(handler, "POST", "/api/yards/hotel", {
        yardId: "tsu",
        clientId: "c_ada1",
        handle: "ada",
      });
      const beau = await call(handler, "POST", "/api/yards/hotel", {
        yardId: "tsu",
        clientId: "c_beau2",
        handle: "beau",
        say: "on the floor",
      });
      expect(ada.status).toBe(200);
      expect(beau.body.room.occupants).toHaveLength(2);
      const seen = await call(handler, "GET", "/api/yards/hotel?yard=tsu");
      expect(seen.body.room.chat.at(-1).text).toBe("on the floor");
      expect(seen.body.shared).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("two people are still standing after the process reloads the file", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-hotel-"));
    const file = path.join(dir, "room.json");
    try {
      const first = createYardHotel({ file });
      const staleAt = Date.now() - HOTEL_STALE_MS - 5_000;
      const entered = first.step(
        { yardId: "tsu", clientId: "c_aaa1", handle: "ada" },
        staleAt,
      );
      const spot = entered.room.occupants[0];
      const walked = first.step(
        { yardId: "tsu", clientId: "c_aaa1", x: spot.x + 1, y: spot.y, dir: "e" },
        staleAt + 10,
      );
      expect(walked.room.occupants[0].x).toBe(spot.x + 1);
      first.step(
        {
          yardId: "tsu",
          clientId: "c_bbb2",
          handle: "beau",
          say: "still here",
          place: { kind: "plant", x: 10, y: 6 },
        },
        staleAt + 20,
      );
      const again = createYardHotel({ file });
      const room = again.snapshot("tsu").room;
      const ada = room.occupants.find((person) => person.clientId === "c_aaa1");
      expect(room.occupants).toHaveLength(2);
      expect(ada.x).toBe(spot.x + 1);
      expect(ada.y).toBe(spot.y);
      expect(room.chat.at(-1).text).toBe("still here");
      expect(room.furniture.map((piece) => piece.kind)).toEqual(["plant"]);
      const beat = again.step(
        {
          yardId: "tsu",
          clientId: "c_aaa1",
          x: ada.x,
          y: ada.y,
          dir: "e",
          spawn: true,
        },
      );
      expect(beat.room.occupants.find((person) => person.clientId === "c_aaa1").x).toBe(ada.x);
      const quiet = again.snapshot("tsu", Date.now() + HOTEL_STALE_MS + 50);
      expect(quiet.room.occupants).toHaveLength(0);
      expect(quiet.room.furniture).toHaveLength(1);
      expect(quiet.room.chat).toHaveLength(1);
      const restarted = createYardHotel({ file });
      const kept = restarted.snapshot("tsu").room;
      expect(kept.occupants).toHaveLength(0);
      expect(kept.furniture).toHaveLength(1);
      expect(kept.chat[0].text).toBe("still here");

      const handler = createApiHandler({ YARD_HOTEL_FILE: file }, { development: true });
      const beau = await call(handler, "POST", "/api/yards/hotel", {
        yardId: "tsu",
        clientId: "c_ccc3",
        handle: "cy",
        say: "back on the floor",
      });
      expect(beau.status).toBe(200);
      const next = createApiHandler({ YARD_HOTEL_FILE: file }, { development: true });
      const seen = await call(next, "GET", "/api/yards/hotel?yard=tsu");
      expect(seen.body.room.occupants).toHaveLength(1);
      expect(seen.body.room.occupants[0].handle).toBe("cy");
      expect(seen.body.room.chat.at(-1).text).toBe("back on the floor");
      expect(seen.body.room.furniture).toHaveLength(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("a rug does not block the next tile", () => {
    const hotel = createYardHotel();
    const entered = hotel.step({ yardId: "howard", clientId: "c_host", handle: "host" }, 1_000);
    const me = entered.room.occupants[0];
    const rug = hotel.step(
      { yardId: "howard", clientId: "c_host", place: { kind: "rug", x: me.x + 1, y: me.y } },
      1_100,
    );
    expect(rug.room.furniture).toHaveLength(1);
    const walked = hotel.step(
      { yardId: "howard", clientId: "c_host", x: me.x + 1, y: me.y, dir: "e" },
      1_200,
    );
    expect(walked.room.occupants[0].x).toBe(me.x + 1);
  });
});
