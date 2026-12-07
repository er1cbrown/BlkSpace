import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { finalizeEvent, generateSecretKey, getPublicKey } from "nostr-tools/pure";
import { createApiHandler } from "../api.mjs";
import { createYardFeed } from "../yard-feed.mjs";

const pubkey = "ab".repeat(32);
const other = "cd".repeat(32);

function post(extra = {}) {
  return {
    id: 1700000000001,
    postUid: "web-post-ada-0001",
    authorHandle: "ada_yard",
    authorDisplayName: "Ada",
    content: "on the yard",
    townTag: "tsu",
    channelId: "general",
    ...extra,
  };
}

describe("yard feed file", () => {
  test("a second reader sees the post after the process reloads the file", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-feed-"));
    const file = path.join(dir, "yard-feed.json");
    try {
      const first = createYardFeed({ file });
      const saved = first.save(post(), pubkey);
      expect(saved.ok).toBe(true);
      first.save(
        post({
          id: 1700000000002,
          postUid: "web-post-beau-0002",
          authorHandle: "beau_yard",
          authorDisplayName: "Beau",
          content: "from the other browser",
        }),
        other,
      );
      const reloaded = createYardFeed({ file });
      const rows = reloaded.list({ town: "tsu" }).rows;
      expect(rows.map((row) => row.content)).toEqual([
        "from the other browser",
        "on the yard",
      ]);
      expect(rows[0].authorDisplayName).toBe("Beau");
      expect(reloaded.save(post(), pubkey).id).toBe(saved.id);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("a handle stays with the key that wrote it", () => {
    const feed = createYardFeed();
    feed.save(post(), pubkey);
    expect(() =>
      feed.save(post({ postUid: "web-post-ada-0009", content: "stolen" }), other),
    ).toThrow(/another account/);
  });
});

function call(handler, method, urlPath, body, authorization) {
  const payload = body ? JSON.stringify(body) : "";
  const req = {
    method,
    url: urlPath,
    headers: {
      host: "127.0.0.1:24442",
      origin: "http://127.0.0.1:24442",
      "content-type": "application/json",
      ...(authorization ? { authorization } : {}),
    },
    async *[Symbol.asyncIterator]() {
      if (payload) yield Buffer.from(payload);
    },
  };
  return new Promise((resolve, reject) => {
    const res = {
      status: 200,
      writeHead(status) {
        this.status = status;
      },
      setHeader() {},
      end(raw) {
        resolve({ status: this.status, body: raw ? JSON.parse(String(raw)) : null });
      },
    };
    Promise.resolve(handler(req, res)).catch(reject);
  });
}

function proof(urlPath, raw, key, method = "POST") {
  const event = finalizeEvent(
    {
      kind: 27235,
      created_at: Math.floor(Date.now() / 1000),
      content: "",
      tags: [
        ["u", `http://127.0.0.1:24442${urlPath}`],
        ["method", method],
        ["payload", createHash("sha256").update(raw).digest("hex")],
      ],
    },
    key,
  );
  return `Nostr ${Buffer.from(JSON.stringify(event)).toString("base64")}`;
}

describe("yard feed replies", () => {
  test("a reply survives a reload and counts on the post", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-reply-"));
    const file = path.join(dir, "yard-feed.json");
    try {
      const feed = createYardFeed({ file });
      const saved = feed.save(post(), pubkey);
      feed.reply(
        {
          postId: saved.id,
          replyUid: "reply-beau-0001",
          authorHandle: "beau_yard",
          authorDisplayName: "Beau",
          content: "I see you",
        },
        other,
      );
      const again = createYardFeed({ file });
      const listed = again.list({ town: "tsu" });
      expect(listed.rows[0].repliesCount).toBe(1);
      expect(listed.replies[0].content).toBe("I see you");
      expect(again.replies({ postId: saved.id }).rows).toHaveLength(1);
      expect(again.reply(
        {
          postId: saved.id,
          replyUid: "reply-beau-0001",
          authorHandle: "beau_yard",
          content: "I see you",
        },
        other,
      ).id).toBe(listed.replies[0].id);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("yard feed likes", () => {
  test("a like survives a reload and stays one per account", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-like-"));
    const file = path.join(dir, "yard-feed.json");
    try {
      const feed = createYardFeed({ file });
      const saved = feed.save(post(), pubkey);
      const first = feed.like(
        { postUid: saved.postUid, desiredState: true },
        other,
      );
      expect(first.liked).toBe(true);
      expect(first.likesCount).toBe(1);
      expect(first.counts.likes).toBe(1);
      expect(
        feed.like({ postUid: saved.postUid, desiredState: true }, other).likesCount,
      ).toBe(1);
      feed.like({ postId: saved.id, desiredState: true }, pubkey);
      const again = createYardFeed({ file });
      const guest = again.list({ town: "tsu" }).rows[0];
      expect(guest.likesCount).toBe(2);
      expect(guest.liked).toBe(false);
      expect(again.list({ town: "tsu", viewerPubkey: other }).rows[0].liked).toBe(true);
      expect(again.list({ town: "tsu", viewerPubkey: pubkey }).rows[0].liked).toBe(true);
      const gone = again.like(
        { postUid: String(saved.id), desiredState: false },
        other,
      );
      expect(gone.liked).toBe(false);
      expect(gone.likesCount).toBe(1);
      expect(
        again.like({ postUid: saved.postUid, desiredState: false }, other).likesCount,
      ).toBe(1);
      expect(() => again.like({ postUid: "missing-post-uid", desiredState: true }, other)).toThrow(
        /not on this yard feed/,
      );
      expect(() => again.like({ postUid: saved.postUid }, other)).toThrow(
        /desiredState must be true or false/,
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("yard feed follows", () => {
  test("a follow survives a reload and stays one per account", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-follow-"));
    const file = path.join(dir, "yard-feed.json");
    try {
      const feed = createYardFeed({ file });
      feed.save(post(), pubkey);
      expect(() =>
        feed.follow({ targetHandle: "beau_yard", desiredState: true }, pubkey),
      ).toThrow(/does not exist/);
      feed.save(
        post({
          id: 1700000000002,
          postUid: "web-post-beau-0002",
          authorHandle: "beau_yard",
          authorDisplayName: "Beau",
          content: "from the other browser",
        }),
        other,
      );
      expect(() =>
        feed.follow({ targetHandle: "ada_yard", desiredState: true }, pubkey),
      ).toThrow(/another account/);
      const followed = feed.follow(
        { targetHandle: "beau_yard", desiredState: true },
        pubkey,
      );
      expect(followed.following).toBe(true);
      expect(followed.followersCount).toBe(1);
      expect(
        feed.follow({ targetHandle: "beau_yard", desiredState: true }, pubkey)
          .followersCount,
      ).toBe(1);
      const again = createYardFeed({ file });
      expect(again.followSummary("beau_yard")).toMatchObject({
        followersCount: 1,
        followingCount: 0,
      });
      expect(again.followSummary("@ada_yard").followingCount).toBe(1);
      expect(again.following(pubkey).following.map((row) => row.handle)).toEqual([
        "beau_yard",
      ]);
      const gone = again.follow(
        { targetHandle: "beau_yard", desiredState: false },
        pubkey,
      );
      expect(gone.following).toBe(false);
      expect(gone.followersCount).toBe(0);
      expect(
        again.follow({ targetHandle: "beau_yard", desiredState: false }, pubkey)
          .followersCount,
      ).toBe(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("yard feed http", () => {
  test("two signed browsers share one feed when Turso is unset", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-feed-http-"));
    const file = path.join(dir, "yard-feed.json");
    const adaKey = generateSecretKey();
    const beauKey = generateSecretKey();
    try {
      const handler = createApiHandler(
        { YARD_FEED_FILE: file },
        { development: true },
      );
      const adaBody = post({ postUid: "web-post-http-ada1", content: "Ada is here" });
      const adaRaw = JSON.stringify(adaBody);
      const ada = await call(
        handler,
        "POST",
        "/api/portfolio/post",
        adaBody,
        proof("/api/portfolio/post", adaRaw, adaKey),
      );
      expect(ada.status).toBe(200);
      expect(ada.body.storage).toBe("yard");
      const beauBody = post({
        id: 1700000000099,
        postUid: "web-post-http-beau",
        authorHandle: "beau_http",
        content: "Beau can see the yard",
      });
      const beauRaw = JSON.stringify(beauBody);
      await call(
        handler,
        "POST",
        "/api/portfolio/post",
        beauBody,
        proof("/api/portfolio/post", beauRaw, beauKey),
      );
      const seen = await call(handler, "GET", "/api/portfolio/posts?town=tsu");
      expect(seen.status).toBe(200);
      expect(seen.body.rows.map((row) => row.authorHandle)).toEqual([
        "beau_http",
        "ada_yard",
      ]);
      const replyBody = {
        postId: ada.body.id,
        postUid: "web-post-http-ada1",
        replyUid: "reply-http-beau1",
        authorHandle: "beau_http",
        authorDisplayName: "Beau",
        content: "seen from here",
      };
      const replyRaw = JSON.stringify(replyBody);
      const reply = await call(
        handler,
        "POST",
        "/api/portfolio/reply",
        replyBody,
        proof("/api/portfolio/reply", replyRaw, beauKey),
      );
      expect(reply.status).toBe(200);
      expect(reply.body.storage).toBe("yard");
      const thread = await call(
        handler,
        "GET",
        `/api/portfolio/replies?postId=${ada.body.id}`,
      );
      expect(thread.body.rows.map((row) => row.content)).toEqual(["seen from here"]);
      const restarted = createApiHandler(
        { YARD_FEED_FILE: file },
        { development: true },
      );
      const again = await call(restarted, "GET", "/api/portfolio/posts?town=tsu");
      expect(again.body.rows).toHaveLength(2);
      expect(again.body.rows.find((row) => row.authorHandle === "ada_yard").repliesCount).toBe(1);
      const restartedThread = await call(
        restarted,
        "GET",
        `/api/portfolio/replies?postId=${ada.body.id}`,
      );
      expect(restartedThread.body.rows).toHaveLength(1);
      expect(getPublicKey(adaKey)).toHaveLength(64);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("two signed browsers share a like count after a restart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-like-http-"));
    const file = path.join(dir, "yard-feed.json");
    const adaKey = generateSecretKey();
    const beauKey = generateSecretKey();
    try {
      const handler = createApiHandler(
        { YARD_FEED_FILE: file },
        { development: true },
      );
      const adaBody = post({ postUid: "web-post-like-ada1", content: "heart this" });
      const adaRaw = JSON.stringify(adaBody);
      const ada = await call(
        handler,
        "POST",
        "/api/portfolio/post",
        adaBody,
        proof("/api/portfolio/post", adaRaw, adaKey),
      );
      expect(ada.status).toBe(200);
      const likeBody = {
        postUid: "web-post-like-ada1",
        desiredState: true,
        actionUid: "like-beau-0001",
      };
      const likeRaw = JSON.stringify(likeBody);
      const liked = await call(
        handler,
        "POST",
        "/api/portfolio/interactions/like",
        likeBody,
        proof("/api/portfolio/interactions/like", likeRaw, beauKey),
      );
      expect(liked.status).toBe(200);
      expect(liked.body).toMatchObject({
        ok: true,
        storage: "yard",
        liked: true,
        likesCount: 1,
        counts: { likes: 1 },
      });
      const again = await call(
        handler,
        "POST",
        "/api/portfolio/interactions/like",
        likeBody,
        proof("/api/portfolio/interactions/like", likeRaw, beauKey),
      );
      expect(again.body.likesCount).toBe(1);
      const listPath = "/api/portfolio/posts?town=tsu";
      const guest = await call(handler, "GET", listPath);
      expect(guest.body.rows[0].likesCount).toBe(1);
      expect(guest.body.rows[0].liked).toBe(false);
      const beau = await call(
        handler,
        "GET",
        listPath,
        null,
        proof(listPath, "", beauKey, "GET"),
      );
      expect(beau.status).toBe(200);
      expect(beau.body.rows[0].liked).toBe(true);
      const adaLikeBody = {
        postUid: "web-post-like-ada1",
        desiredState: true,
        actionUid: "like-ada-0001",
      };
      const adaLikeRaw = JSON.stringify(adaLikeBody);
      const adaLike = await call(
        handler,
        "POST",
        "/api/portfolio/interactions/like",
        adaLikeBody,
        proof("/api/portfolio/interactions/like", adaLikeRaw, adaKey),
      );
      expect(adaLike.body.likesCount).toBe(2);
      const restarted = createApiHandler(
        { YARD_FEED_FILE: file },
        { development: true },
      );
      const kept = await call(restarted, "GET", listPath);
      expect(kept.body.rows[0].likesCount).toBe(2);
      const unlikeBody = {
        postUid: "web-post-like-ada1",
        desiredState: false,
        actionUid: "unlike-beau-0001",
      };
      const unlikeRaw = JSON.stringify(unlikeBody);
      const unliked = await call(
        restarted,
        "POST",
        "/api/portfolio/interactions/like",
        unlikeBody,
        proof("/api/portfolio/interactions/like", unlikeRaw, beauKey),
      );
      expect(unliked.body.liked).toBe(false);
      expect(unliked.body.likesCount).toBe(1);
      const adaView = await call(
        restarted,
        "GET",
        listPath,
        null,
        proof(listPath, "", adaKey, "GET"),
      );
      expect(adaView.body.rows[0].liked).toBe(true);
      expect(adaView.body.rows[0].likesCount).toBe(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("two signed browsers share a follow after a restart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-follow-http-"));
    const file = path.join(dir, "yard-feed.json");
    const adaKey = generateSecretKey();
    const beauKey = generateSecretKey();
    try {
      const handler = createApiHandler(
        { YARD_FEED_FILE: file },
        { development: true },
      );
      const adaBody = post({ postUid: "web-post-follow-ada", content: "Ada is here" });
      const adaRaw = JSON.stringify(adaBody);
      const ada = await call(
        handler,
        "POST",
        "/api/portfolio/post",
        adaBody,
        proof("/api/portfolio/post", adaRaw, adaKey),
      );
      expect(ada.status).toBe(200);
      const beauBody = post({
        id: 1700000000099,
        postUid: "web-post-follow-beau",
        authorHandle: "beau_http",
        content: "Beau can see the yard",
      });
      const beauRaw = JSON.stringify(beauBody);
      await call(
        handler,
        "POST",
        "/api/portfolio/post",
        beauBody,
        proof("/api/portfolio/post", beauRaw, beauKey),
      );
      const followBody = {
        targetHandle: "ada_yard",
        desiredState: true,
        actionUid: "follow-beau-0001",
      };
      const followRaw = JSON.stringify(followBody);
      const followed = await call(
        handler,
        "POST",
        "/api/portfolio/interactions/follow",
        followBody,
        proof("/api/portfolio/interactions/follow", followRaw, beauKey),
      );
      expect(followed.status).toBe(200);
      expect(followed.body).toMatchObject({
        ok: true,
        storage: "yard",
        following: true,
        followersCount: 1,
      });
      const summary = await call(
        handler,
        "GET",
        "/api/portfolio/follows?handle=ada_yard",
      );
      expect(summary.body.followersCount).toBe(1);
      expect(summary.body.followingCount).toBe(0);
      const listPath = "/api/portfolio/following";
      const beauList = await call(
        handler,
        "GET",
        listPath,
        null,
        proof(listPath, "", beauKey, "GET"),
      );
      expect(beauList.status).toBe(200);
      expect(beauList.body.following.map((row) => row.handle)).toEqual(["ada_yard"]);
      const restarted = createApiHandler(
        { YARD_FEED_FILE: file },
        { development: true },
      );
      const kept = await call(
        restarted,
        "GET",
        "/api/portfolio/follows?handle=ada_yard",
      );
      expect(kept.body.followersCount).toBe(1);
      const unfollowBody = {
        targetHandle: "ada_yard",
        desiredState: false,
        actionUid: "unfollow-beau-0001",
      };
      const unfollowRaw = JSON.stringify(unfollowBody);
      const unfollowed = await call(
        restarted,
        "POST",
        "/api/portfolio/interactions/follow",
        unfollowBody,
        proof("/api/portfolio/interactions/follow", unfollowRaw, beauKey),
      );
      expect(unfollowed.body.following).toBe(false);
      expect(unfollowed.body.followersCount).toBe(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
