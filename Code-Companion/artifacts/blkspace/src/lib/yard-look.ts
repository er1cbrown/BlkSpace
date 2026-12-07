/**
 * Shared MyYard look. The yard file keeps the mood, about line, banner, and accent.
 * Picture files and the profile song stay in this browser.
 */
import { hostedPost } from "@/lib/hosted-api";
import {
  DEFAULT_AESTHETIC,
  type BannerGradientId,
  type MyYardAesthetic,
  type MyYardLayout,
} from "@/lib/myyard-layout";

export interface YardLook {
  handle: string;
  mood: string;
  about: string;
  bannerMode: "gradient" | "solid";
  bannerGradientId: BannerGradientId;
  bannerSolid: string;
  accent: string;
  updatedAt: string;
}

export function lookFromLayout(layout: MyYardLayout) {
  const aesthetic = layout.aesthetic || DEFAULT_AESTHETIC;
  return {
    mood: aesthetic.mood,
    about: aesthetic.about,
    bannerMode: aesthetic.bannerMode === "solid" ? "solid" : "gradient",
    bannerGradientId: aesthetic.bannerGradientId,
    bannerSolid: aesthetic.bannerSolid,
    accent: aesthetic.accent,
  };
}

/** Paint the shared look onto a page. A picture already in this browser stays here. */
export function applySharedLook(
  layout: MyYardLayout,
  look: YardLook | null,
): MyYardLayout {
  if (!look) return layout;
  const aesthetic: MyYardAesthetic = {
    ...(layout.aesthetic || DEFAULT_AESTHETIC),
    mood: look.mood,
    about: look.about,
    accent: look.accent,
  };
  const keepImage =
    aesthetic.bannerMode === "image" &&
    !!(aesthetic.bannerImageDataUrl || aesthetic.bannerImageHash);
  if (!keepImage) {
    aesthetic.bannerMode = look.bannerMode;
    aesthetic.bannerGradientId = look.bannerGradientId;
    aesthetic.bannerSolid = look.bannerSolid;
  }
  return { ...layout, aesthetic };
}

export async function saveSharedYardLook(handle: string, layout: MyYardLayout) {
  const res = await hostedPost("/api/yards/look", {
    handle,
    ...lookFromLayout(layout),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.ok === false) {
    throw new Error(body?.error || "Could not save that to the yard.");
  }
  return body;
}

export async function loadYardLook(handle: string): Promise<YardLook | null> {
  try {
    const res = await fetch(
      `/api/yards/look?handle=${encodeURIComponent(handle)}`,
    );
    if (!res.ok) return null;
    const body = await res.json();
    if (!body || body.ok === false || !body.look) return null;
    return body.look as YardLook;
  } catch {
    return null;
  }
}
