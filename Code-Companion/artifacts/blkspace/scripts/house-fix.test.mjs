import { describe, expect, it } from "bun:test";
import { parseWindowsLine, tpvFromWindows } from "./house-fix.mjs";

describe("house fix", () => {
  const now = new Date("2026-12-20T18:00:00.000Z");

  it("turns a Windows location into a 2D gpsd fix", () => {
    expect(tpvFromWindows({ lat: 36.07248, lon: -86.92101, acc: 108 }, now)).toEqual({
      class: "TPV",
      mode: 2,
      lat: 36.07248,
      lon: -86.92101,
      time: "2026-12-20T18:00:00.000Z",
    });
  });

  it("marks a sample with altitude as a 3D fix", () => {
    expect(tpvFromWindows({ lat: 36.07, lon: -86.92, alt: 170 }, now).mode).toBe(3);
  });

  it("keeps a denied or broken sample as no lock", () => {
    expect(tpvFromWindows({ denied: true }, now).mode).toBe(0);
    expect(parseWindowsLine("not json", now)).toBeNull();
    expect(parseWindowsLine('{"lat":99,"lon":0}', now)?.mode).toBe(0);
  });
});
