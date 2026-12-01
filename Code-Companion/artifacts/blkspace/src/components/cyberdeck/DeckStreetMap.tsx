import { useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { DeckMapCanvas } from "@/components/cyberdeck/DeckMapCanvas";
import {
  ATLANTA,
  BASEMAP_ATTRIBUTION,
  canUseMapLibre,
  DEFAULT_RASTER_TILES,
  isFinitePoint,
  RASTER_STYLE,
} from "@/lib/deck-basemap";
import type { LonLat } from "@/lib/deck-map";
import type { Poi } from "@/lib/deck-search";
import { headingAlong, isCameraPoi } from "@/lib/deck-travel";
import { reportMark, type TravelReport } from "@/lib/deck-reports";

type Props = {
  from: LonLat | null;
  to: LonLat | null;
  via?: LonLat[];
  line: LonLat[];
  roads?: LonLat[][];
  pois?: Poi[];
  reports?: TravelReport[];
  heading?: number | null;
  follow?: boolean;
  tileTemplate: string;
  onPick: (point: LonLat) => void;
};

function featurePoint(id: string, point: LonLat, extra: Record<string, string> = {}) {
  if (!isFinitePoint(point)) return null;
  return {
    type: "Feature" as const,
    id,
    geometry: { type: "Point" as const, coordinates: [point.lon, point.lat] },
    properties: extra,
  };
}

function lineCollection(line: LonLat[]) {
  const coordinates = line
    .filter(isFinitePoint)
    .map((point) => [point.lon, point.lat]);
  return {
    type: "FeatureCollection" as const,
    features:
      coordinates.length > 1
        ? [
            {
              type: "Feature" as const,
              geometry: {
                type: "LineString" as const,
                coordinates,
              },
              properties: {},
            },
          ]
        : [],
  };
}

export function DeckStreetMap(props: Props) {
  const liveHeading =
    props.heading ??
    (props.from && props.line.length > 1
      ? headingAlong(props.line, props.from)
      : null);
  const live = { ...props, heading: liveHeading };
  if (!canUseMapLibre()) {
    return (
      <DeckMapCanvas
        {...live}
        tileTemplate={props.tileTemplate || DEFAULT_RASTER_TILES}
      />
    );
  }
  return <MapLibreDeck {...live} />;
}

function MapLibreDeck({
  from,
  to,
  via = [],
  line,
  pois = [],
  reports = [],
  heading = null,
  follow = false,
  onPick,
}: Props) {
  const host = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const start = isFinitePoint(from) ? from : ATLANTA;
    const map = new maplibregl.Map({
      container: node,
      style: RASTER_STYLE,
      center: [start.lon, start.lat],
      zoom: isFinitePoint(from) || isFinitePoint(to) ? 15 : 13,
      attributionControl: { compact: true },
    });
    const resize = () => map.resize();
    requestAnimationFrame(resize);
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(resize);
    observer?.observe(node);
    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "bottom-right");
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 100 }), "bottom-left");
    map.on("click", (event) => {
      pick.current({ lon: event.lngLat.lng, lat: event.lngLat.lat });
    });
    map.on("load", () => {
      map.addSource("deck-route", { type: "geojson", data: lineCollection([]) });
      map.addLayer({
        id: "deck-route-line",
        type: "line",
        source: "deck-route",
        paint: {
          "line-color": "#0ea5e9",
          "line-width": 8,
        },
      });
      map.addSource("deck-pins", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "deck-pins-circle",
        type: "circle",
        source: "deck-pins",
        paint: {
          "circle-radius": ["case", ["==", ["get", "kind"], "car"], 8, 6],
          "circle-color": [
            "match",
            ["get", "kind"],
            "car",
            "#4ade80",
            "end",
            "#f97316",
            "via",
            "#e7e5e4",
            "fuel",
            "#fb923c",
            "camera",
            "#eab308",
            "police",
            "#60a5fa",
            "crash",
            "#f87171",
            "hazard",
            "#fb923c",
            "jam",
            "#c084fc",
            "#64748b",
          ],
          "circle-stroke-width": 1,
          "circle-stroke-color": "#0f172a",
        },
      });
      map.addLayer({
        id: "deck-pins-label",
        type: "symbol",
        source: "deck-pins",
        minzoom: 13,
        layout: {
          "text-field": ["get", "label"],
          "text-size": 11,
          "text-offset": [0, 1.1],
          "text-anchor": "top",
        },
        paint: {
          "text-color": "#0f172a",
          "text-halo-color": "#f8fafc",
          "text-halo-width": 1.2,
        },
      });
    });
    mapRef.current = map;
    return () => {
      observer?.disconnect();
      map.remove();
      mapRef.current = null;
    };
    // Mount once; overlays update in the next effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const paint = () => {
      map.resize();
      if (!map.getSource("deck-route")) {
        map.addSource("deck-route", { type: "geojson", data: lineCollection([]) });
        map.addLayer({
          id: "deck-route-line",
          type: "line",
          source: "deck-route",
          paint: {
            "line-color": "#0ea5e9",
            "line-width": 8,
          },
        });
      }
      if (!map.getSource("deck-pins")) {
        map.addSource("deck-pins", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
        map.addLayer({
          id: "deck-pins-circle",
          type: "circle",
          source: "deck-pins",
          paint: {
            "circle-radius": ["case", ["==", ["get", "kind"], "car"], 8, 6],
            "circle-color": "#4ade80",
            "circle-stroke-width": 1,
            "circle-stroke-color": "#0f172a",
          },
        });
      }
      const route = map.getSource("deck-route") as maplibregl.GeoJSONSource | undefined;
      const pins = map.getSource("deck-pins") as maplibregl.GeoJSONSource | undefined;
      if (!route || !pins || !("setData" in route) || !("setData" in pins)) return;
      route.setData(lineCollection(line));
      const features = [
        ...pois.map((poi) =>
          featurePoint(`poi-${poi.name}-${poi.lat}`, poi, {
            kind: isCameraPoi(poi) ? "camera" : poi.kind,
            label: poi.name,
          }),
        ),
        ...reports.map((report) =>
          featurePoint(report.id, report.point, {
            kind: report.type,
            label: reportMark(report.type),
          }),
        ),
        ...via.map((point, index) =>
          featurePoint(`via-${index}`, point, { kind: "via", label: "" }),
        ),
        featurePoint("end", to ?? { lat: Number.NaN, lon: Number.NaN }, {
          kind: "end",
          label: "End",
        }),
        featurePoint("car", from ?? { lat: Number.NaN, lon: Number.NaN }, {
          kind: "car",
          label: "You",
        }),
      ].filter((feature): feature is NonNullable<typeof feature> => feature !== null);
      pins.setData({ type: "FeatureCollection", features });
      if (follow && isFinitePoint(from)) {
        map.easeTo({
          center: [from.lon, from.lat],
          zoom: Math.max(map.getZoom(), 16),
          bearing: heading ?? map.getBearing(),
          duration: 400,
        });
      } else {
        const focus = (line.length > 1 ? line : [from, to]).filter(isFinitePoint);
        if (focus.length >= 2) {
          const bounds = new maplibregl.LngLatBounds(
            [focus[0]!.lon, focus[0]!.lat],
            [focus[0]!.lon, focus[0]!.lat],
          );
          for (const point of focus) bounds.extend([point.lon, point.lat]);
          map.fitBounds(bounds, { padding: 48, maxZoom: 16, duration: 400 });
        } else if (isFinitePoint(from)) {
          map.easeTo({
            center: [from.lon, from.lat],
            zoom: Math.max(map.getZoom(), 15),
          });
        }
      }
      map.resize();
    };
    if (map.isStyleLoaded()) paint();
    else map.once("load", paint);
  }, [from, to, via, line, pois, reports, follow, heading]);

  return (
    <div className="relative h-full min-h-[480px] w-full">
      <div
        ref={host}
        className="absolute inset-0 h-full w-full"
        aria-label="Route map"
        role="application"
      />
      <p className="pointer-events-none absolute bottom-1 left-1/2 z-10 -translate-x-1/2 rounded bg-background/80 px-2 text-[10px] text-muted-foreground">
        {BASEMAP_ATTRIBUTION}
      </p>
    </div>
  );
}
