import { describe, expect, it } from "vitest";
import { applyRaceFrame, type HostFrame } from "@/lib/host-channel";
import type { TypeverseRace } from "@/lib/typeverse-races";

function race(): TypeverseRace {
  return {
    id: "race-1",
    yardId: "desk",
    hostHandle: "ada",
    mode: "yard",
    difficulty: "match",
    verseRef: "John 1:1",
    verseText: "In the beginning",
    status: "open",
    winnerHandle: "",
    createdAt: "2026-12-08T00:00:00.000Z",
    startedAt: "",
    entries: [
      { handle: "ada", accuracy: 0, progress: 1, finishedAt: "", vehicle: null },
    ],
  };
}

describe("host channel frames", () => {
  it("moves the other racer and keeps the verse", () => {
    const frame: HostFrame = {
      channel: "race",
      raceId: "race-1",
      handle: "ada",
      progress: 9,
    };
    const next = applyRaceFrame(race(), frame);
    expect(next.verseText).toBe("In the beginning");
    expect(next.entries[0]?.progress).toBe(9);
  });

  it("adds the second racer when the join frame arrives", () => {
    const frame: HostFrame = {
      channel: "race",
      raceId: "race-1",
      startedAt: "2026-12-08T00:00:02.000Z",
      entries: [
        { handle: "ada", progress: 1, finishedAt: "" },
        { handle: "bea", progress: 0, finishedAt: "" },
      ],
    };
    const next = applyRaceFrame(race(), frame);
    expect(next.startedAt).toBe("2026-12-08T00:00:02.000Z");
    expect(next.entries.map((entry) => entry.handle)).toEqual(["ada", "bea"]);
  });
});
