import { beforeEach, describe, expect, it, vi } from "vitest";
import { askCashOffer, loadCashMenu, openCashStand } from "@/lib/yard-cash";

const hostedPost = vi.hoisted(() => vi.fn());
vi.mock("@/lib/hosted-api", () => ({ hostedPost }));

describe("yard cash", () => {
  beforeEach(() => {
    hostedPost.mockReset();
    hostedPost.mockImplementation(async () => Response.json({ ok: true }));
  });

  it("opens a stand and asks for the photo set", async () => {
    await openCashStand("ada_yard", "https://pay.example/ada", "Thursday shoots.");
    await askCashOffer("beau_yard", "ada_yard", "photo-set");
    expect(hostedPost).toHaveBeenNthCalledWith(1, "/api/yards/cash", {
      action: "open",
      handle: "ada_yard",
      paymentUrl: "https://pay.example/ada",
      note: "Thursday shoots.",
    });
    expect(hostedPost).toHaveBeenNthCalledWith(2, "/api/yards/cash", {
      action: "ask",
      handle: "beau_yard",
      seller: "ada_yard",
      offer: "photo-set",
    });
  });

  it("shows the menu left for the other browser", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          ok: true,
          offers: [{ id: "photo-set", title: "Photo set", dollars: 50 }],
          stands: [{ handle: "ada_yard", paymentUrl: "https://pay.example/ada" }],
          orders: [{ id: "ord_1", dollars: 50, status: "asked" }],
        }),
      ),
    );
    try {
      const menu = await loadCashMenu();
      expect(menu?.offers[0].dollars).toBe(50);
      expect(menu?.stands[0].handle).toBe("ada_yard");
      expect(menu?.orders[0].status).toBe("asked");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
