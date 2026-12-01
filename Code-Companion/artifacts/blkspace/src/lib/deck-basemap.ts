/** OSM Mapnik tiles. No API key. Carto watermarks without a key. */

import type { LonLat } from "@/lib/deck-map";

export const DEFAULT_MAP_STYLE =
  "https://tiles.openfreemap.org/styles/bright";

export const DEFAULT_RASTER_TILES =
  "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

export const BASEMAP_ATTRIBUTION = "© OpenStreetMap contributors";

export const RASTER_STYLE = {
  version: 8 as const,
  name: "blkspace-roads",
  glyphs: "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
  sources: {
    osm: {
      type: "raster" as const,
      tiles: [DEFAULT_RASTER_TILES],
      tileSize: 256,
      attribution: BASEMAP_ATTRIBUTION,
    },
  },
  layers: [
    {
      id: "osm",
      type: "raster" as const,
      source: "osm",
    },
  ],
};

export function canUseMapLibre(): boolean {
  return false;
}

export function isFinitePoint(point: LonLat | null | undefined): point is LonLat {
  return Boolean(
    point &&
      Number.isFinite(point.lat) &&
      Number.isFinite(point.lon) &&
      point.lat >= -90 &&
      point.lat <= 90 &&
      point.lon >= -180 &&
      point.lon <= 180,
  );
}

export const ATLANTA: LonLat = { lon: -84.3905, lat: 33.751 };
