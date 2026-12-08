import { beforeEach, describe, expect, it, vi } from "vitest";
import { addPin, createBoard, listPins, syncYardBoard } from "@/lib/yard-pins";

vi.mock("@/lib/auth", () => ({
  getCurrentHandle: () => "beau_yard",
  getCurrentDisplayName: () => "Beau",
}));

const hostedPost = vi.hoisted(() => vi.fn());
vi.mock("@/lib/hosted-api", () => ({ hostedPost }));

describe("yard board", () => {
  beforeEach(() => {
    localStorage.clear();
    hostedPost.mockReset();
    hostedPost.mockResolvedValue(new Response("{}", { status: 200 }));
  });

  it("sends the link pin and keeps the uploaded photo in this browser", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          ok: true,
          boards: [],
          pins: [],
        }),
      ),
    );
    try {
      const board = createBoard("tsu", "Fits");
      addPin({
        yardId: "tsu",
        boardId: board.id,
        title: "Gold jacket",
        note: "Homecoming.",
        image: "https://media.example.test/jacket.jpg",
      });
      addPin({
        yardId: "tsu",
        boardId: board.id,
        title: "Local photo",
        image: "web_localphoto",
      });
      await syncYardBoard("tsu");
      const images = hostedPost.mock.calls
        .map((call) => call[1]?.image)
        .filter(Boolean);
      expect(hostedPost).toHaveBeenCalledWith(
        "/api/yards/boards",
        expect.objectContaining({
          yardId: "tsu",
          title: "Fits",
          authorHandle: "beau_yard",
        }),
      );
      expect(hostedPost).toHaveBeenCalledWith(
        "/api/yards/pins",
        expect.objectContaining({
          title: "Gold jacket",
          image: "https://media.example.test/jacket.jpg",
          authorHandle: "beau_yard",
        }),
      );
      expect(images).not.toContain("web_localphoto");
      expect(listPins("tsu").map((pin) => pin.title).sort()).toEqual([
        "Gold jacket",
        "Local photo",
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("shows the pin left by the other browser", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const path = String(url);
        if (path.includes("/api/yards/boards")) {
          return Response.json({
            boards: [
              {
                id: "board_remote_1",
                yardId: "tsu",
                title: "Fits",
                authorHandle: "ada_yard",
                createdAt: "2026-12-07T00:00:00.000Z",
              },
            ],
          });
        }
        return Response.json({
          pins: [
            {
              id: "pin_remote_1",
              yardId: "tsu",
              boardId: "board_remote_1",
              title: "Gold jacket",
              note: "Homecoming.",
              image: "https://media.example.test/jacket.jpg",
              authorHandle: "ada_yard",
              createdAt: "2026-12-07T00:01:00.000Z",
              hubItemId: null,
            },
          ],
        });
      }),
    );
    try {
      await syncYardBoard("tsu");
      expect(listPins("tsu")).toMatchObject([
        {
          title: "Gold jacket",
          image: "https://media.example.test/jacket.jpg",
          authorHandle: "ada_yard",
        },
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
