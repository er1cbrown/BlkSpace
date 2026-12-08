import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadYardFriends, saveSharedFriends } from "@/lib/yard-friends";

const hostedPost = vi.hoisted(() => vi.fn());
vi.mock("@/lib/hosted-api", () => ({ hostedPost }));

describe("yard friends", () => {
  beforeEach(() => {
    hostedPost.mockReset();
  });

  it("sends the page handle and the friend names", async () => {
    hostedPost.mockResolvedValue(
      Response.json({
        ok: true,
        friends: [{ handle: "beau_yard", label: "beau" }],
      }),
    );
    await saveSharedFriends("ada_yard", ["Beau_Yard", "beau_yard", "cam_yard"]);
    expect(hostedPost).toHaveBeenCalledWith("/api/yards/friends", {
      handle: "ada_yard",
      friends: ["beau_yard", "cam_yard"],
    });
  });

  it("shows the names left by the other browser", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          ok: true,
          friends: [
            { handle: "beau_yard", label: "beau" },
            { handle: "cam_yard", label: "cam" },
          ],
        }),
      ),
    );
    try {
      await expect(loadYardFriends("ada_yard")).resolves.toEqual([
        { handle: "beau_yard", label: "beau" },
        { handle: "cam_yard", label: "cam" },
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
