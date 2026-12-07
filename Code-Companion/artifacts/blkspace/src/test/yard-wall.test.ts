import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadYardWall, saveYardWallNote } from "@/lib/yard-wall";

const hostedPost = vi.hoisted(() => vi.fn());
vi.mock("@/lib/hosted-api", () => ({ hostedPost }));

describe("yard wall", () => {
  beforeEach(() => {
    localStorage.clear();
    hostedPost.mockReset();
  });

  it("sends the page handle and the writer", async () => {
    localStorage.setItem("blkspace_handle", "beau_yard");
    hostedPost.mockResolvedValue(
      Response.json({
        ok: true,
        note: {
          id: 1,
          wallHandle: "ada_yard",
          authorHandle: "beau_yard",
          content: "Come through.",
          approved: true,
        },
      }),
    );
    await saveYardWallNote("ada_yard", "Come through.");
    expect(hostedPost).toHaveBeenCalledWith(
      "/api/yards/wall",
      expect.objectContaining({
        wallHandle: "ada_yard",
        handle: "beau_yard",
        content: "Come through.",
      }),
    );
  });

  it("shows the note left by the other browser", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          ok: true,
          notes: [
            {
              id: 2,
              wallHandle: "ada_yard",
              authorHandle: "beau_yard",
              authorDisplayName: "beau_yard",
              content: "Come through.",
              createdAt: "2026-12-07T00:00:00.000Z",
              approved: true,
            },
          ],
        }),
      ),
    );
    try {
      await expect(loadYardWall("ada_yard")).resolves.toMatchObject([
        { authorHandle: "beau_yard", content: "Come through.", approved: true },
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
