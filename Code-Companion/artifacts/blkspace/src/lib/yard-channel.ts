/**
 * Shared yard channel scroll. Many handles read the same lines.
 */
import { getCurrentHandle } from "@/lib/auth";
import { hostedPost } from "@/lib/hosted-api";

export interface YardChannel {
  id: string;
  name: string;
  createdBy?: string;
}

export interface YardChannelLine {
  id: number;
  yardId: string;
  channelId: string;
  handle: string;
  body: string;
  createdAt: string;
}

const DEFAULTS: YardChannel[] = [
  { id: "general", name: "#general" },
  { id: "events", name: "#events" },
  { id: "study-hall", name: "#study-hall" },
];

export function channelSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^#/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
}

export async function listYardChannels(yardId: string): Promise<YardChannel[]> {
  try {
    const res = await fetch(
      `/api/yards/channels?yard=${encodeURIComponent(yardId)}`,
    );
    if (!res.ok) return DEFAULTS;
    const body = await res.json();
    return Array.isArray(body.channels) && body.channels.length
      ? body.channels
      : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

export async function createYardChannel(
  yardId: string,
  name: string,
): Promise<string> {
  const res = await hostedPost("/api/yards/channels", {
    yardId,
    names: [name],
    handle: getCurrentHandle(),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.ok === false) {
    throw new Error(body?.error || "Could not add that channel.");
  }
  const created = Array.isArray(body.channelsCreated) ? body.channelsCreated : [];
  return String(created[0] || channelSlug(name));
}

export async function listYardChannelLines(
  yardId: string,
  channelId: string,
): Promise<YardChannelLine[]> {
  const slug = channelSlug(channelId);
  try {
    const res = await fetch(
      `/api/yards/channels/lines?yard=${encodeURIComponent(yardId)}&channel=${encodeURIComponent(slug)}`,
    );
    if (!res.ok) return [];
    const body = await res.json();
    return Array.isArray(body.lines) ? body.lines : [];
  } catch {
    return [];
  }
}

export async function postYardChannelLine(
  yardId: string,
  channelId: string,
  body: string,
): Promise<YardChannelLine> {
  const res = await hostedPost("/api/yards/channels/lines", {
    yardId,
    channelId: channelSlug(channelId),
    body,
    handle: getCurrentHandle(),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || json?.ok === false) {
    throw new Error(json?.error || "Could not send that line.");
  }
  return json.line as YardChannelLine;
}
