/**
 * Shared HTTPS photo links and one HTTPS audio link.
 * The picture file and the audio file stay in this browser.
 * A second laptop across the internet still needs Turso.
 */
import { hostedPost } from "@/lib/hosted-api";

export interface YardLinks {
  handle: string;
  photos: string[];
  audioUrl: string;
  trackName: string;
  updatedAt: string;
}

export function httpsMediaLink(value: string): string {
  const text = String(value || "").trim();
  if (!text || text.startsWith("data:") || text.startsWith("blob:") || text.length > 500) {
    return "";
  }
  try {
    const url = new URL(text);
    if (url.protocol !== "https:" || url.username || url.password) return "";
    return url.href;
  } catch {
    return "";
  }
}

export async function saveSharedLinks(
  handle: string,
  patch: { photos?: string[]; audioUrl?: string; trackName?: string },
) {
  const body: {
    handle: string;
    photos?: string[];
    audioUrl?: string;
    trackName?: string;
  } = { handle };
  if (patch.photos) {
    const photos = [
      ...new Set(patch.photos.map((item) => httpsMediaLink(item)).filter(Boolean)),
    ].slice(0, 8);
    if (patch.photos.some((item) => item.trim()) && photos.length === 0) {
      throw new Error("Use an https link. A data URL stays in this browser.");
    }
    body.photos = photos;
  }
  if (patch.audioUrl !== undefined) {
    const audioUrl = httpsMediaLink(patch.audioUrl);
    if (patch.audioUrl.trim() && !audioUrl) {
      throw new Error("Use an https link. A data URL stays in this browser.");
    }
    body.audioUrl = audioUrl;
  }
  if (patch.trackName !== undefined) {
    body.trackName = String(patch.trackName || "")
      .replace(/[\u0000-\u001f]/g, "")
      .trim()
      .slice(0, 80);
  }
  const res = await hostedPost("/api/yards/links", body);
  const saved = await res.json().catch(() => null);
  if (!res.ok || saved?.ok === false) {
    throw new Error(saved?.error || "Could not save that to the yard.");
  }
  return saved;
}

export async function loadYardLinks(handle: string): Promise<YardLinks | null> {
  try {
    const res = await fetch(
      `/api/yards/links?handle=${encodeURIComponent(handle)}`,
    );
    if (!res.ok) return null;
    const body = await res.json();
    if (!body || body.ok === false || !body.links) return null;
    const photos = Array.isArray(body.links.photos)
      ? body.links.photos.filter(
          (item: unknown) => typeof item === "string" && item.startsWith("https://"),
        )
      : [];
    const audioUrl =
      typeof body.links.audioUrl === "string" &&
      body.links.audioUrl.startsWith("https://")
        ? body.links.audioUrl
        : "";
    return {
      handle: String(body.links.handle || handle),
      photos,
      audioUrl,
      trackName: typeof body.links.trackName === "string" ? body.links.trackName : "",
      updatedAt: String(body.links.updatedAt || ""),
    };
  } catch {
    return null;
  }
}
