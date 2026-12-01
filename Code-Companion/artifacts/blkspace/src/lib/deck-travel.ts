/** Travel HUD math. Roads, cars, and camera pins — not a live ALPR feed. */

import { metersBetween, type Poi } from "@/lib/deck-search";
import type { DeckRoute, LonLat } from "@/lib/deck-map";

export const CAMERA_KINDS = new Set([
  "camera",
  "surveillance",
  "speed_camera",
]);

export function isCameraPoi(poi: Pick<Poi, "kind" | "cameraType">): boolean {
  if (CAMERA_KINDS.has(poi.kind.trim().toLowerCase())) return true;
  return poi.cameraType === "alpr" || poi.cameraType === "speed";
}

export function headingDegrees(from: LonLat, to: LonLat): number {
  const lat1 = (from.lat * Math.PI) / 180;
  const lat2 = (to.lat * Math.PI) / 180;
  const dLon = ((to.lon - from.lon) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function headingAlong(line: LonLat[], at: LonLat | null): number | null {
  if (line.length < 2) return null;
  if (!at) {
    return headingDegrees(line[0]!, line[1]!);
  }
  let best = 0;
  let bestMeters = Infinity;
  for (let i = 0; i < line.length; i += 1) {
    const point = line[i]!;
    const meters = metersBetween(at, point);
    if (meters < bestMeters) {
      best = i;
      bestMeters = meters;
    }
  }
  const next = line[best + 1] ?? line[best]!;
  const prev = line[best - 1] ?? line[best]!;
  if (best === line.length - 1) return headingDegrees(prev, next);
  return headingDegrees(line[best]!, next);
}

export function camerasNear(
  pois: readonly Poi[],
  at: LonLat,
  meters = 400,
): Poi[] {
  return pois.filter(
    (poi) => isCameraPoi(poi) && metersBetween(at, poi) <= meters,
  );
}

export function formatSpeed(mps: number | null): string {
  if (mps === null || !Number.isFinite(mps) || mps < 0) return "—";
  const mph = mps * 2.236936;
  if (mph < 0.5) return "0 mph";
  return `${Math.round(mph)} mph`;
}

export function nextTurn(route: DeckRoute | null): string {
  if (!route || route.steps.length === 0) return "No turns yet.";
  const first = route.steps.find((step) => step.distanceM > 0) ?? route.steps[0];
  return first?.instruction ?? "No turns yet.";
}

export type RouteProgress = {
  traveledM: number;
  remainM: number;
  fraction: number;
  index: number;
  offRouteM: number;
};

export function routeProgress(line: LonLat[], at: LonLat): RouteProgress | null {
  if (line.length < 2) return null;
  let bestIndex = 0;
  let bestMeters = Infinity;
  for (let i = 0; i < line.length; i += 1) {
    const meters = metersBetween(at, line[i]!);
    if (meters < bestMeters) {
      bestIndex = i;
      bestMeters = meters;
    }
  }
  let traveledM = 0;
  for (let i = 1; i <= bestIndex; i += 1) {
    traveledM += metersBetween(line[i - 1]!, line[i]!);
  }
  let remainM = 0;
  for (let i = bestIndex + 1; i < line.length; i += 1) {
    remainM += metersBetween(line[i - 1]!, line[i]!);
  }
  const total = traveledM + remainM;
  const fraction = total <= 0 ? 1 : Math.min(1, Math.max(0, traveledM / total));
  return { traveledM, remainM, fraction, index: bestIndex, offRouteM: bestMeters };
}

export function liveNextTurn(route: DeckRoute, traveledM: number): string {
  let walked = 0;
  for (const step of route.steps) {
    if (walked + step.distanceM > traveledM + 8) return step.instruction;
    walked += step.distanceM;
  }
  return nextTurn(route);
}

export function shouldRefreshRoute(args: {
  line: LonLat[] | null;
  at: LonLat;
  lastRoutedAt: number;
  now: number;
  minIntervalMs?: number;
  offRouteM?: number;
}): boolean {
  if (args.now - args.lastRoutedAt < (args.minIntervalMs ?? 8000)) return false;
  if (!args.line || args.line.length < 2) return true;
  const progress = routeProgress(args.line, args.at);
  if (!progress) return true;
  return progress.offRouteM > (args.offRouteM ?? 80);
}

export function remainingLine(line: LonLat[], at: LonLat): LonLat[] {
  const progress = routeProgress(line, at);
  if (!progress) return line;
  const tail = line.slice(progress.index);
  if (tail.length === 0) return [at];
  if (tail[0] && metersBetween(at, tail[0]) < 2) return tail;
  return [at, ...tail.slice(1)];
}

export function remainDurationS(route: DeckRoute, remainM: number): number {
  if (route.distanceM <= 0) return 0;
  return Math.max(0, route.durationS * (remainM / route.distanceM));
}

export type RoadLine = LonLat[];

export function roadLinesFromGeoJSON(body: unknown): RoadLine[] {
  const features =
    body && typeof body === "object" && Array.isArray((body as { features?: unknown }).features)
      ? (body as { features: unknown[] }).features
      : Array.isArray(body)
        ? body
        : [];
  const lines: RoadLine[] = [];
  for (const feature of features) {
    if (!feature || typeof feature !== "object") continue;
    const geometry = (feature as { geometry?: { type?: unknown; coordinates?: unknown } }).geometry;
    if (geometry?.type !== "LineString" || !Array.isArray(geometry.coordinates)) continue;
    const line: LonLat[] = [];
    for (const pair of geometry.coordinates) {
      if (!Array.isArray(pair) || pair.length < 2) continue;
      const lon = Number(pair[0]);
      const lat = Number(pair[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      line.push({ lon, lat });
    }
    if (line.length >= 2) lines.push(line);
  }
  return lines;
}
