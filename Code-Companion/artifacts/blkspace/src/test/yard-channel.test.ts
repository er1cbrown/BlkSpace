import { beforeEach, describe, expect, it, vi } from "vitest";
import { listYardChannelLines, postYardChannelLine } from "@/lib/yard-channel";

const hostedPost = vi.hoisted(() => vi.fn());
vi.mock("@/lib/hosted-api", () => ({ hostedPost }));

describe("yard channel scroll", () => {
  beforeEach(() => {
    localStorage.clear();
    hostedPost.mockReset();
  });

  it("sends the handle into the channel", async () => {
    localStorage.setItem("blkspace_handle", "ada");
    hostedPost.mockResolvedValue(
      Response.json({
        ok: true,
        line: {
          id: 1,
          yardId: "tsu",
          channelId: "general",
          handle: "ada",
          body: "Lab at 7",
          createdAt: "2026-12-06T00:00:00.000Z",
        },
      }),
    );
    await postYardChannelLine("tsu", "#general", "Lab at 7");
    expect(hostedPost).toHaveBeenCalledWith(
      "/api/yards/channels/lines",
      expect.objectContaining({
        yardId: "tsu",
        channelId: "general",
        handle: "ada",
        body: "Lab at 7",
      }),
    );
  });

  it("shows a line left in #general by the other browser", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          ok: true,
          lines: [
            {
              id: 2,
              yardId: "tsu",
              channelId: "general",
              handle: "beau",
              body: "I'll be there",
              createdAt: "2026-12-06T00:00:00.000Z",
            },
          ],
        }),
      ),
    );
    try {
      await expect(listYardChannelLines("tsu", "general")).resolves.toMatchObject([
        { handle: "beau", body: "I'll be there" },
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
