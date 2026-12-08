/**
 * Shared Content Hub shelf. Every topic and kind. Sample cards stay labeled.
 */
import { hostedPost } from "@/lib/hosted-api";
import type { HubItem, HubItemKind, HubTopic } from "@/lib/content-hub";

export async function saveSharedHub(item: HubItem) {
  const res = await hostedPost("/api/yards/hub", {
    id: item.id,
    handle: item.authorHandle,
    topic: item.topic,
    kind: item.kind,
    title: item.title,
    body: item.body,
    mediaUrl: item.mediaUrl,
    authorDisplayName: item.authorDisplayName,
    yardId: item.yardId,
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.ok === false) {
    throw new Error(body?.error || "Could not save that to the yard.");
  }
  return body;
}

export async function loadSharedHub(
  topic: HubTopic | "all" = "all",
): Promise<HubItem[] | null> {
  try {
    const query =
      topic && topic !== "all" ? `?topic=${encodeURIComponent(topic)}` : "";
    const res = await fetch(`/api/yards/hub${query}`);
    if (!res.ok) return null;
    const body = await res.json();
    if (!Array.isArray(body?.items)) return null;
    return body.items as HubItem[];
  } catch {
    return null;
  }
}

export function hubKindOk(kind: string): kind is HubItemKind {
  return (
    kind === "post" ||
    kind === "video" ||
    kind === "article" ||
    kind === "stream" ||
    kind === "portfolio" ||
    kind === "lesson" ||
    kind === "playable" ||
    kind === "audio" ||
    kind === "pin"
  );
}
