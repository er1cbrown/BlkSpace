import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createApiHandler } from "../api.mjs";
import { SPACE_CAP, SPACE_DOOR, SPACE_STALE_MS, createLinkSpace } from "../link-space.mjs";

function call(handler, method, pathName, body) {
  const payload = body ? JSON.stringify(body) : "";
  const req = {
    method,
    url: pathName,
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

describe("link desk user space", () => {
  test("the owner furnishes, a guest walks in, and the door stays clear", () => {
    const space = createLinkSpace();
    const opened = space.step({ owner: "ada", clientId: "c_ada1", handle: "ada", say: "come in" }, 1_000);
    expect(opened.ok).toBe(true);
    expect(opened.room.occupants[0]).toMatchObject({ x: SPACE_DOOR.x, y: SPACE_DOOR.y });
    const guest = space.step(
      { owner: "ada", clientId: "c_beau2", handle: "beau", place: { kind: "chair", x: 1, y: 1 } },
      1_100,
    );
    expect(guest.notice).toMatch(/owner/);
    expect(guest.room.furniture).toHaveLength(0);
    expect(guest.room.occupants).toHaveLength(2);
    expect(guest.room.occupants.map((person) => `${person.x},${person.y}`)).toContain(
      `${SPACE_DOOR.x},${SPACE_DOOR.y}`,
    );
    const tiles = new Set(guest.room.occupants.map((person) => `${person.x},${person.y}`));
    expect(tiles.size).toBe(2);
    const placed = space.step(
      { owner: "ada", clientId: "c_ada1", handle: "ada", place: { kind: "chair", x: 1, y: 1 } },
      1_200,
    );
    expect(placed.room.furniture).toHaveLength(1);
    const door = space.step(
      { owner: "ada", clientId: "c_ada1", handle: "ada", place: { kind: "sofa", x: 2, y: 7 } },
      1_300,
    );
    expect(door.notice).toMatch(/door/);
    expect(door.room.furniture).toHaveLength(1);
    const beside = space.step(
      { owner: "ada", clientId: "c_ada1", handle: "ada", place: { kind: "chair", x: SPACE_DOOR.x, y: SPACE_DOOR.y - 1 } },
      1_400,
    );
    expect(beside.room.furniture).toHaveLength(2);
    const me = opened.room.occupants[0];
    const blocked = space.step(
      { owner: "ada", clientId: "c_ada1", x: SPACE_DOOR.x, y: SPACE_DOOR.y - 1, dir: "n" },
      1_500,
    );
    expect(blocked.notice).toMatch(/furniture/);
    expect(blocked.room.occupants.find((person) => person.clientId === "c_ada1").y).toBe(me.y);
  });

  test("a locked door keeps a stranger out, and a missing room stays closed", () => {
    const space = createLinkSpace();
    space.step({ owner: "ada", clientId: "c_ada1", handle: "ada", door: "locked" }, 2_000);
    const knocked = space.step({ owner: "ada", clientId: "c_cy01", handle: "cye" }, 2_100);
    expect(knocked.ok).toBe(false);
    expect(knocked.error).toMatch(/locked/);
    expect(knocked.room.occupants.map((person) => person.handle)).toEqual(["ada"]);
    const missing = space.step({ owner: "noone", clientId: "c_beau2", handle: "beau" }, 2_200);
    expect(missing.ok).toBe(false);
    expect(missing.error).toMatch(/not open/);
    const clinical = space.step(
      { owner: "ada", clientId: "c_ada1", handle: "ada", say: "patient name Ada" },
      2_300,
    );
    expect(clinical.ok).toBe(false);
    expect(clinical.error).toMatch(/clinical/);
    expect(space.snapshot("ada", 2_400).room.chat.every((line) => !/patient name/i.test(line.text))).toBe(true);
  });

  test("the ninth person waits until someone goes stale", () => {
    const space = createLinkSpace();
    for (let i = 0; i < SPACE_CAP; i++) {
      const result = space.step(
        { owner: "ada", clientId: `c_${String(i).padStart(4, "0")}`, handle: i === 0 ? "ada" : `g${i}uest` },
        5_000,
      );
      expect(result.ok).toBe(true);
    }
    expect(space.step({ owner: "ada", clientId: "c_extra", handle: "extra" }, 5_000).ok).toBe(false);
    const later = space.step(
      { owner: "ada", clientId: "c_extra", handle: "extra" },
      5_000 + SPACE_STALE_MS + 1,
    );
    expect(later.ok).toBe(true);
    expect(later.room.occupants).toHaveLength(1);
  });

  test("the space route is open without a signed-in key and survives a reload", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "link-space-"));
    const file = path.join(dir, "space.json");
    try {
      const handler = createApiHandler({ LINK_SPACE_FILE: file }, { development: true });
      const ada = await call(handler, "POST", "/api/weixnet/space", {
        owner: "ada",
        clientId: "c_ada1",
        handle: "ada",
        name: "Ada's spot",
        place: { kind: "plant", x: 1, y: 1 },
      });
      const beau = await call(handler, "POST", "/api/weixnet/space", {
        owner: "ada",
        clientId: "c_beau2",
        handle: "beau",
        say: "in the door",
      });
      expect(ada.status).toBe(200);
      expect(beau.body.room.occupants).toHaveLength(2);
      expect(beau.body.room.name).toBe("Ada's spot");
      const seen = await call(handler, "GET", "/api/weixnet/space?owner=ada");
      expect(seen.body.room.chat.at(-1).text).toBe("in the door");
      expect(seen.body.room.furniture[0].kind).toBe("plant");
      const list = await call(handler, "GET", "/api/weixnet/space");
      expect(list.body.rooms.map((row) => row.owner)).toContain("ada");

      const next = createApiHandler({ LINK_SPACE_FILE: file }, { development: true });
      const again = await call(next, "GET", "/api/weixnet/space?owner=ada");
      expect(again.body.room.furniture).toHaveLength(1);
      expect(again.body.room.occupants).toHaveLength(2);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
