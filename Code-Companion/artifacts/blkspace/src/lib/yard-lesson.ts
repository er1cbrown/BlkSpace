/**
 * Shared Markets 101 completion. The lesson text stays in the app.
 */
import { hostedPost } from "@/lib/hosted-api";

export const MARKETS_101_LESSON = "markets-101";

export interface YardLessonMark {
  handle: string;
  lesson: string;
  finishedAt: string;
}

export async function saveYardLesson(handle: string) {
  const res = await hostedPost("/api/yards/lesson", {
    handle,
    lesson: MARKETS_101_LESSON,
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.ok === false) {
    throw new Error(body?.error || "Could not save that to the yard.");
  }
  return body;
}

export async function loadYardLesson(): Promise<YardLessonMark[]> {
  try {
    const res = await fetch("/api/yards/lesson");
    if (!res.ok) return [];
    const body = await res.json();
    if (!Array.isArray(body?.finished)) return [];
    return body.finished as YardLessonMark[];
  } catch {
    return [];
  }
}
