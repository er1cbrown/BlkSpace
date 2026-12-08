/**
 * The browser holds one stream to the machine that hosts the yard.
 * Race frames and scroll lines arrive on that stream.
 */
import { createHttpAuthHeader } from "@/lib/auth";
import type { RaceEntry, TypeverseRace } from "@/lib/typeverse-races";

export interface HostRaceEntry {
  handle: string;
  progress: number;
  finishedAt?: string;
}

export interface HostFrame {
  channel: "ready" | "race" | "scroll";
  yardId?: string;
  raceId?: string;
  status?: string;
  startedAt?: string;
  winnerHandle?: string;
  hostHandle?: string;
  handle?: string;
  progress?: number;
  entries?: HostRaceEntry[];
  channelId?: string;
  line?: {
    id: number;
    yardId: string;
    channelId: string;
    handle: string;
    body: string;
    createdAt: string;
  };
}

export function applyRaceFrame(current: TypeverseRace, frame: HostFrame): TypeverseRace {
  let entries = current.entries;
  if (Array.isArray(frame.entries) && frame.entries.length > 0) {
    const incoming = new Map(frame.entries.map((entry) => [entry.handle, entry]));
    const seen = new Set(entries.map((entry) => entry.handle));
    entries = entries.map((entry) => {
      const next = incoming.get(entry.handle);
      return next
        ? {
            ...entry,
            progress: typeof next.progress === "number" ? next.progress : entry.progress,
            finishedAt: next.finishedAt || entry.finishedAt,
          }
        : entry;
    });
    for (const entry of frame.entries) {
      if (seen.has(entry.handle)) continue;
      entries = [
        ...entries,
        {
          handle: entry.handle,
          progress: entry.progress || 0,
          finishedAt: entry.finishedAt || "",
          accuracy: 0,
          vehicle: null,
        } satisfies RaceEntry,
      ];
    }
  } else if (frame.handle && typeof frame.progress === "number") {
    entries = entries.map((entry) =>
      entry.handle === frame.handle ? { ...entry, progress: frame.progress as number } : entry,
    );
  }
  const status = frame.status === "done" || frame.status === "open" ? frame.status : current.status;
  return {
    ...current,
    status,
    startedAt: frame.startedAt || current.startedAt,
    winnerHandle: frame.winnerHandle || current.winnerHandle,
    entries,
  };
}

export function openHostChannel(yardId: string, onFrame: (frame: HostFrame) => void) {
  const ctrl = new AbortController();
  const url = `/api/host/channel?yard=${encodeURIComponent(yardId)}`;
  void (async () => {
    try {
      const res = await fetch(url, {
        headers: {
          accept: "text/event-stream",
          authorization: createHttpAuthHeader(url, "GET", ""),
        },
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) return;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      while (!ctrl.signal.aborted) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buf += decoder.decode(chunk.value, { stream: true });
        const blocks = buf.split("\n\n");
        buf = blocks.pop() || "";
        for (const block of blocks) {
          const data = block
            .split("\n")
            .filter((line) => line.startsWith("data:"))
            .map((line) => line.slice(5).trim())
            .join("\n");
          if (!data || data.startsWith(":")) continue;
          try {
            onFrame(JSON.parse(data) as HostFrame);
          } catch {
            /* A torn frame waits for the next block. */
          }
        }
      }
    } catch {
      /* The desk poll still carries the race and the scroll. */
    }
  })();
  return () => ctrl.abort();
}
