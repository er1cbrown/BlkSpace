import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  joinWebYard,
  sharedYardCounts,
  sharedYardMembers,
} from "@/lib/web-userspace";

const hostedPost = vi.hoisted(() => vi.fn());
vi.mock("@/lib/hosted-api", () => ({ hostedPost }));

describe("yard roster", () => {
  beforeEach(() => {
    localStorage.clear();
    hostedPost.mockReset();
  });

  it("sends the handle when joining the yard", async () => {
    localStorage.setItem("blkspace_handle", "ada_yard");
    hostedPost.mockResolvedValue(
      Response.json({
        ok: true,
        joined: true,
        yardId: "tsu",
        handle: "ada_yard",
        memberCount: 1,
      }),
    );
    const result = await joinWebYard("TSU");
    expect(hostedPost).toHaveBeenCalledWith(
      "/api/yards/join",
      expect.objectContaining({ yardId: "tsu", handle: "ada_yard" }),
    );
    expect(result).toMatchObject({ joined: true, memberCount: 1, wb: 5 });
  });

  it("shows the other browser on the roster", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const path = String(url);
        if (path.includes("/api/yards/members")) {
          return Response.json({
            ok: true,
            members: [{ handle: "beau_yard", joinedAt: "2026-12-07T00:00:00.000Z" }],
          });
        }
        if (path.includes("/api/yards/counts")) {
          return Response.json({ ok: true, counts: { tsu: 1 } });
        }
        return Response.json({ ok: false }, { status: 500 });
      }),
    );
    try {
      await expect(sharedYardMembers("tsu")).resolves.toMatchObject([
        { handle: "beau_yard" },
      ]);
      await expect(sharedYardCounts()).resolves.toEqual({ tsu: 1 });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
