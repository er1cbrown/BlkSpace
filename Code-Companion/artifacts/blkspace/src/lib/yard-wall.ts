/**
 * Shared profile wall. A note stays on the page handle.
 */
import { getCurrentHandle } from "@/lib/auth";
import { hostedPost } from "@/lib/hosted-api";

export interface YardWallNote {
  id: number;
  wallHandle: string;
  authorHandle: string;
  authorDisplayName: string;
  content: string;
  createdAt: string;
  approved: boolean;
}

export async function saveYardWallNote(wallHandle: string, content: string) {
  const res = await hostedPost("/api/yards/wall", {
    wallHandle,
    handle: getCurrentHandle(),
    content,
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.ok === false) {
    throw new Error(body?.error || "Could not save that to the yard.");
  }
  return body;
}

export async function loadYardWall(handle: string): Promise<YardWallNote[]> {
  try {
    const res = await fetch(
      `/api/yards/wall?handle=${encodeURIComponent(handle)}`,
    );
    if (!res.ok) return [];
    const body = await res.json();
    if (!body || body.ok === false || !Array.isArray(body.notes)) return [];
    return body.notes as YardWallNote[];
  } catch {
    return [];
  }
}
