import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test } from "bun:test";
import { createTravelReports } from "../travel-reports.mjs";
import { createMapPaths, mapDocument, readMapDir } from "../map-paths.mjs";

describe("yard map paths", () => {
  test("the pin list is one object, and each lane only carries that file", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "yard-map-"));
    const travel = createTravelReports({ file: path.join(dir, "local.json") });
    travel.add({ type: "hazard", lat: 33.75, lon: -84.39 });
    const maps = createMapPaths({
      dir,
      commandOnPath: (name) => name === "sendme" || name === "rncp" || name === "rnsd",
      configExists: () => true,
      share: async () => ({ output: "sendme receive blobticket" }),
      sendRns: async () => ({ code: 0 }),
    });
    expect(maps.status().lanes).toEqual({ local: true, sendme: true, rns: true });
    const sent = await maps.publish(travel.list(), { lane: "sendme" });
    expect(sent.ticket).toBe("blobticket");
    const doc = JSON.parse(readFileSync(path.join(dir, "yard-map.json"), "utf8"));
    expect(doc.object).toBe("blkspace.yard-map");
    expect(doc.tags).toContain("t:blkspace");
    expect(doc.reports).toHaveLength(1);
    const rns = await maps.publish(travel.list(), {
      lane: "rns",
      dest: "c7c8d3d9e3a69bcfda9ea6fde0f8632b",
    });
    expect(rns.lane).toBe("rns");
    const incoming = await readMapDir(dir);
    travel.merge(incoming);
    expect(travel.list()).toHaveLength(1);
    expect(mapDocument([]).tags).toHaveLength(3);
  });

  test("a missing lane leaves the map on this house", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "yard-map-"));
    const maps = createMapPaths({
      dir,
      commandOnPath: () => false,
      configExists: () => false,
    });
    expect(maps.status().lanes.sendme).toBe(false);
    await expect(maps.publish([], { lane: "sendme" })).rejects.toThrow(/stays here/);
  });
});
