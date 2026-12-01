/** Waze-style yard reports. People mark the road. There is no camera video. */

import type { LonLat } from "@/lib/deck-map";
import { metersBetween } from "@/lib/deck-search";

export const REPORTS_KEY = "blkspace.deck-reports";
export const REPORT_TTL_MS = 45 * 60 * 1000;
export const TRAVEL_REPORT_KIND = 30473;

export const REPORT_TYPES = [
  "police",
  "camera",
  "crash",
  "hazard",
  "jam",
  "closed",
] as const;

export type ReportType = (typeof REPORT_TYPES)[number];

export type TravelReport = {
  id: string;
  type: ReportType;
  point: LonLat;
  at: number;
};

const LABELS: Record<ReportType, string> = {
  police: "Police",
  camera: "Camera",
  crash: "Crash",
  hazard: "Hazard",
  jam: "Traffic",
  closed: "Closed",
};

const MARKS: Record<ReportType, string> = {
  police: "P",
  camera: "C",
  crash: "X",
  hazard: "!",
  jam: "T",
  closed: "⊘",
};

const HINTS: Record<ReportType, string> = {
  police: "Slow down. Cop or stop ahead.",
  camera: "Camera on the road. OSM pin or a yard report, no live feed.",
  crash: "Crash. Expect delay or a blocked lane.",
  hazard: "Hazard in the road. Debris, animal, or ice.",
  jam: "Traffic backup. Give extra time.",
  closed: "Road closed. Reroute if this is on your path.",
};

export const REPORT_FILL: Record<ReportType, string> = {
  police: "#60a5fa",
  camera: "#facc15",
  crash: "#f87171",
  hazard: "#fb923c",
  jam: "#c084fc",
  closed: "#ef4444",
};

export function reportLabel(type: ReportType): string {
  return LABELS[type];
}

export function reportMark(type: ReportType): string {
  return MARKS[type];
}

export function reportHint(type: ReportType): string {
  return HINTS[type];
}

export function isReportType(value: string): value is ReportType {
  return (REPORT_TYPES as readonly string[]).includes(value);
}

export function coarsePoint(point: LonLat): LonLat {
  return {
    lat: Number(point.lat.toFixed(3)),
    lon: Number(point.lon.toFixed(3)),
  };
}

export function pruneReports(
  reports: readonly TravelReport[],
  now = Date.now(),
): TravelReport[] {
  return reports.filter((report) => now - report.at < REPORT_TTL_MS);
}

export function addReport(
  reports: readonly TravelReport[],
  type: ReportType,
  point: LonLat,
  now = Date.now(),
): TravelReport[] {
  const snapped = coarsePoint(point);
  const next = pruneReports(reports, now).filter(
    (report) =>
      !(
        report.type === type &&
        report.point.lat === snapped.lat &&
        report.point.lon === snapped.lon
      ),
  );
  next.push({
    id: `${type}:${snapped.lat},${snapped.lon}:${now}`,
    type,
    point: snapped,
    at: now,
  });
  return next;
}

export function reportsNear(
  reports: readonly TravelReport[],
  at: LonLat,
  meters = 400,
  now = Date.now(),
): TravelReport[] {
  return pruneReports(reports, now).filter(
    (report) => metersBetween(at, report.point) <= meters,
  );
}

export function parseReportList(parsed: unknown): TravelReport[] {
  const rows = Array.isArray(parsed)
    ? parsed
    : parsed &&
        typeof parsed === "object" &&
        Array.isArray((parsed as { reports?: unknown }).reports)
      ? (parsed as { reports: unknown[] }).reports
      : [];
  const reports: TravelReport[] = [];
  for (const item of rows) {
    if (!item || typeof item !== "object") continue;
    const record = item as {
      id?: unknown;
      type?: unknown;
      at?: unknown;
      lat?: unknown;
      lon?: unknown;
      point?: { lat?: unknown; lon?: unknown };
    };
    if (typeof record.type !== "string" || !isReportType(record.type)) continue;
    const lat = Number(record.point?.lat ?? record.lat);
    const lon = Number(record.point?.lon ?? record.lon);
    const at = Number(record.at);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) continue;
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) continue;
    if (!Number.isFinite(at)) continue;
    reports.push({
      id:
        typeof record.id === "string"
          ? record.id
          : `${record.type}:${lat},${lon}:${at}`,
      type: record.type,
      point: { lat, lon },
      at,
    });
  }
  return pruneReports(reports);
}

export function mergeReports(
  local: readonly TravelReport[],
  house: readonly TravelReport[],
): TravelReport[] {
  const byId = new Map<string, TravelReport>();
  for (const report of [...local, ...house]) {
    const prev = byId.get(report.id);
    if (!prev || report.at >= prev.at) byId.set(report.id, report);
  }
  return pruneReports([...byId.values()]).sort((a, b) => b.at - a.at);
}

export function loadReports(storage: {
  getItem(key: string): string | null;
}): TravelReport[] {
  try {
    const raw = storage.getItem(REPORTS_KEY);
    if (!raw) return [];
    return parseReportList(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}

export function reportEventContent(report: TravelReport): string {
  return JSON.stringify({
    type: report.type,
    lat: report.point.lat,
    lon: report.point.lon,
    at: report.at,
  });
}
