/**
 * Wall video upload. Stream is used when this host has it. Otherwise the
 * bytes go to the yard and come back as a link anyone on this host can play.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { createHttpAuthHeader } from "@/lib/auth";

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
import { uploadHostedMedia } from "@/lib/remote-media";

const EXT_BY_MIME: Record<string, string> = {
  "video/mp4": "mp4",
  "application/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "video/x-m4v": "m4v",
  "video/x-msvideo": "avi",
  "video/x-matroska": "mkv",
  "video/3gpp": "3gp",
  "video/3gpp2": "3g2",
};

const NAME_EXT =
  /\.(mp4|m4v|webm|mov|avi|mkv|3gp|3gpp|3g2)$/i;

export function uploadName(file: File): string {
  const raw = (file.name.split(/[/\\]/).pop() || "").slice(0, 80).trim();
  const base = raw || "clip";
  if (NAME_EXT.test(base)) return base;
  const mime = file.type.toLowerCase().split(";", 1)[0].trim();
  const ext =
    EXT_BY_MIME[mime] || (mime.startsWith("video/") ? "mp4" : "mp4");
  const stem = base.replace(/\.$/, "") || "clip";
  return `${stem}.${ext}`;
}

export async function sha256Blob(blob: Blob): Promise<string> {
  const hasher = sha256.create();
  const reader = blob.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) hasher.update(value);
  }
  return bytesToHex(hasher.digest());
}

async function postYardVideo(file: File): Promise<string> {
  const name = uploadName(file);
  const route = `/api/yards/video?name=${encodeURIComponent(name)}`;
  const mime = file.type.toLowerCase().startsWith("video/")
    ? file.type
    : "application/octet-stream";
  const payload = await sha256Blob(file);
  let res: Response;
  try {
    res = await fetch(route, {
      method: "POST",
      headers: {
        "content-type": mime,
        authorization: createHttpAuthHeader(route, "POST", new Uint8Array(), payload),
      },
      body: file,
    });
  } catch {
    throw new Error("Could not reach the yard to upload this video.");
  }
  const body = (await res.json().catch(() => null)) as {
    url?: string;
    error?: string;
  } | null;
  const url = String(body?.url || "");
  if (!res.ok || !url.startsWith("/api/yards/video/")) {
    throw new Error(body?.error || `Video upload failed (${res.status}).`);
  }
  return new URL(url, window.location.origin).href;
}

/** Public URL for one video. Throws when the bytes did not land. */
export async function uploadVideoFile(file: File): Promise<string> {
  try {
    const hosted = await uploadHostedMedia(file);
    if (hosted) return hosted;
  } catch {
    /* Stream/R2 off or blocked — yard on this host still takes the file. */
  }
  return postYardVideo(file);
}
