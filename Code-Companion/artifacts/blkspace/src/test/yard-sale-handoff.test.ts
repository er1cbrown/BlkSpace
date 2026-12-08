import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buyCopyPass,
  buyMarketplaceListing,
  createMarketplaceListing,
  escrowConfirmRelease,
  escrowMarkDelivered,
  listMarketplace,
  offerCopyPass,
} from "@/lib/marketplace-escrow";

const hostedPost = vi.hoisted(() => vi.fn());
vi.mock("@/lib/hosted-api", () => ({ hostedPost }));

const STORE_KEY = "blkspace_marketplace_escrow_v1";

describe("yard sale handoff", () => {
  beforeEach(() => {
    localStorage.clear();
    hostedPost.mockReset();
    hostedPost.mockImplementation(async () =>
      Response.json({ ok: true, id: 9, status: "funds_locked", sellerNet: 38 }),
    );
  });

  it("sends the signed-in handle with the listing, purchase, and delivery", async () => {
    localStorage.setItem("blkspace_handle", "ada");
    await expect(
      createMarketplaceListing({
        itemType: "merch",
        itemRef: "tee-1",
        price: 40,
        title: "Practice tee",
        description: "A campus shirt",
        isNft: false,
        townTag: "tsu",
        fulfillmentMode: "escrow",
        deliveryHint: "locker",
      }),
    ).resolves.toBe(9);
    await buyMarketplaceListing(9);
    await escrowMarkDelivered(3, "locker 12");
    await escrowConfirmRelease(3);
    expect(hostedPost).toHaveBeenNthCalledWith(
      1,
      "/api/yards/sale",
      expect.objectContaining({ handle: "ada", title: "Practice tee", price: 40 }),
    );
    expect(hostedPost).toHaveBeenNthCalledWith(
      2,
      "/api/yards/sale/buy",
      expect.objectContaining({ listingId: 9, handle: "ada" }),
    );
    expect(hostedPost).toHaveBeenNthCalledWith(
      3,
      "/api/yards/sale/deliver",
      expect.objectContaining({ escrowId: 3, deliveryRef: "locker 12", handle: "ada" }),
    );
    expect(hostedPost).toHaveBeenNthCalledWith(
      4,
      "/api/yards/sale/release",
      expect.objectContaining({ escrowId: 3, handle: "ada" }),
    );
  });

  it("posts every item type in practice WeixBucks", async () => {
    localStorage.setItem("blkspace_handle", "ada");
    const types = [
      ["mix", "instant"],
      ["logos-deck", "instant"],
      ["theme", "instant"],
      ["media", "instant"],
      ["ticket", "instant"],
      ["service", "instant"],
      ["art", "escrow"],
      ["mockup", "escrow"],
      ["blueprint", "escrow"],
      ["merch-digital", "escrow"],
      ["fashion", "escrow"],
    ] as const;
    for (const [itemType, fulfillmentMode] of types) {
      await createMarketplaceListing({
        itemType,
        itemRef: `${itemType}:1`,
        price: 4,
        title: itemType,
        description: null,
        isNft: false,
        townTag: "tsu",
        fulfillmentMode,
      });
    }
    await offerCopyPass(3, 8);
    await buyCopyPass(3, "beau");
    expect(hostedPost).toHaveBeenCalledWith(
      "/api/yards/sale",
      expect.objectContaining({
        handle: "ada",
        itemType: "theme",
        fulfillmentMode: "instant",
        price: 4,
      }),
    );
    expect(hostedPost).toHaveBeenCalledWith(
      "/api/yards/sale",
      expect.objectContaining({
        handle: "ada",
        itemType: "fashion",
        fulfillmentMode: "escrow",
      }),
    );
    expect(hostedPost).toHaveBeenCalledWith(
      "/api/yards/sale/pass",
      expect.objectContaining({ listingId: 3, price: 8, handle: "ada" }),
    );
    expect(hostedPost).toHaveBeenCalledWith(
      "/api/yards/sale/pass/buy",
      expect.objectContaining({ listingId: 3, holder: "beau", handle: "ada" }),
    );
  });

  it("keeps a device-only mix when the shared board answers", async () => {
    localStorage.setItem(
      STORE_KEY,
      JSON.stringify({
        listings: [
          {
            id: 1,
            sellerHandle: "campus_king",
            itemType: "mockup",
            itemRef: "fashion:mockup:homecoming-tee",
            price: 45,
            title: "Homecoming Tee Mockup (front/back)",
          },
          {
            id: 3,
            sellerHandle: "ada",
            itemType: "mix",
            itemRef: "mix_friday",
            price: 10,
            title: "Friday mix",
          },
        ],
        escrows: [],
        nextListingId: 4,
        nextEscrowId: 1,
        balances: {},
      }),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          ok: true,
          listings: [
            {
              id: 8,
              sellerHandle: "beau",
              itemType: "merch",
              itemRef: "tee-shared",
              price: 40,
              title: "Practice tee",
            },
          ],
          passes: [],
        }),
      ),
    );
    try {
      const board = await listMarketplace();
      expect(board.map((row) => row.title)).toEqual(["Friday mix", "Practice tee"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
