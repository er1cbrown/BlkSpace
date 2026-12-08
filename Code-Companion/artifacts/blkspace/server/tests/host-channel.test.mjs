import { describe, expect, test } from "bun:test";
import {
  openHostChannel,
  publishRace,
  publishRaceProgress,
  publishScroll,
  resetHostChannels,
} from "../host-channel.mjs";

function fakeResponse() {
  const chunks = [];
  return {
    chunks,
    writableEnded: false,
    writeHead() {},
    write(body) {
      chunks.push(body);
    },
    end() {
      this.writableEnded = true;
    },
    on() {},
  };
}

describe("host channel", () => {
  test("a race frame reaches the yard and leaves the verse off the stream", () => {
    resetHostChannels();
    const host = fakeResponse();
    const other = fakeResponse();
    openHostChannel(host, "desk");
    openHostChannel(other, "other");
    const sent = publishRace({
      id: "race-1",
      yardId: "desk",
      status: "open",
      startedAt: "2026-12-08T00:00:00.000Z",
      winnerHandle: "",
      hostHandle: "ada",
      verseText: "In the beginning",
      entries: [{ handle: "ada", progress: 4, finishedAt: "" }],
    });
    expect(sent).toBe(1);
    const frame = host.chunks.join("");
    expect(frame).toContain("event: race");
    expect(frame).toContain("race-1");
    expect(frame).not.toContain("In the beginning");
    expect(other.chunks.join("")).not.toContain("race-1");
    resetHostChannels();
  });

  test("progress names the racer and a scroll line stays on its yard", () => {
    resetHostChannels();
    const host = fakeResponse();
    openHostChannel(host, "desk");
    publishRaceProgress({
      yardId: "desk",
      raceId: "race-1",
      handle: "ada",
      progress: 12,
    });
    publishScroll({
      id: 3,
      yardId: "desk",
      channelId: "general",
      handle: "ada",
      pubkey: "secret",
      body: "hello",
      createdAt: "2026-12-08T00:00:00.000Z",
    });
    const frame = host.chunks.join("");
    expect(frame).toContain('"handle":"ada"');
    expect(frame).toContain('"progress":12');
    expect(frame).toContain('"channel":"scroll"');
    expect(frame).toContain("hello");
    expect(frame).not.toContain("secret");
    resetHostChannels();
  });

  test("a bad yard name is refused before the stream opens", () => {
    expect(() => openHostChannel(fakeResponse(), "x")).toThrow(/Choose a yard/);
  });
});
