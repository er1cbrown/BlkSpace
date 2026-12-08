import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadHeritageShelf, openHeritageShelf, saveHeritageNote } from "@/lib/yard-heritage";

const hostedPost = vi.hoisted(() => vi.fn());
vi.mock("@/lib/hosted-api", () => ({ hostedPost }));

describe("yard heritage", () => {
  beforeEach(() => {
    hostedPost.mockReset();
    hostedPost.mockImplementation(async () => Response.json({ ok: true }));
  });

  it("opens the shelf and saves a note for the signed-in handle", async () => {
    await openHeritageShelf("ada_yard");
    await saveHeritageNote("ada_yard", "Read the 1999 line.");
    expect(hostedPost).toHaveBeenNthCalledWith(1, "/api/yards/heritage", {
      handle: "ada_yard",
      opened: true,
    });
    expect(hostedPost).toHaveBeenNthCalledWith(2, "/api/yards/heritage", {
      handle: "ada_yard",
      note: "Read the 1999 line.",
    });
  });

  it("shows the shelf left for the other browser", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          ok: true,
          entries: [{ id: "black", title: "B.L.A.C.K.", body: "Founded in 1999." }],
          opened: [{ handle: "ada_yard", openedAt: "2026-12-07T00:00:00.000Z" }],
          notes: [{ handle: "ada_yard", note: "Read the 1999 line." }],
        }),
      ),
    );
    try {
      const shelf = await loadHeritageShelf();
      expect(shelf?.entries[0].title).toBe("B.L.A.C.K.");
      expect(shelf?.opened[0].handle).toBe("ada_yard");
      expect(shelf?.notes[0].note).toBe("Read the 1999 line.");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
