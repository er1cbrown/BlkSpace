import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadYardSong, saveSharedSongName, songNameOnly } from "@/lib/yard-song";

const hostedPost = vi.hoisted(() => vi.fn());
vi.mock("@/lib/hosted-api", () => ({ hostedPost }));

describe("yard song", () => {
  beforeEach(() => {
    hostedPost.mockReset();
  });

  it("sends the track name and leaves the audio out", async () => {
    hostedPost.mockResolvedValue(
      Response.json({
        ok: true,
        song: { handle: "ada_yard", trackName: "Yard Anthem" },
      }),
    );
    expect(songNameOnly("  Yard Anthem  ")).toBe("Yard Anthem");
    await saveSharedSongName("ada_yard", "Yard Anthem");
    expect(hostedPost).toHaveBeenCalledWith("/api/yards/song", {
      handle: "ada_yard",
      trackName: "Yard Anthem",
    });
  });

  it("shows the name left by the other browser", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          ok: true,
          song: {
            handle: "ada_yard",
            trackName: "Yard Anthem",
            updatedAt: "2026-12-07T00:00:00.000Z",
          },
        }),
      ),
    );
    try {
      await expect(loadYardSong("ada_yard")).resolves.toMatchObject({
        trackName: "Yard Anthem",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
