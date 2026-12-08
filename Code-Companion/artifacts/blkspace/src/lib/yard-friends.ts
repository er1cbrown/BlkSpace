/**
 * Shared top friends. The names on a page stay on the yard.
 */
import { hostedPost } from "@/lib/hosted-api";

export interface YardFriend {
  handle: string;
  label: string;
}

export async function saveSharedFriends(handle: string, friends: string[]) {
  const res = await hostedPost("/api/yards/friends", {
    handle,
    friends: [...new Set(
      friends
        .map((name) => name.trim().toLowerCase())
        .filter(Boolean),
    )].slice(0, 8),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.ok === false) {
    throw new Error(body?.error || "Could not save that to the yard.");
  }
  return body;
}

export async function loadYardFriends(handle: string): Promise<YardFriend[]> {
  try {
    const res = await fetch(
      `/api/yards/friends?handle=${encodeURIComponent(handle)}`,
    );
    if (!res.ok) return [];
    const body = await res.json();
    if (!body || body.ok === false || !Array.isArray(body.friends)) return [];
    return body.friends as YardFriend[];
  } catch {
    return [];
  }
}
