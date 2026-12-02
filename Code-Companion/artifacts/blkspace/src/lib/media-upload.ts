/**
 * Social media-style file attach rules for BlkSpace posts.
 * Storage path: Tauri upload_blob → SQLite blobs + local blob_store (+ Iroh CID when enabled).
 */

export type MediaKind = "image" | "video" | "audio" | "pdf" | "doc" | "other";

/** Max bytes by kind — Tier 0 friendly defaults. */
export const MEDIA_SIZE_LIMITS: Record<MediaKind, number> = {
  image: 15 * 1024 * 1024, // 15 MB
  // Phone and screen clips land past 50 MB. The desktop blob store stays at 50 MB.
  video: 2 * 1024 * 1024 * 1024,
  audio: 25 * 1024 * 1024, // 25 MB
  pdf: 20 * 1024 * 1024, // 20 MB
  doc: 15 * 1024 * 1024,
  other: 10 * 1024 * 1024,
};

/** Absolute ceiling (must match or stay under Rust MAX_UPLOAD_SIZE). */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

/**
 * Ceiling for the browser-local fallback (base64 data URL → IndexedDB).
 *
 * The desktop and hosted paths stream the file and have no such limit. This one
 * does, because base64 inflates by 4/3 and the entire string is held in memory
 * *and* written to IndexedDB, so the 50 MB video ceiling is unreachable by
 * roughly an order of magnitude. 8 MB matches the existing audio precedent in
 * CustomizeStation.
 */
export const WEB_LOCAL_MAX_BYTES = 8 * 1024 * 1024;

/**
 * Guard the browser-local fallback specifically.
 *
 * `isAllowedUpload` validates against the transport ceiling, but the fallback
 * is only chosen *after* hosted upload is found unconfigured — so the
 * path-specific check has to happen at the fallback, not up front.
 */
export function checkWebLocalLimit(
  file: File,
): { ok: true } | { ok: false; reason: string } {
  if (file.size === 0) return { ok: false, reason: "Empty file" };
  if (file.size > WEB_LOCAL_MAX_BYTES) {
    return {
      ok: false,
      reason:
        `${(file.size / (1024 * 1024)).toFixed(1)}MB is too large for browser-only ` +
        `storage (max ${Math.round(WEB_LOCAL_MAX_BYTES / (1024 * 1024))}MB). ` +
        "Use the desktop app, or connect hosted media to upload larger files.",
    };
  }
  return { ok: true };
}

/** HTML accept attribute for composer + create page. */
export const MEDIA_ACCEPT =
  "image/*,video/*,audio/*,.pdf,.doc,.docx,.txt,.md,.csv,.json,.zip,.rtf";

/** X/Twitter-style: one video clip on a wall post (library picker, not Reels). */
export const MEDIA_ACCEPT_VIDEO =
  "video/mp4,video/webm,video/quicktime,video/x-m4v,video/x-msvideo,video/x-matroska,video/3gpp,video/3gpp2,.mp4,.m4v,.webm,.mov,.avi,.mkv,.3gp,.3gpp,.3g2";

export const MAX_VIDEOS_PER_POST = 1;

const EXT_KIND: Record<string, MediaKind> = {
  jpg: "image",
  jpeg: "image",
  png: "image",
  gif: "image",
  webp: "image",
  svg: "image",
  heic: "image",
  heif: "image",
  avif: "image",
  bmp: "image",
  mp4: "video",
  webm: "video",
  mov: "video",
  m4v: "video",
  avi: "video",
  mkv: "video",
  "3gp": "video",
  "3gpp": "video",
  "3g2": "video",
  mp3: "audio",
  m4a: "audio",
  aac: "audio",
  ogg: "audio",
  opus: "audio",
  wav: "audio",
  flac: "audio",
  pdf: "pdf",
  doc: "doc",
  docx: "doc",
  txt: "doc",
  md: "doc",
  csv: "doc",
  json: "doc",
  zip: "doc",
  rtf: "doc",
};

const EXT_MIME: Record<string, string[]> = {
  svg: ["image/svg+xml"],
  jpg: ["image/jpeg"],
  jpeg: ["image/jpeg"],
  png: ["image/png"],
  gif: ["image/gif"],
  webp: ["image/webp"],
  heic: ["image/heic"],
  heif: ["image/heif"],
  avif: ["image/avif"],
  bmp: ["image/bmp"],
  mp4: ["video/mp4"],
  m4v: ["video/mp4", "video/x-m4v"],
  webm: ["video/webm"],
  mov: ["video/quicktime"],
  avi: ["video/x-msvideo"],
  mkv: ["video/x-matroska"],
  "3gp": ["video/3gpp"],
  "3gpp": ["video/3gpp"],
  "3g2": ["video/3gpp2"],
  mp3: ["audio/mpeg", "audio/mp3"],
  m4a: ["audio/mp4", "audio/x-m4a"],
  aac: ["audio/aac", "audio/x-aac", "audio/mp4"],
  ogg: ["audio/ogg", "application/ogg"],
  opus: ["audio/opus", "audio/ogg"],
  wav: ["audio/wav", "audio/x-wav"],
  flac: ["audio/flac", "audio/x-flac"],
  pdf: ["application/pdf"],
  doc: ["application/msword"],
  docx: [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ],
  txt: ["text/plain"],
  md: ["text/plain", "text/markdown"],
  csv: ["text/csv"],
  json: ["application/json", "text/json"],
  zip: ["application/zip", "application/x-zip-compressed"],
  rtf: ["application/rtf", "application/x-rtf"],
};

const MIME_KIND_PREFIX: [string, MediaKind][] = [
  ["image/", "image"],
  ["video/", "video"],
  ["audio/", "audio"],
  ["application/pdf", "pdf"],
];

export function extensionOf(filename: string): string {
  const i = filename.lastIndexOf(".");
  if (i < 0) return "";
  return filename.slice(i + 1).toLowerCase();
}

const VIDEO_EXTENSIONS = new Set([
  "mp4",
  "m4v",
  "webm",
  "mov",
  "avi",
  "mkv",
  "3gp",
  "3gpp",
  "3g2",
]);

function mimeMatchesExtension(file: File): boolean {
  const mime = file.type.toLowerCase().split(";", 1)[0].trim();
  if (!mime || mime === "application/octet-stream") return true;
  const extension = extensionOf(file.name);
  if (!extension && (mime.startsWith("video/") || mime === "application/mp4")) {
    return true;
  }
  // Windows and phones label a .mov as video/mp4, and an .mp4 as video/quicktime.
  if (
    VIDEO_EXTENSIONS.has(extension) &&
    (mime.startsWith("video/") || mime === "application/mp4")
  ) {
    return true;
  }
  return EXT_MIME[extension]?.includes(mime) ?? false;
}

export function mediaKindFromFile(file: {
  name: string;
  type?: string;
}): MediaKind {
  const mime = (file.type || "").toLowerCase();
  for (const [prefix, kind] of MIME_KIND_PREFIX) {
    if (mime === prefix || mime.startsWith(prefix)) return kind;
  }
  const ext = extensionOf(file.name);
  return EXT_KIND[ext] ?? "other";
}

export function mediaKindFromMime(mime: string, filename?: string): MediaKind {
  return mediaKindFromFile({ name: filename || "file", type: mime });
}

export function isAllowedUpload(
  file: File,
): { ok: true } | { ok: false; reason: string } {
  const named = file.name.includes(".");
  const kindGuess = mediaKindFromFile(file);
  if (!named && kindGuess !== "video") {
    return { ok: false, reason: "File needs an extension (e.g. .png, .mp4)" };
  }
  if (!mimeMatchesExtension(file)) {
    return {
      ok: false,
      reason: "File extension and MIME type do not match.",
    };
  }
  const kind = mediaKindFromFile(file);
  if (
    kind === "image" &&
    (file.type.toLowerCase() === "image/svg+xml" ||
      extensionOf(file.name) === "svg")
  ) {
    return {
      ok: false,
      reason: "SVG images are not supported for shared posts.",
    };
  }
  if (kind === "other") {
    return {
      ok: false,
      reason: "Unsupported type. Use image, video, audio, PDF, or common docs.",
    };
  }
  const limit = MEDIA_SIZE_LIMITS[kind];
  if (file.size > limit) {
    return {
      ok: false,
      reason: `${kind} max is ${Math.round(limit / (1024 * 1024))}MB (file is ${(file.size / (1024 * 1024)).toFixed(1)}MB)`,
    };
  }
  if (file.size > MAX_UPLOAD_BYTES && limit <= MAX_UPLOAD_BYTES) {
    return { ok: false, reason: "File exceeds 50MB absolute limit" };
  }
  if (file.size === 0) {
    return { ok: false, reason: "Empty file" };
  }
  return { ok: true };
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function kindLabel(kind: MediaKind): string {
  switch (kind) {
    case "image":
      return "Photo";
    case "video":
      return "Video";
    case "audio":
      return "Audio";
    case "pdf":
      return "PDF";
    case "doc":
      return "File";
    default:
      return "File";
  }
}

/** Read file as raw base64 (no data: prefix) for tauriUploadBlob. */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const b64 = result.includes(",") ? result.split(",")[1] : result;
      resolve(b64 || "");
    };
    reader.onerror = () => reject(reader.error || new Error("Read failed"));
    reader.readAsDataURL(file);
  });
}

export interface PendingAttach {
  /** Local preview URL (object URL) — revoke when removed */
  previewUrl: string;
  /** Blob hash after upload; empty while uploading */
  hash: string;
  filename: string;
  kind: MediaKind;
  mime: string;
  size: number;
  status: "uploading" | "ready" | "error";
  error?: string;
}
