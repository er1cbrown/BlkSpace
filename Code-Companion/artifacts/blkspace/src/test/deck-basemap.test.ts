import { describe, expect, it } from "vitest";
import {
  BASEMAP_ATTRIBUTION,
  canUseMapLibre,
  DEFAULT_RASTER_TILES,
  isFinitePoint,
  RASTER_STYLE,
} from "@/lib/deck-basemap";

describe("basemap", () => {
  it("uses OSM tiles with no API key, and drops NaN pins", () => {
    expect(RASTER_STYLE.sources.osm.tiles[0]).toBe(DEFAULT_RASTER_TILES);
    expect(DEFAULT_RASTER_TILES).toContain("openstreetmap.org");
    expect(DEFAULT_RASTER_TILES).not.toContain("carto");
    expect(BASEMAP_ATTRIBUTION).toContain("OpenStreetMap");
    expect(canUseMapLibre()).toBe(false); // canvas draws the route; MapLibre is off until the pane is stable.
    expect(isFinitePoint({ lat: Number.NaN, lon: -84 })).toBe(false);
    expect(isFinitePoint({ lat: 33.75, lon: -84.39 })).toBe(true);
  });
});
