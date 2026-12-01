import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  addReport,
  isReportType,
  mergeReports,
  parseReportList,
} from "../src/lib/deck-reports.ts";

const MAX = 80;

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
    merge(rows) {
      reports = mergeReports(reports, parseReportList(rows));
      save();
      return reports;
    },
  };
}
