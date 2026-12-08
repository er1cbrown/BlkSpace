import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadYardLesson, saveYardLesson } from "@/lib/yard-lesson";

const hostedPost = vi.hoisted(() => vi.fn());
vi.mock("@/lib/hosted-api", () => ({ hostedPost }));

describe("yard lesson", () => {
  beforeEach(() => {
    hostedPost.mockReset();
  });

  it("marks Markets 101 finished for the signed-in handle", async () => {
    hostedPost.mockResolvedValue(
      Response.json({
        ok: true,
        mark: { handle: "ada_yard", lesson: "markets-101" },
      }),
    );
    await saveYardLesson("ada_yard");
    expect(hostedPost).toHaveBeenCalledWith("/api/yards/lesson", {
      handle: "ada_yard",
      lesson: "markets-101",
    });
  });

  it("shows the mark left by the other browser", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          ok: true,
          finished: [
            {
              handle: "ada_yard",
              lesson: "markets-101",
              finishedAt: "2026-12-07T00:00:00.000Z",
            },
          ],
        }),
      ),
    );
    try {
      await expect(loadYardLesson()).resolves.toEqual([
        expect.objectContaining({ handle: "ada_yard", lesson: "markets-101" }),
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
