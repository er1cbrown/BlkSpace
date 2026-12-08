/**
 * Shared resume. A private GPA stays off this payload.
 */
import { hostedPost } from "@/lib/hosted-api";
import type { ProProfileData } from "@/components/profile/ProProfileTab";

export async function saveSharedPro(handle: string, json: string) {
  let parsed: Partial<ProProfileData> = {};
  try {
    parsed = JSON.parse(json) as Partial<ProProfileData>;
  } catch {
    parsed = {};
  }
  const res = await hostedPost("/api/yards/pro", {
    handle,
    headline: parsed.headline || "",
    openToWork: parsed.openToWork === true,
    openToResearch: parsed.openToResearch === true,
    major: parsed.major || "",
    graduationYear: parsed.graduationYear || "",
    skills: Array.isArray(parsed.skills) ? parsed.skills : [],
    experience: parsed.experience || "",
    portfolioUrl: parsed.portfolioUrl || "",
    gpa: parsed.gpa || "",
    gpaVisibility: parsed.gpaVisibility || "private",
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.ok === false) {
    throw new Error(body?.error || "Could not save that to the yard.");
  }
  return body;
}

export async function loadYardPro(handle: string): Promise<ProProfileData | null> {
  try {
    const res = await fetch(`/api/yards/pro?handle=${encodeURIComponent(handle)}`);
    if (!res.ok) return null;
    const body = await res.json();
    if (!body || body.ok === false || !body.pro) return null;
    return body.pro as ProProfileData;
  } catch {
    return null;
  }
}
