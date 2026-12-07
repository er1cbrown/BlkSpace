import { describe, expect, it } from "vitest";
import {
  HOTEL_CAP,
  HOTEL_CHAT_MAX,
  HOTEL_STALE_MS,
  applyHotelStep,
  emptyRoom,
  furnitureCells,
} from "@/lib/yard-hotel";

function join(clientId = "c_one", room = emptyRoom("tsu"), now = 1_000) {
  return applyHotelStep(
    room,
    { yardId: "tsu", clientId, handle: clientId, displayName: clientId },
    now,
  );
}

describe("yard hotel room", () => {
  it("puts two people on different tiles and keeps both", () => {
    const first = join("c_one", emptyRoom("tsu"));
    const second = join("c_two", first.room);
    expect(second.ok).toBe(true);
    expect(second.room.occupants).toHaveLength(2);
    const tiles = second.room.occupants.map((person) => `${person.x},${person.y}`);
    expect(new Set(tiles).size).toBe(2);
  });

  it("refuses a teleport and accepts one orthogonal step", () => {
    const entered = join();
    const me = entered.room.occupants[0];
    const leap = applyHotelStep(
      entered.room,
      { yardId: "tsu", clientId: "c_one", x: me.x + 4, y: me.y, dir: "e" },
      2_000,
    );
    expect(leap.notice).toMatch(/One tile/);
    expect(leap.room.occupants[0].x).toBe(me.x);
    const step = applyHotelStep(
      entered.room,
      { yardId: "tsu", clientId: "c_one", x: me.x + 1, y: me.y, dir: "e" },
      2_000,
    );
    expect(step.room.occupants[0].x).toBe(me.x + 1);
  });

  it("blocks a step onto solid furniture", () => {
    const entered = join();
    const me = entered.room.occupants[0];
    const placed = applyHotelStep(
      entered.room,
      { yardId: "tsu", clientId: "c_one", place: { kind: "plant", x: me.x + 1, y: me.y } },
      2_000,
    );
    expect(placed.room.furniture).toHaveLength(1);
    const blocked = applyHotelStep(
      placed.room,
      { yardId: "tsu", clientId: "c_one", x: me.x + 1, y: me.y, dir: "e" },
      3_000,
    );
    expect(blocked.notice).toMatch(/furniture/);
    expect(blocked.room.occupants[0].x).toBe(me.x);
    expect(furnitureCells(placed.room.furniture[0])).toEqual([{ x: me.x + 1, y: me.y }]);
  });

  it("caps the room at 25 and frees a slot after the stale window", () => {
    let room = emptyRoom("tsu");
    for (let i = 0; i < HOTEL_CAP; i++) {
      const result = join(`c_${String(i).padStart(4, "0")}`, room);
      expect(result.ok).toBe(true);
      room = result.room;
    }
    const full = join("c_extra", room);
    expect(full.ok).toBe(false);
    expect(full.error).toMatch(/full/);
    const later = join("c_extra", room, 1_000 + HOTEL_STALE_MS + 1);
    expect(later.ok).toBe(true);
    expect(later.room.occupants.map((person) => person.clientId)).toEqual(["c_extra"]);
  });

  it("keeps the last 40 chat lines", () => {
    let room = join().room;
    for (let i = 0; i < HOTEL_CHAT_MAX + 5; i++) {
      room = applyHotelStep(
        room,
        { yardId: "tsu", clientId: "c_one", say: `line ${i}` },
        2_000 + i,
      ).room;
    }
    expect(room.chat).toHaveLength(HOTEL_CHAT_MAX);
    expect(room.chat[0].text).toBe("line 5");
    expect(room.chat.at(-1)?.text).toBe(`line ${HOTEL_CHAT_MAX + 4}`);
  });

  it("removes a person who leaves", () => {
    const entered = join();
    const left = applyHotelStep(entered.room, { yardId: "tsu", clientId: "c_one", leave: true }, 2_000);
    expect(left.room.occupants).toHaveLength(0);
  });
});
