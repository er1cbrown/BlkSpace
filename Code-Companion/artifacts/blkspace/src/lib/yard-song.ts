/**
 * Shared profile song name. The audio file stays in this browser.
 */
import { hostedPost } from "@/lib/hosted-api";

export interface YardSong {
  handle: string;
  trackName: string;
  updatedAt: string;
}

export function songNameOnly(trackName: string): string {
  return String(trackName || "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim()
    .slice(0, 80);
}

export async function saveSharedSongName(handle: string, trackName: string) {
  const res = await hostedPost("/api/yards/song", {
    handle,
    trackName: songNameOnly(trackName),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.ok === false) {
    throw new Error(body?.error || "Could not save that to the yard.");
  }
  return body;
}

export async function loadYardSong(handle: string): Promise<YardSong | null> {
  try {
    const res = await fetch(
      `/api/yards/song?handle=${encodeURIComponent(handle)}`,
    );
    if (!res.ok) return null;
    const body = await res.json();
    if (!body || body.ok === false || !body.song?.trackName) return null;
    return body.song as YardSong;
  } catch {
    return null;
  }
}
