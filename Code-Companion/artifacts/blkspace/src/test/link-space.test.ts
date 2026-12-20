import { describe, expect, it } from "vitest";
import {
  SPACE_CAP,
  SPACE_DOOR,
  SPACE_STALE_MS,
  applyLinkStep,
  emptySpace,
} from "@/lib/link-space";

describe("link desk user space", () => {
  it("opens the owner's room on the door and refuses a guest furnishing it", () => {
    const opened = applyLinkStep(null, { owner: "ada", clientId: "c_ada1", handle: "ada" }, 1_000);
    expect(opened.room?.occupants[0]).toMatchObject({ x: SPACE_DOOR.x, y: SPACE_DOOR.y });
    const guest = applyLinkStep(
      opened.room,
      { owner: "ada", clientId: "c_beau2", handle: "beau", place: { kind: "chair", x: 1, y: 1 } },
      1_100,
    );
    expect(guest.notice).toMatch(/owner/);
    expect(guest.room?.furniture).toHaveLength(0);
    expect(guest.room?.occupants).toHaveLength(2);
  });

  it("refuses a teleport, a covered door, and a closed room", () => {
    const opened = applyLinkStep(null, { owner: "ada", clientId: "c_ada1", handle: "ada" }, 1_000);
    const me = opened.room!.occupants[0];
    const leap = applyLinkStep(
      opened.room,
      { owner: "ada", clientId: "c_ada1", handle: "ada", x: me.x, y: me.y - 3, dir: "n" },
      1_200,
    );
    expect(leap.notice).toMatch(/One tile/);
    expect(leap.room?.occupants[0].y).toBe(me.y);
    const door = applyLinkStep(
      opened.room,
      { owner: "ada", clientId: "c_ada1", handle: "ada", place: { kind: "chair", x: SPACE_DOOR.x, y: SPACE_DOOR.y } },
      1_300,
    );
    expect(door.notice).toMatch(/door/);
    expect(door.room?.furniture).toHaveLength(0);
    const missing = applyLinkStep(null, { owner: "noone", clientId: "c_beau2", handle: "beau" }, 1_400);
    expect(missing.ok).toBe(false);
    expect(missing.error).toMatch(/not open/);
  });

  it("locks the door and drops a clinical line", () => {
    const opened = applyLinkStep(
      null,
      { owner: "ada", clientId: "c_ada1", handle: "ada", door: "locked" },
      2_000,
    );
    expect(opened.room?.door).toBe("locked");
    const knocked = applyLinkStep(opened.room, { owner: "ada", clientId: "c_cy01", handle: "cye" }, 2_100);
    expect(knocked.ok).toBe(false);
    expect(knocked.error).toMatch(/locked/);
    const clinical = applyLinkStep(
      opened.room,
      { owner: "ada", clientId: "c_ada1", handle: "ada", say: "patient name Ada" },
      2_200,
    );
    expect(clinical.ok).toBe(false);
    expect(clinical.room?.chat || []).toHaveLength(0);
  });

  it("caps the room at 8 and frees a slot after the stale window", () => {
    let room = emptySpace("ada");
    for (let i = 0; i < SPACE_CAP; i++) {
      const result = applyLinkStep(
        i === 0 ? null : room,
        { owner: "ada", clientId: `c_${String(i).padStart(4, "0")}`, handle: i === 0 ? "ada" : `g${i}uest` },
        5_000,
      );
      expect(result.ok).toBe(true);
      room = result.room!;
    }
    const full = applyLinkStep(room, { owner: "ada", clientId: "c_extra", handle: "extra" }, 5_000);
    expect(full.ok).toBe(false);
    const later = applyLinkStep(
      room,
      { owner: "ada", clientId: "c_extra", handle: "extra" },
      5_000 + SPACE_STALE_MS + 1,
    );
    expect(later.ok).toBe(true);
    expect(later.room?.occupants.map((person) => person.clientId)).toEqual(["c_extra"]);
  });
});
