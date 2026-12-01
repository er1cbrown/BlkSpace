import { describe, expect, it } from "vitest";
import {
  remainDurationS,
  remainingLine,
  routeProgress,
  shouldRefreshRoute,
} from "@/lib/deck-travel";
import type { DeckRoute } from "@/lib/deck-map";

describe("route progress", () => {
  const line = [
    { lon: -84.39, lat: 33.75 },
    { lon: -84.385, lat: 33.75 },
    { lon: -84.38, lat: 33.75 },
  ];

  it("puts you at the start, then near the end, with time left", () => {
    const start = routeProgress(line, line[0]!);
    expect(start?.fraction).toBe(0);
    expect(start?.remainM).toBeGreaterThan(800);
    const end = routeProgress(line, line[2]!);
    expect(end?.fraction).toBe(1);
    expect(end?.remainM).toBe(0);
    expect(remainingLine(line, line[1]!)[0]).toEqual(line[1]);
    expect(remainingLine(line, line[1]!).length).toBe(2);
    const route: DeckRoute = {
      line,
      distanceM: 1000,
      durationS: 120,
      steps: [],
    };
    expect(remainDurationS(route, 500)).toBe(60);
    expect(start?.offRouteM).toBe(0);
    expect(
      shouldRefreshRoute({
        line,
        at: { lon: -84.39, lat: 34.1 },
        lastRoutedAt: 0,
        now: 10_000,
      }),
    ).toBe(true);
    expect(
      shouldRefreshRoute({
        line,
        at: line[1]!,
        lastRoutedAt: 0,
        now: 10_000,
      }),
    ).toBe(false);
  });
});
