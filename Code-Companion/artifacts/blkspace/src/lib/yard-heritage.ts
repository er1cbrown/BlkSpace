/**
 * Shared heritage shelf. The three entries stay on the yard.
 */
import { hostedPost } from "@/lib/hosted-api";

export interface HeritageEntry {
  id: string;
  title: string;
  place: string;
  year: string;
  body: string;
}

export interface HeritageOpen {
  handle: string;
  openedAt: string;
}

export interface HeritageNote {
  handle: string;
  note: string;
  updatedAt: string;
}

export interface HeritageShelf {
  entries: HeritageEntry[];
  opened: HeritageOpen[];
  notes: HeritageNote[];
}

export async function openHeritageShelf(handle: string) {
  const res = await hostedPost("/api/yards/heritage", { handle, opened: true });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.ok === false) {
    throw new Error(body?.error || "Could not save that to the yard.");
  }
  return body;
}

export async function saveHeritageNote(handle: string, note: string) {
  const res = await hostedPost("/api/yards/heritage", { handle, note });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.ok === false) {
    throw new Error(body?.error || "Could not save that to the yard.");
  }
  return body;
}

export async function loadHeritageShelf(): Promise<HeritageShelf | null> {
  try {
    const res = await fetch("/api/yards/heritage");
    if (!res.ok) return null;
    const body = await res.json();
    if (!Array.isArray(body?.entries)) return null;
    return {
      entries: body.entries,
      opened: Array.isArray(body.opened) ? body.opened : [],
      notes: Array.isArray(body.notes) ? body.notes : [],
    };
  } catch {
    return null;
  }
}
