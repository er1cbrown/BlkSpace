import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createWebReply,
  createWebUserPost,
  listWebReplies,
  listWebUserPosts,
  refreshPortfolioFromTurso,
  shareWebReply,
} from "@/lib/web-posts";
import { createHttpAuthHeader, storeIdentity } from "@/lib/auth";
import { verifyEvent } from "nostr-tools/pure";

const hostedPost = vi.hoisted(() => vi.fn());
const publishToRelays = vi.hoisted(() =>
  vi.fn(async () => ({ ok: false, relayUrl: "", reason: "skipped" })),
);
vi.mock("@/lib/hosted-api", () => ({ hostedPost }));
vi.mock("@/lib/weixnet-relays", () => ({ publishToRelays }));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  hostedPost.mockReset();
  localStorage.setItem("blkspace_handle", "alice");
});

describe("cloud post acknowledgement", () => {
  it("does not persist a successful-looking local post when the server fails", async () => {
    hostedPost.mockResolvedValue(
      Response.json(
        { ok: false, error: "Storage unavailable" },
        { status: 502 },
      ),
    );
    await expect(
      createWebUserPost({ content: "hello", townTag: "tsu" }),
    ).rejects.toThrow("Storage unavailable");
    expect(listWebUserPosts()).toHaveLength(0);
  });

  it("keeps the local pic when shared storage is not configured", async () => {
    hostedPost.mockResolvedValue(
      Response.json(
        { ok: false, error: "Shared post storage is not configured." },
        { status: 503 },
      ),
    );
    const post = await createWebUserPost({
      content: "library pic",
      townTag: "tsu",
      mediaHashes: ["web_abc"],
    });
    expect(post.mediaBlobs).toEqual(["web_abc"]);
    expect(listWebUserPosts()[0].content).toBe("library pic");
  });

  it("waits for the server before storing the post locally", async () => {
    let complete!: (value: Response) => void;
    hostedPost.mockReturnValue(
      new Promise<Response>((resolve) => {
        complete = resolve;
      }),
    );
    const pending = createWebUserPost({ content: "shared", townTag: "tsu" });
    expect(listWebUserPosts()).toHaveLength(0);
    complete(Response.json({ ok: true, storage: "cloud" }));
    await pending;
    expect(listWebUserPosts()[0].content).toBe("shared");
  });

  it("sends the signed relay note when a WeixNet relay accepts it", async () => {
    await storeIdentity("web_session_token", "alice", "ab".repeat(32), "Alice");
    publishToRelays.mockImplementation(async (event: { id: string }) => ({
      ok: true,
      relayUrl: "wss://nos.lol",
      reason: "",
      id: event.id,
    }));
    hostedPost.mockResolvedValue(Response.json({ ok: true, storage: "cloud" }));
    const post = await createWebUserPost({
      content: "on the relay",
      townTag: "tsu",
    });
    expect(post.relayUrl).toBe("wss://nos.lol");
    expect(post.nostrEventId).toMatch(/^[0-9a-f]{64}$/);
    const body = hostedPost.mock.calls[0][1];
    expect(body.nostrEvent.kind).toBe(1);
    expect(body.nostrEvent.content).toBe("on the relay");
    expect(verifyEvent(body.nostrEvent)).toBe(true);
  });

  it("signs a verifiable HTTP proof with the existing browser identity", async () => {
    await storeIdentity("web_session_token", "alice", "1".repeat(64), "Alice");
    const header = createHttpAuthHeader("/api/portfolio/post", "POST", "{}");
    const event = JSON.parse(atob(header.slice(6)));
    expect(verifyEvent(event)).toBe(true);
    expect(event.kind).toBe(27235);
    expect(event.tags).toContainEqual([
      "u",
      `${window.location.origin}/api/portfolio/post`,
    ]);
    expect(event.tags).toContainEqual(["method", "POST"]);
  });

  it("keeps browser replies durable and updates the post count", async () => {
    hostedPost.mockResolvedValue(Response.json({ ok: true, storage: "cloud" }));
    const post = await createWebUserPost({
      content: "reply target",
      townTag: "tsu",
    });
    const reply = createWebReply(post.id, "A browser reply", "alice");
    expect(listWebReplies(post.id)).toEqual([reply]);
    expect(listWebUserPosts()[0].repliesCount).toBe(1);
  });

  it("folds a shared post onto the local copy when the postUid matches", async () => {
    localStorage.setItem(
      "blkspace_web_user_posts_v1",
      JSON.stringify([
        {
          id: 11,
          postUid: "same-note",
          authorHandle: "bob",
          authorDisplayName: "Bob",
          authorAvatarUrl: "",
          content: "local draft",
          townTag: "tsu",
          channelId: "general",
          repliesCount: 0,
          repostsCount: 0,
          likesCount: 0,
          liked: false,
          mediaBlobs: [],
          createdAt: "2026-10-01T00:00:00Z",
          engagementQuality: 1,
          maliciousScore: 0,
          riskLevel: "low",
        },
      ]),
    );
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        rows: [
          {
            id: 88,
            postUid: "same-note",
            authorHandle: "bob",
            authorDisplayName: "Bob Yard",
            content: "local draft",
            townTag: "tsu",
            createdAt: "2026-10-01T00:00:00Z",
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      await refreshPortfolioFromTurso();
    } finally {
      vi.unstubAllGlobals();
    }
    const posts = listWebUserPosts("tsu");
    expect(posts).toHaveLength(1);
    expect(posts[0].id).toBe(88);
    expect(posts[0].authorDisplayName).toBe("Bob Yard");
  });

  it("shows another browser's like count and clears a heart the server removed", async () => {
    localStorage.setItem(
      "blkspace_web_user_posts_v1",
      JSON.stringify([
        {
          id: 11,
          postUid: "same-note",
          authorHandle: "bob",
          authorDisplayName: "Bob",
          authorAvatarUrl: "",
          content: "local draft",
          townTag: "tsu",
          channelId: "general",
          repliesCount: 0,
          repostsCount: 0,
          likesCount: 1,
          liked: true,
          mediaBlobs: [],
          createdAt: "2026-10-01T00:00:00Z",
          engagementQuality: 1,
        },
      ]),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          rows: [
            {
              id: 11,
              postUid: "same-note",
              authorHandle: "bob",
              content: "local draft",
              townTag: "tsu",
              likesCount: 2,
              liked: false,
            },
          ],
        }),
      ),
    );
    try {
      await refreshPortfolioFromTurso();
    } finally {
      vi.unstubAllGlobals();
    }
    const posts = listWebUserPosts("tsu");
    expect(posts[0].likesCount).toBe(2);
    expect(posts[0].liked).toBe(false);
  });

  it("pulls another browser's reply onto the local post", async () => {
    hostedPost.mockResolvedValue(
      Response.json({ ok: true, storage: "yard", id: 55, replyUid: "reply-shared", postId: 77 }),
    );
    const reply = await shareWebReply(77, "from the other side");
    expect(reply.id).toBe(55);
    expect(listWebReplies(77).map((item) => item.content)).toEqual([
      "from the other side",
    ]);
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        rows: [
          {
            id: 77,
            postUid: "note-77",
            authorHandle: "ada",
            content: "original",
            townTag: "tsu",
            repliesCount: 1,
            createdAt: "2026-11-01T00:00:00Z",
          },
        ],
        replies: [
          {
            id: 55,
            replyUid: "reply-shared",
            postId: 77,
            authorHandle: "alice",
            authorDisplayName: "Alice",
            content: "from the other side",
            createdAt: "2026-11-01T00:01:00Z",
          },
          {
            id: 90,
            replyUid: "reply-beau",
            postId: 77,
            authorHandle: "beau",
            authorDisplayName: "Beau",
            content: "and from Beau",
            createdAt: "2026-11-01T00:02:00Z",
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      await refreshPortfolioFromTurso();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(listWebReplies(77).map((item) => item.authorHandle)).toEqual([
      "alice",
      "beau",
    ]);
    expect(listWebUserPosts("tsu")[0].repliesCount).toBe(2);
  });

  it("keeps hosted image arrays when refreshing the browser cache", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        rows: [
          {
            id: 77,
            authorHandle: "bob",
            content: "photo post",
            townTag: "tsu",
            mediaBlobs: ["https://media.example.test/photo.jpg"],
            createdAt: "2026-09-24T00:00:00Z",
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      await refreshPortfolioFromTurso();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(listWebUserPosts("tsu")[0].mediaBlobs).toEqual([
      "https://media.example.test/photo.jpg",
    ]);
  });

  it("keeps a yard video link and drops a random http link", async () => {
    const clip =
      "http://127.0.0.1:24442/api/yards/video/vid_0123456789abcdef.mp4";
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        rows: [
          {
            id: 78,
            authorHandle: "bob",
            content: "clip",
            townTag: "tsu",
            mediaBlobs: [clip, "http://evil.example/clip.mp4", "web_local"],
            createdAt: "2026-10-28T00:00:00Z",
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      await refreshPortfolioFromTurso();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(listWebUserPosts("tsu")[0].mediaBlobs).toEqual([clip]);
  });
});
