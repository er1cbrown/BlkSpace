/**
 * Shared yard feed for the dev server when Turso is not configured.
 * One JSON file. Two browsers read the same posts, replies, and likes
 * after a restart.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "./http.mjs";

const MAX_POSTS = 200;
const MAX_REPLIES = 400;
const MAX_LIKES = 2_000;
const HANDLE_RE = /^[a-z0-9_-]{3,30}$/;
const UID_RE = /^[A-Za-z0-9._:-]{8,80}$/;

export function defaultYardFeedFile() {
  return fileURLToPath(new URL("../tmp/yard-feed.json", import.meta.url));
}

function cleanText(value, max) {
  return String(value || "")
    .replace(/[\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function keepMedia(value) {
  if (typeof value !== "string" || value.length > 2048) return false;
  if (/^https:\/\//i.test(value)) return true;
  try {
    const url = new URL(value);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      !url.username &&
      !url.password &&
      /^\/api\/yards\/(?:image|audio|video)\//.test(url.pathname)
    );
  } catch {
    return false;
  }
}

function publicReply(reply) {
  return {
    id: reply.id,
    replyUid: reply.replyUid,
    reply_uid: reply.replyUid,
    postId: reply.postId,
    post_id: reply.postId,
    postUid: reply.postUid,
    post_uid: reply.postUid,
    authorHandle: reply.authorHandle,
    author_handle: reply.authorHandle,
    authorDisplayName: reply.authorDisplayName,
    content: reply.content,
    createdAt: reply.createdAt,
    created_at: reply.createdAt,
  };
}

function publicRow(post, repliesCount = 0, likesCount = 0, liked = false) {
  return {
    id: post.id,
    postUid: post.postUid,
    post_uid: post.postUid,
    authorHandle: post.authorHandle,
    author_handle: post.authorHandle,
    authorDisplayName: post.authorDisplayName,
    authorPubkey: post.authorPubkey,
    author_pubkey: post.authorPubkey,
    content: post.content,
    townTag: post.townTag,
    town_tag: post.townTag,
    channelId: post.channelId,
    channel_id: post.channelId,
    mediaBlobs: post.mediaBlobs,
    media_blobs: post.mediaBlobs,
    repliesCount,
    repostsCount: 0,
    likes: likesCount,
    likesCount,
    likes_count: likesCount,
    liked: Boolean(liked),
    reposted: false,
    createdAt: post.createdAt,
    created_at: post.createdAt,
    nostrEventId: post.nostrEventId || "",
    relayUrl: post.relayUrl || "",
  };
}

function desiredLike(body) {
  const names = ["desiredState", "desired_state", "liked", "state"];
  let found = false;
  let value;
  for (const name of names) {
    if (!Object.prototype.hasOwnProperty.call(body || {}, name)) continue;
    const candidate = body[name];
    if (found && candidate !== value) {
      throw new HttpError(400, "Conflicting desired-state fields.");
    }
    found = true;
    value = candidate;
  }
  if (!found || typeof value !== "boolean") {
    throw new HttpError(400, "desiredState must be true or false.");
  }
  return value;
}

export function createYardFeed({ file } = {}) {
  const posts = [];
  const replies = [];
  const likes = [];
  const handles = new Map();

  function load() {
    if (!file) return;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      if (!Array.isArray(parsed.posts)) return;
      posts.push(...parsed.posts.slice(0, MAX_POSTS));
      if (Array.isArray(parsed.replies)) {
        replies.push(...parsed.replies.slice(0, MAX_REPLIES));
      }
      if (Array.isArray(parsed.likes)) {
        for (const like of parsed.likes.slice(0, MAX_LIKES)) {
          const postId = Number(like?.postId);
          const key = String(like?.pubkey || "").trim().toLowerCase();
          if (!Number.isSafeInteger(postId) || postId <= 0) continue;
          if (!/^[0-9a-f]{64}$/.test(key)) continue;
          if (likes.some((row) => row.postId === postId && row.pubkey === key)) continue;
          likes.push({ postId, pubkey: key });
        }
      }
      for (const [handle, pubkey] of Object.entries(parsed.handles || {})) {
        if (typeof pubkey === "string") handles.set(handle, pubkey);
      }
    } catch {
      /* first run, or a torn file */
    }
  }

  function flush() {
    if (!file) return;
    const liveIds = new Set(posts.map((post) => post.id));
    const kept = replies.filter((reply) => liveIds.has(reply.postId)).slice(0, MAX_REPLIES);
    replies.length = 0;
    replies.push(...kept);
    const keptLikes = likes
      .filter((like) => liveIds.has(like.postId))
      .slice(0, MAX_LIKES);
    likes.length = 0;
    likes.push(...keptLikes);
    mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(
      tmp,
      JSON.stringify({
        posts: posts.slice(0, MAX_POSTS),
        replies,
        likes,
        handles: Object.fromEntries(handles),
      }),
    );
    renameSync(tmp, file);
  }

  function bindHandle(handle, key) {
    const owner = handles.get(handle);
    if (owner && owner !== key) {
      throw new HttpError(
        409,
        "This handle belongs to another account. Restore its backup or choose another handle.",
      );
    }
    handles.set(handle, key);
  }

  function findPost(body) {
    const postId = Number(body?.postId ?? body?.post_id);
    const postUid = String(body?.postUid || body?.post_uid || "").trim();
    return posts.find(
      (post) =>
        (postUid && post.postUid === postUid) ||
        (Number.isSafeInteger(postId) && postId > 0 && post.id === postId),
    );
  }

  function countReplies(postId) {
    return replies.filter((reply) => reply.postId === postId).length;
  }

  function countLikes(postId) {
    return likes.filter((like) => like.postId === postId).length;
  }

  function viewerLiked(postId, viewer) {
    const key = String(viewer || "").trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(key)) return false;
    return likes.some((like) => like.postId === postId && like.pubkey === key);
  }

  function findLikeTarget(body) {
    const found = findPost(body);
    if (found) return found;
    const raw = String(body?.postUid || body?.post_uid || "").trim();
    if (!/^[1-9]\d*$/.test(raw)) return undefined;
    const id = Number(raw);
    if (!Number.isSafeInteger(id)) return undefined;
    return posts.find((post) => post.id === id);
  }

  load();

  return {
    list({ town = "", limit = 50, viewerPubkey = "" } = {}) {
      const cap = Math.min(100, Math.max(1, Number(limit) || 50));
      const yard = String(town || "").trim().toLowerCase();
      const rows = posts
        .filter((post) => !yard || post.townTag === yard)
        .slice(0, cap)
        .map((post) =>
          publicRow(
            post,
            countReplies(post.id),
            countLikes(post.id),
            viewerLiked(post.id, viewerPubkey),
          ),
        );
      const visible = new Set(rows.map((row) => row.id));
      return {
        ok: true,
        storage: "yard",
        rows,
        replies: replies
          .filter((reply) => visible.has(reply.postId))
          .map(publicReply),
      };
    },
    replies(query = {}) {
      const post = findPost(query);
      const rows = post
        ? replies.filter((reply) => reply.postId === post.id).map(publicReply)
        : [];
      return { ok: true, storage: "yard", rows };
    },
    like(body, pubkey) {
      const key = String(pubkey || "").trim().toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(key)) {
        throw new HttpError(401, "Sign in again to save posts or upload media.");
      }
      const post = findLikeTarget(body);
      if (!post) throw new HttpError(404, "That post is not on this yard feed.");
      const desired = desiredLike(body);
      const index = likes.findIndex(
        (like) => like.postId === post.id && like.pubkey === key,
      );
      if (desired && index < 0) {
        if (likes.length >= MAX_LIKES) likes.shift();
        likes.push({ postId: post.id, pubkey: key });
        flush();
      } else if (!desired && index >= 0) {
        likes.splice(index, 1);
        flush();
      }
      const likesCount = countLikes(post.id);
      return {
        ok: true,
        storage: "yard",
        type: "like",
        postUid: post.postUid,
        postId: post.id,
        liked: desired,
        desiredState: desired,
        likesCount,
        likes_count: likesCount,
        counts: { likes: likesCount },
      };
    },
    reply(body, pubkey) {
      const key = String(pubkey || "").trim().toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(key)) {
        throw new HttpError(401, "Sign in again to save posts or upload media.");
      }
      const post = findPost(body);
      if (!post) throw new HttpError(404, "That post is not on this yard feed.");
      const handle = cleanText(body?.authorHandle, 30).toLowerCase();
      const content = cleanText(body?.content, 2_000);
      const replyUid = String(body?.replyUid || body?.reply_uid || "").trim();
      if (!HANDLE_RE.test(handle)) throw new HttpError(400, "Use a valid handle.");
      if (!UID_RE.test(replyUid)) throw new HttpError(400, "replyUid is required.");
      if (!content) throw new HttpError(400, "Write a reply.");
      bindHandle(handle, key);
      const existing = replies.find((reply) => reply.replyUid === replyUid);
      if (existing) {
        if (existing.authorPubkey !== key || existing.postId !== post.id) {
          throw new HttpError(409, "That reply belongs to another account.");
        }
        return {
          ok: true,
          storage: "yard",
          id: existing.id,
          replyUid,
          postId: existing.postId,
        };
      }
      let id = Number(body?.id);
      if (
        !Number.isSafeInteger(id) ||
        id <= 0 ||
        replies.some((reply) => reply.id === id)
      ) {
        id = Date.now();
        while (replies.some((reply) => reply.id === id)) id += 1;
      }
      replies.push({
        id,
        replyUid,
        postId: post.id,
        postUid: post.postUid,
        authorHandle: handle,
        authorDisplayName: cleanText(body?.authorDisplayName, 40) || handle,
        authorPubkey: key,
        content,
        createdAt: new Date().toISOString(),
      });
      if (replies.length > MAX_REPLIES) replies.splice(0, replies.length - MAX_REPLIES);
      flush();
      return { ok: true, storage: "yard", id, replyUid, postId: post.id };
    },
    save(body, pubkey) {
      const key = String(pubkey || "").trim().toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(key)) {
        throw new HttpError(401, "Sign in again to save posts or upload media.");
      }
      const handle = cleanText(body?.authorHandle, 30).toLowerCase();
      const content = cleanText(body?.content, 10_000);
      const townTag = cleanText(body?.townTag, 80).toLowerCase();
      const channelId = cleanText(body?.channelId || "general", 40)
        .replace(/^#/, "")
        .toLowerCase();
      const postUid = String(body?.postUid || "").trim();
      const mediaBlobs = Array.isArray(body?.mediaBlobs)
        ? body.mediaBlobs.filter(keepMedia).slice(0, 10)
        : [];
      if (!HANDLE_RE.test(handle) || !/^[a-z0-9:_-]{1,80}$/.test(townTag)) {
        throw new HttpError(400, "Use a valid handle and yard.");
      }
      if (!UID_RE.test(postUid)) throw new HttpError(400, "postUid is required.");
      if (!content && mediaBlobs.length === 0) {
        throw new HttpError(400, "Write a post or attach a hosted file.");
      }
      bindHandle(handle, key);
      const existing = posts.find((post) => post.postUid === postUid);
      if (existing) {
        if (existing.authorPubkey !== key) {
          throw new HttpError(409, "That post belongs to another account.");
        }
        return { ok: true, storage: "yard", id: existing.id, postUid };
      }
      let id = Number(body?.id);
      if (!Number.isSafeInteger(id) || id <= 0 || posts.some((post) => post.id === id)) {
        id = Date.now();
        while (posts.some((post) => post.id === id)) id += 1;
      }
      const post = {
        id,
        postUid,
        authorHandle: handle,
        authorDisplayName: cleanText(body?.authorDisplayName, 40) || handle,
        authorPubkey: key,
        content,
        townTag,
        channelId: channelId || "general",
        mediaBlobs,
        nostrEventId: cleanText(body?.nostrEventId, 80),
        relayUrl: cleanText(body?.relayUrl, 200),
        createdAt: new Date().toISOString(),
      };
      posts.unshift(post);
      if (posts.length > MAX_POSTS) posts.length = MAX_POSTS;
      flush();
      return { ok: true, storage: "yard", id: post.id, postUid };
    },
  };
}
