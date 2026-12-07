import { describe, expect, test } from "bun:test";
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
    const handler = createApiHandler({}, { development: true });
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
