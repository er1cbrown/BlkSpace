import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadSharedHub, saveSharedHub } from "@/lib/yard-hub";
import type { HubItem } from "@/lib/content-hub";

const hostedPost = vi.hoisted(() => vi.fn());
vi.mock("@/lib/hosted-api", () => ({ hostedPost }));

function item(extra: Partial<HubItem> = {}): HubItem {
  return {
    id: "hub_friday_lesson1",
    topic: "chess",
    kind: "lesson",
    title: "Friday lesson",
    body: "Open the link.",
    mediaUrl: "https://lichess.org/learn",
    authorHandle: "ada_yard",
    authorDisplayName: "Ada",
    yardId: "tsu",
    createdAt: "2026-12-07T00:00:00.000Z",
    earnHint: "Teach, then host a tournament.",
    ...extra,
  };
}

describe("yard hub", () => {
  beforeEach(() => {
    hostedPost.mockReset();
  });

  it("posts every shelf field for the signed-in handle", async () => {
    hostedPost.mockResolvedValue(Response.json({ ok: true, item: { title: "Friday lesson" } }));
    await saveSharedHub(item());
    expect(hostedPost).toHaveBeenCalledWith("/api/yards/hub", {
      id: "hub_friday_lesson1",
      handle: "ada_yard",
      topic: "chess",
      kind: "lesson",
      title: "Friday lesson",
      body: "Open the link.",
      mediaUrl: "https://lichess.org/learn",
      authorDisplayName: "Ada",
      yardId: "tsu",
    });
  });

  it("shows the lesson left by the other browser", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          ok: true,
          items: [item({ sample: false }), item({ id: "hub_sample_chess", sample: true, title: "Sample chess" })],
        }),
      ),
    );
    try {
      const items = await loadSharedHub("chess");
      expect(items?.map((row) => row.title)).toEqual(["Friday lesson", "Sample chess"]);
      expect(items?.[1].sample).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
