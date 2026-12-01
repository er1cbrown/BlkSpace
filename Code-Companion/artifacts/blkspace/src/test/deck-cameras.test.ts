import { describe, expect, it } from "vitest";
import { cameraBlurb, nearestPoi, poisFromJson, searchPois } from "@/lib/deck-search";

describe("camera metadata for travelers", () => {
  const pois = poisFromJson([
    {
      name: "Street camera · MLK",
      lat: 33.7493,
      lon: -84.3872,
      kind: "camera",
      cameraType: "alpr",
      operator: "OSM",
      direction: "east",
    },
    { name: "Shell", lat: 33.75, lon: -84.39, kind: "fuel" },
  ]);

  it("keeps OSM ALPR tags and finds flock/alpr as camera search", () => {
    expect(cameraBlurb(pois[0]!)).toContain("ALPR");
    expect(cameraBlurb(pois[0]!)).toContain("no feed");
    expect(searchPois(pois, { q: "flock", near: { lat: 33.75, lon: -84.39 }, limit: 3 }).map((hit) => hit.name)).toEqual([
      "Street camera · MLK",
    ]);
    expect(nearestPoi(pois, { lat: 33.7493, lon: -84.3872 }, 40)?.cameraType).toBe("alpr");
  });
});
