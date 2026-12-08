import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  httpsMediaLink,
  loadYardLinks,
  saveSharedLinks,
} from "@/lib/yard-links";

const hostedPost = vi.hoisted(() => vi.fn());
vi.mock("@/lib/hosted-api", () => ({ hostedPost }));

const photo = "https://media.example.test/yard.jpg";
const audio = "https://media.example.test/anthem.mp3";

describe("yard links", () => {
  beforeEach(() => {
    hostedPost.mockReset();
  });

  it("sends the https links and leaves the files out", async () => {
    expect(httpsMediaLink(`  ${photo}  `)).toBe(photo);
    expect(httpsMediaLink("data:image/png;base64,aaaa")).toBe("");
    expect(httpsMediaLink("http://media.example.test/yard.jpg")).toBe("");
    hostedPost.mockResolvedValue(
      Response.json({
        ok: true,
        links: { handle: "ada_yard", photos: [photo], audioUrl: audio },
      }),
    );
    await saveSharedLinks("ada_yard", { photos: [photo] });
    expect(hostedPost).toHaveBeenCalledWith("/api/yards/links", {
      handle: "ada_yard",
      photos: [photo],
    });
    await expect(
      saveSharedLinks("ada_yard", {
        photos: ["data:image/png;base64,aaaa"],
      }),
    ).rejects.toThrow(/https link/);
    expect(hostedPost).toHaveBeenCalledTimes(1);
  });

  it("shows the links left by the other browser", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          ok: true,
          links: {
            handle: "ada_yard",
            photos: [photo],
            audioUrl: audio,
            trackName: "anthem",
            updatedAt: "2026-12-07T00:00:00.000Z",
          },
        }),
      ),
    );
    try {
      await expect(loadYardLinks("ada_yard")).resolves.toMatchObject({
        photos: [photo],
        audioUrl: audio,
        trackName: "anthem",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
