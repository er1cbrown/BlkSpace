import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const TYPES = new Set(["police", "camera", "crash", "hazard", "jam", "closed"]);
const TTL_MS = 45 * 60 * 1000;
const MAX = 80;

function isReportType(value) {
  return TYPES.has(String(value));
}

function prune(reports, now = Date.now()) {
  return reports.filter((row) => now - row.at < TTL_MS);
}

function parseReportList(parsed) {
  const rows = Array.isArray(parsed)
    ? parsed
    : parsed && Array.isArray(parsed.reports)
      ? parsed.reports
      : [];
  const reports = [];
  for (const item of rows) {
    if (!item || typeof item !== "object") continue;
    if (!isReportType(item.type)) continue;
    const lat = Number(item.point?.lat ?? item.lat);
    const lon = Number(item.point?.lon ?? item.lon);
    const at = Number(item.at);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) continue;
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) continue;
    if (!Number.isFinite(at)) continue;
    reports.push({
      id:
        typeof item.id === "string"
          ? item.id
          : `${item.type}:${lat},${lon}:${at}`,
      type: item.type,
      point: { lat, lon },
      at,
    });
  }
  return prune(reports);
}

function addReport(reports, type, point, now = Date.now()) {
  const lat = Number(point.lat.toFixed(3));
  const lon = Number(point.lon.toFixed(3));
  const next = prune(reports, now).filter(
    (row) =>
      !(
        row.type === type &&
        row.point.lat === lat &&
        row.point.lon === lon
      ),
  );
  next.push({
    id: `${type}:${lat},${lon}:${now}`,
    type,
    point: { lat, lon },
    at: now,
  });
  return next;
}

export function createTravelReports({ file } = {}) {
  let reports = [];

  function load() {
    if (!file || !existsSync(file)) return;
    try {
      const raw = JSON.parse(readFileSync(file, "utf8"));
      reports = parseReportList(Array.isArray(raw) ? raw : raw.reports);
    } catch {
      reports = [];
    }
  }

  function save() {
    if (!file) return;
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify({ reports }, null, 2));
    } catch {
      /* disk */
    }
  }

  load();

  return {
    list() {
      reports = parseReportList(reports);
      return reports;
    },
    merge(incoming) {
      const extra = parseReportList(incoming);
      for (const row of extra) {
        if (reports.some((have) => have.id === row.id)) continue;
        reports.push(row);
      }
      reports = prune(reports);
      if (reports.length > MAX) reports = reports.slice(-MAX);
      save();
      return reports;
    },
    add(input) {
      const type = String(input?.type || "");
      if (!isReportType(type)) return null;
      const lat = Number(input.lat ?? input.point?.lat);
      const lon = Number(input.lon ?? input.point?.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      reports = addReport(reports, type, { lat, lon });
      if (reports.length > MAX) reports = reports.slice(-MAX);
      save();
      return reports[reports.length - 1] || null;
    },
  };
}
