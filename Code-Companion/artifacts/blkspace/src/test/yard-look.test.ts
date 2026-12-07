import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AESTHETIC, type MyYardLayout } from "@/lib/myyard-layout";
import {
  applySharedLook,
  loadYardLook,
  lookFromLayout,
  saveSharedYardLook,
  type YardLook,
} from "@/lib/yard-look";

const hostedPost = vi.hoisted(() => vi.fn());
vi.mock("@/lib/hosted-api", () => ({ hostedPost }));

const layout: MyYardLayout = {
  aesthetic: {
    ...DEFAULT_AESTHETIC,
    mood: "In the yard",
    about: "Come through.",
    bannerMode: "image",
    bannerGradientId: "night",
    bannerSolid: "#111827",
    accent: "#f97316",
    bannerImageDataUrl: "data:image/png;base64,aaaa",
  },
};

describe("yard look", () => {
  beforeEach(() => {
    localStorage.clear();
    hostedPost.mockReset();
  });

  it("sends the mood and banner and leaves the picture in this browser", async () => {
    hostedPost.mockResolvedValue(
      Response.json({
        ok: true,
        look: { handle: "ada_yard", mood: "In the yard" },
      }),
    );
    const fields = lookFromLayout(layout);
    expect(fields.bannerMode).toBe("gradient");
    expect(fields).not.toHaveProperty("bannerImageDataUrl");
    await saveSharedYardLook("ada_yard", layout);
    expect(hostedPost).toHaveBeenCalledWith(
      "/api/yards/look",
      expect.objectContaining({
        handle: "ada_yard",
        mood: "In the yard",
        about: "Come through.",
        bannerMode: "gradient",
        bannerGradientId: "night",
        accent: "#f97316",
      }),
    );
  });

  it("shows the other browser's page and keeps a local picture", async () => {
    const remote: YardLook = {
      handle: "ada_yard",
      mood: "In the yard",
      about: "Come through.",
      bannerMode: "gradient",
      bannerGradientId: "rose",
      bannerSolid: "#881337",
      accent: "#fda4af",
      updatedAt: "2026-12-07T00:00:00.000Z",
    };
    const visitor = applySharedLook({ aesthetic: { ...DEFAULT_AESTHETIC } }, remote);
    expect(visitor.aesthetic).toMatchObject({
      mood: "In the yard",
      bannerMode: "gradient",
      bannerGradientId: "rose",
      accent: "#fda4af",
    });
    const owner = applySharedLook(layout, remote);
    expect(owner.aesthetic?.bannerMode).toBe("image");
    expect(owner.aesthetic?.bannerImageDataUrl).toBe("data:image/png;base64,aaaa");
    expect(owner.aesthetic?.mood).toBe("In the yard");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ ok: true, look: remote })),
    );
    try {
      await expect(loadYardLook("ada_yard")).resolves.toMatchObject({
        mood: "In the yard",
        bannerGradientId: "rose",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
