import { describe, expect, it } from "vitest";
import {
  addReport,
  coarsePoint,
  loadReports,
  mergeReports,
  pruneReports,
  reportEventContent,
  reportHint,
  reportsNear,
  REPORT_TTL_MS,
  REPORTS_KEY,
} from "@/lib/deck-reports";

describe("yard travel reports", () => {
  it("snaps a pin and drops a duplicate police mark at the same corner", () => {
    const here = { lat: 33.75123, lon: -84.39088 };
    const first = addReport([], "police", here, 1_000);
    expect(first[0]?.point).toEqual(coarsePoint(here));
    const again = addReport(first, "police", here, 2_000);
    expect(again).toHaveLength(1);
    expect(again[0]?.at).toBe(2_000);
    expect(JSON.parse(reportEventContent(again[0]!)).type).toBe("police");
  });

  it("forgets a mark after forty-five minutes and keeps a camera that is still live", () => {
    const now = REPORT_TTL_MS + 10;
    const kept = pruneReports(
      [
        {
          id: "old",
          type: "police",
          point: { lat: 33.75, lon: -84.39 },
          at: 0,
        },
        {
          id: "live",
          type: "camera",
          point: { lat: 33.751, lon: -84.391 },
          at: now - 60_000,
        },
      ],
      now,
    );
    expect(kept.map((report) => report.id)).toEqual(["live"]);
    expect(
      reportsNear(kept, { lat: 33.751, lon: -84.391 }, 400, now).map(
        (report) => report.type,
      ),
    ).toEqual(["camera"]);
  });

  it("loads only reports that still have a place and a type", () => {
    const storage = {
      getItem(key: string) {
        expect(key).toBe(REPORTS_KEY);
        return JSON.stringify([
          {
            type: "jam",
            point: { lat: 33.75, lon: -84.39 },
            at: Date.now(),
          },
          { type: "flock-feed", point: { lat: 33.75, lon: -84.39 }, at: Date.now() },
        ]);
      },
    };
    expect(loadReports(storage).map((report) => report.type)).toEqual(["jam"]);
  });

  it("merges a house pin with the phone copy", () => {
    const now = Date.now();
    const local = addReport([], "jam", { lat: 33.75, lon: -84.39 }, now);
    const house = addReport([], "police", { lat: 33.751, lon: -84.391 }, now);
    expect(mergeReports(local, house).map((row) => row.type).sort()).toEqual([
      "jam",
      "police",
    ]);
  });

  it("tells a driver what a closed road and a police stop mean", () => {
    expect(reportHint("closed")).toMatch(/closed/i);
    expect(reportHint("police")).toMatch(/cop/i);
    expect(reportHint("hazard")).toMatch(/hazard/i);
  });
});
