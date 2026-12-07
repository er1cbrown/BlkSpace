/**
 * Browser-local posts when Tauri is unavailable.
 * Merged with seed content for feed preview.
 */

import type { SeedPost } from "@/lib/seed-content";
import {
  createHttpAuthHeader,
  getCurrentDisplayName,
  getCurrentHandle,
  signWebNote,
} from "@/lib/auth";
import { hostedPost } from "@/lib/hosted-api";
import { publishToRelays } from "@/lib/weixnet-relays";

const LS_KEY = "blkspace_web_user_posts_v1";

export type WebUserPost = SeedPost;

function load(): WebUserPost[] {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as WebUserPost[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const REPLIES_KEY = "blkspace_web_replies_v1";

export type WebReply = {
  id: number;
  replyUid?: string;
  postId: number;
  authorHandle: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  content: string;
  createdAt: string;
};

function loadReplies(): WebReply[] {
  try {
    const raw = localStorage.getItem(REPLIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as WebReply[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveReplies(replies: WebReply[]) {
  localStorage.setItem(REPLIES_KEY, JSON.stringify(replies.slice(-200)));
}

export function listWebReplies(postId: number): WebReply[] {
  return loadReplies().filter((reply) => reply.postId === postId);
}

function replyFromRow(row: Record<string, unknown>): WebReply | null {
  const id = Number(row.id);
  const postId = Number(row.postId ?? row.post_id);
  const content = typeof row.content === "string" ? row.content.trim() : "";
  const authorHandle = String(row.authorHandle ?? row.author_handle ?? "");
  if (!id || !postId || !content || !authorHandle) return null;
  const replyUid = String(row.replyUid ?? row.reply_uid ?? "");
  const display = String(row.authorDisplayName ?? "").trim();
  return {
    id,
    replyUid: replyUid || undefined,
    postId,
    authorHandle,
    authorDisplayName: display || authorHandle,
    authorAvatarUrl: "",
    content,
    createdAt: String(row.createdAt ?? row.created_at ?? new Date().toISOString()),
  };
}

/** Fold shared replies into this browser. Same replyUid updates in place. */
export function mergeSharedReplies(rows: unknown): void {
  if (!Array.isArray(rows)) return;
  const local = loadReplies();
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const reply = replyFromRow(row as Record<string, unknown>);
    if (!reply) continue;
    const index = local.findIndex(
      (item) =>
        item.id === reply.id ||
        (reply.replyUid && item.replyUid && item.replyUid === reply.replyUid),
    );
    if (index >= 0) local[index] = { ...local[index], ...reply };
    else local.push(reply);
  }
  saveReplies(local);
}

export async function refreshYardReplies(postId: number): Promise<void> {
  try {
    const res = await fetch(
      `/api/portfolio/replies?postId=${encodeURIComponent(String(postId))}`,
    );
    if (!res.ok) return;
    const body = (await res.json()) as { rows?: unknown; replies?: unknown };
    mergeSharedReplies(body.rows || body.replies);
  } catch {
    /* this browser keeps the replies it already has */
  }
}

/** Save a reply locally and on the yard file when this browser is signed in. */
export async function shareWebReply(
  postId: number,
  content: string,
): Promise<WebReply> {
  const text = content.trim();
  if (!text) throw new Error("Write a reply.");
  const parent = load().find((post) => post.id === postId);
  const reply: WebReply = {
    id: Date.now() + Math.floor(Math.random() * 1000),
    replyUid:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `web-reply-${Date.now()}`,
    postId,
    authorHandle: getCurrentHandle(),
    authorDisplayName: getCurrentDisplayName(),
    authorAvatarUrl: "",
    content: text,
    createdAt: new Date().toISOString(),
  };
  try {
    const res = await hostedPost("/api/portfolio/reply", {
      postId,
      postUid: parent?.postUid,
      replyUid: reply.replyUid,
      content: text,
      authorHandle: reply.authorHandle,
      authorDisplayName: reply.authorDisplayName,
    });
    const body = (await res.json().catch(() => null)) as {
      ok?: boolean;
      error?: string;
      id?: number;
      replyUid?: string;
      postId?: number;
    } | null;
    if (!res.ok || body?.ok === false) {
      if (res.status !== 401 && res.status !== 404 && res.status !== 503) {
        throw new Error(body?.error || "Reply was not saved.");
      }
    } else {
      if (typeof body?.id === "number") reply.id = body.id;
      if (typeof body?.replyUid === "string") reply.replyUid = body.replyUid;
      if (typeof body?.postId === "number") reply.postId = body.postId;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    const localOnly =
      message === "Sign in again to save posts or upload media." ||
      message === "Failed to fetch" ||
      message.includes("NetworkError") ||
      message.includes("Load failed");
    if (!localOnly) throw err;
  }
  saveReplies([...loadReplies(), reply]);
  const posts = load();
  const postIndex = posts.findIndex((post) => post.id === reply.postId);
  if (postIndex >= 0) {
    posts[postIndex] = {
      ...posts[postIndex],
      repliesCount: (posts[postIndex].repliesCount || 0) + 1,
    };
    save(posts);
  }
  return reply;
}

export function createWebReply(
  postId: number,
  content: string,
  authorHandle = getCurrentHandle(),
): WebReply {
  const reply: WebReply = {
    id: Date.now() + Math.floor(Math.random() * 1000),
    replyUid:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `web-reply-${Date.now()}`,
    postId,
    authorHandle,
    authorDisplayName: getCurrentDisplayName(),
    authorAvatarUrl: "",
    content: content.trim(),
    createdAt: new Date().toISOString(),
  };
  saveReplies([...loadReplies(), reply]);

  const posts = load();
  const postIndex = posts.findIndex((post) => post.id === postId);
  if (postIndex >= 0) {
    posts[postIndex] = {
      ...posts[postIndex],
      repliesCount: (posts[postIndex].repliesCount || 0) + 1,
    };
    save(posts);
  }
  return reply;
}

function save(posts: WebUserPost[]) {
  localStorage.setItem(LS_KEY, JSON.stringify(posts.slice(0, 100)));
}

async function mirrorPost(
  post: WebUserPost,
  nostrEvent?: unknown,
): Promise<{
  maliciousScore: number;
  riskLevel: "low" | "medium" | "high";
  id?: number;
  postUid?: string;
} | null> {
  const res = await hostedPost(
    "/api/portfolio/post",
    nostrEvent ? { ...post, nostrEvent } : post,
  );
  // Static-only previews retain their explicitly local userspace.
  if (
    import.meta.env.DEV &&
    (res.status === 404 ||
      (res.ok && res.headers.get("content-type")?.includes("text/html")))
  )
    return null;
  const body = (await res.json().catch(() => null)) as {
    ok?: boolean;
    error?: string;
    maliciousScore?: number;
    riskLevel?: string;
  } | null;
  // Tier 0 laptops run the API with no Turso URL. The pic still lives in
  // this browser, and hosted sync happens once storage is configured.
  if (
    import.meta.env.DEV &&
    res.status === 503 &&
    body?.error === "Shared post storage is not configured."
  ) {
    return null;
  }
  if (!res.ok || body?.ok !== true) {
    throw new Error(
      body?.error || "Post was not saved to the cloud. Please retry.",
    );
  }
  return {
    ...abuseFromRow(body || {}),
    id: typeof body?.id === "number" ? body.id : undefined,
    postUid: typeof body?.postUid === "string" ? body.postUid : undefined,
  };
}

type HostedPortfolioRow = {
  id: string | number;
  post_uid?: string;
  postUid?: string;
  author_handle?: string;
  authorHandle?: string;
  author_pubkey?: string;
  authorPubkey?: string;
  content: string;
  town_tag?: string;
  townTag?: string;
  channel_id?: string;
  channelId?: string;
  replies_count?: number;
  repliesCount?: number;
  reposts_count?: number;
  repostsCount?: number;
  likes_count?: number;
  likesCount?: number;
  liked?: boolean;
  reposted?: boolean;
  media_blobs?: unknown;
  mediaBlobs?: unknown;
  created_at?: string;
  createdAt?: string;
  authorDisplayName?: string;
  nostr_event_id?: string;
  nostrEventId?: string;
  relay_url?: string;
  relayUrl?: string;
  maliciousScore?: number;
  malicious_score?: number;
  riskLevel?: string;
  risk_level?: string;
};

function abuseFromRow(row: {
  maliciousScore?: number;
  malicious_score?: number;
  riskLevel?: string;
  risk_level?: string;
}): {
  maliciousScore: number;
  riskLevel: "low" | "medium" | "high";
} {
  const raw = row.maliciousScore ?? row.malicious_score ?? 0;
  const score = Number(raw);
  const maliciousScore = Number.isFinite(score)
    ? Math.min(1, Math.max(0, score))
    : 0;
  const named = row.riskLevel ?? row.risk_level;
  const riskLevel =
    named === "high" || named === "medium" || named === "low"
      ? named
      : maliciousScore > 0.7
        ? "high"
        : maliciousScore > 0.4
          ? "medium"
          : "low";
  return { maliciousScore, riskLevel };
}

function parseHostedMedia(value: unknown): string[] {
  const parsed =
    typeof value === "string"
      ? (() => {
          try {
            return JSON.parse(value) as unknown;
          } catch {
            return [];
          }
        })()
      : value;
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter(
      (item): item is string => typeof item === "string" && keptMedia(item),
    )
    .slice(0, 10);
}

const YARD_MEDIA_PATH =
  /^\/api\/yards\/(?:image\/img_[a-f0-9]{16}\.(?:jpe?g|png|gif|webp)|audio\/aud_[a-f0-9]{16}\.(?:mp3|m4a|aac|ogg|oga|opus|wav|flac|webm)|video\/vid_[a-f0-9]{16}\.(?:mp4|m4v|webm|mov|avi|mkv))$/;

function keptMedia(item: string): boolean {
  if (/^https:\/\//i.test(item)) return true;
  try {
    const url = new URL(item);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      !url.username &&
      !url.password &&
      !url.hash &&
      YARD_MEDIA_PATH.test(url.pathname)
    );
  } catch {
    return false;
  }
}

/** Pull posts saved on Turso into this browser. No-op until the database is configured. */
export async function refreshPortfolioFromTurso(): Promise<void> {
  try {
    const headers: Record<string, string> = {};
    try {
      headers.authorization = createHttpAuthHeader(
        "/api/portfolio/posts",
        "GET",
        "",
      );
    } catch {
      // Guests still see public like counts. Their own heart needs a sign-in.
    }
    const res = await fetch("/api/portfolio/posts", { headers });
    if (!res.ok) return;
    const body = (await res.json()) as {
      rows?: HostedPortfolioRow[];
      replies?: unknown;
    };
    mergeSharedReplies(body.replies);
    if (!body.rows?.length) return;
    const local = load();
    const merged = [...local];
    for (const row of body.rows) {
      const id = Number(row.id);
      if (!id) continue;
      const mediaBlobs = parseHostedMedia(row.mediaBlobs ?? row.media_blobs);
      const postUid = row.postUid ?? row.post_uid;
      const authorHandle = row.authorHandle ?? row.author_handle ?? "";
      const authorPubkey = row.authorPubkey ?? row.author_pubkey;
      const townTag = row.townTag ?? row.town_tag ?? "";
      const channelId = String(row.channelId ?? row.channel_id ?? "")
        .replace(/^#/, "")
        .toLowerCase();
      const sharedReplyCount = loadReplies().filter(
        (reply) => reply.postId === id,
      ).length;
      const repliesCount = Math.max(
        row.repliesCount ?? row.replies_count ?? 0,
        sharedReplyCount,
      );
      const repostsCount = row.repostsCount ?? row.reposts_count ?? 0;
      const likesCount = row.likesCount ?? row.likes_count ?? 0;
      const liked = row.liked ?? false;
      const reposted = row.reposted ?? false;
      const createdAt =
        row.createdAt ?? row.created_at ?? new Date().toISOString();
      const existingIndex = merged.findIndex(
        (post) =>
          post.id === id ||
          (postUid && post.postUid && post.postUid === postUid),
      );
      const hostedPost: WebUserPost = {
        id,
        postUid,
        authorHandle,
        authorPubkey,
        authorDisplayName:
          (typeof row.authorDisplayName === "string" &&
            row.authorDisplayName.trim()) ||
          authorHandle,
        authorAvatarUrl: "",
        content: row.content,
        townTag,
        channelId,
        repliesCount,
        repostsCount,
        likesCount,
        liked,
        reposted,
        mediaBlobs,
        nostrEventId: row.nostrEventId || row.nostr_event_id || "",
        relayUrl: row.relayUrl || row.relay_url || "",
        createdAt,
        engagementQuality: 1,
        ...abuseFromRow(row),
      };
      if (existingIndex >= 0) {
        const existing = merged[existingIndex];
        merged[existingIndex] = {
          ...existing,
          id,
          postUid: postUid ?? existing.postUid,
          authorHandle,
          authorPubkey: authorPubkey ?? existing.authorPubkey,
          authorDisplayName: hostedPost.authorDisplayName,
          content: row.content,
          townTag,
          channelId: channelId || existing.channelId,
          repliesCount,
          repostsCount,
          likesCount,
          liked,
          reposted,
          mediaBlobs: mediaBlobs.length ? mediaBlobs : existing.mediaBlobs,
          nostrEventId:
            row.nostrEventId || row.nostr_event_id || existing.nostrEventId,
          relayUrl: row.relayUrl || row.relay_url || existing.relayUrl,
          createdAt: existing.createdAt || createdAt,
          ...abuseFromRow(row),
        };
      } else {
        merged.push(hostedPost);
      }
    }
    merged.sort((a, b) => b.id - a.id);
    save(merged.slice(0, 100));
  } catch {
    // Local portfolio still works when Turso is not configured.
  }
}

export function listWebUserPosts(town?: string): WebUserPost[] {
  const all = load();
  if (!town || town === "all") return all;
  return all.filter(
    (p) => p.townTag === town || p.townTag === `hbcu-town:${town}`,
  );
}

export async function createWebUserPost(input: {
  content: string;
  townTag: string;
  channelId?: string;
  mediaHashes?: string[];
}): Promise<WebUserPost> {
  const handle = getCurrentHandle();
  const display = getCurrentDisplayName();
  const body =
    input.content.trim() ||
    (input.mediaHashes && input.mediaHashes.length > 0 ? "📎" : "");
  let nostrEventId = "";
  let relayUrl = "";
  let nostrEvent: unknown;
  const note = signWebNote(body, [
    ["t", "hbcu-intranet"],
    ["t", "blkspace"],
    ["t", input.townTag],
  ]);
  if (note) {
    try {
      const published = await publishToRelays(note);
      if (published.ok) {
        nostrEventId = note.id;
        relayUrl = published.relayUrl;
        nostrEvent = note;
      }
    } catch {
      // The hosted post still saves when every relay refuses the socket.
    }
  }
  const post: WebUserPost = {
    id: Date.now(),
    postUid:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `web-post-${Date.now()}`,
    authorHandle: handle,
    authorDisplayName: display || handle,
    authorAvatarUrl: "",
    content: body,
    townTag: input.townTag,
    channelId: (input.channelId || "general").replace(/^#/, "").toLowerCase(),
    repliesCount: 0,
    repostsCount: 0,
    likesCount: 0,
    liked: false,
    mediaBlobs: input.mediaHashes ?? [],
    nostrEventId,
    relayUrl,
    createdAt: new Date().toISOString(),
    engagementQuality: 1,
    maliciousScore: 0,
    riskLevel: "low",
  };
  // Await acknowledgement before showing success or granting local demo rewards.
  const abuse = await mirrorPost(post, nostrEvent);
  if (abuse) {
    post.maliciousScore = abuse.maliciousScore;
    post.riskLevel = abuse.riskLevel;
    if (abuse.id) post.id = abuse.id;
    if (abuse.postUid) post.postUid = abuse.postUid;
  }
  const next = [post, ...load()];
  save(next);
  return post;
}

export function clearWebUserPosts() {
  localStorage.removeItem(LS_KEY);
}

/** Mutate a user-created post’s like counts (seed posts use web-userspace map). */
export function patchWebUserPostLikes(
  postId: number,
  liked: boolean,
  likesCount: number,
): boolean {
  const all = load();
  const i = all.findIndex((p) => p.id === postId);
  if (i < 0) return false;
  all[i] = { ...all[i], liked, likesCount };
  save(all);
  return true;
}
