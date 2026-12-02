import { createHash, createHmac, createSign, randomUUID } from "node:crypto";
import { HttpError } from "./http.mjs";

const IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/bmp",
  "image/heic",
  "image/heif",
]);
const IMAGE_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "gif",
  "webp",
  "avif",
  "bmp",
  "heic",
  "heif",
]);
const AUDIO_MIME_TYPES = new Set([
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/x-m4a",
  "audio/aac",
  "audio/x-aac",
  "audio/ogg",
  "application/ogg",
  "audio/opus",
  "audio/wav",
  "audio/x-wav",
  "audio/flac",
  "audio/x-flac",
]);
const AUDIO_EXTENSIONS = new Set([
  "mp3",
  "m4a",
  "aac",
  "ogg",
  "oga",
  "opus",
  "wav",
  "flac",
]);
const VIDEO_MIME_TYPES = new Set([
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-m4v",
  "video/x-msvideo",
  "video/x-matroska",
  "video/3gpp",
  "video/3gpp2",
]);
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
const PDF_MIME_TYPES = new Set(["application/pdf"]);
const PDF_EXTENSIONS = new Set(["pdf"]);
const DOCUMENT_MIME_TYPES = new Set([
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/rtf",
  "application/x-rtf",
  "application/json",
  "text/json",
  "application/zip",
  "application/x-zip-compressed",
  "text/plain",
  "text/markdown",
  "text/csv",
]);
const DOCUMENT_EXTENSIONS = new Set([
  "doc",
  "docx",
  "rtf",
  "json",
  "zip",
  "txt",
  "md",
  "csv",
]);
const STREAM_HOSTS = new Set([
  "iframe.videodelivery.net",
  "cloudflarestream.com",
]);
const MEDIA_LIMITS = {
  image: 15 * 1024 * 1024,
  video: 2 * 1024 * 1024 * 1024,
  audio: 25 * 1024 * 1024,
  pdf: 20 * 1024 * 1024,
  document: 15 * 1024 * 1024,
};
const MIME_BY_EXTENSION = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  heic: "image/heic",
  heif: "image/heif",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  avi: "video/x-msvideo",
  mkv: "video/x-matroska",
  "3gp": "video/3gpp",
  "3gpp": "video/3gpp",
  "3g2": "video/3gpp2",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/mp4",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/opus",
  wav: "audio/wav",
  flac: "audio/flac",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  zip: "application/zip",
  rtf: "application/rtf",
};

function envOf(env) {
  const get = (key) => env[key] || "";
  let gcsClientEmail = get("GCS_CLIENT_EMAIL").trim();
  let gcsPrivateKey = get("GCS_PRIVATE_KEY").trim();
  const gcsServiceAccountJson = get("GCS_SERVICE_ACCOUNT_JSON").trim();
  if (gcsServiceAccountJson) {
    try {
      const parsed = JSON.parse(gcsServiceAccountJson);
      gcsClientEmail = String(parsed.client_email || gcsClientEmail).trim();
      gcsPrivateKey = String(parsed.private_key || gcsPrivateKey).trim();
    } catch {
      /* keep explicit fields */
    }
  }
  const gcsBucket = get("GCS_BUCKET").trim();
  const gcsPublicBaseRaw = get("GCS_PUBLIC_BASE_URL").trim();
  const gcsPublicBase = gcsPublicBaseRaw
    ? gcsPublicBaseRaw.replace(/\/$/, "")
    : gcsBucket
      ? `https://storage.googleapis.com/${gcsBucket}`
      : "";
  return {
    accountId: get("CLOUDFLARE_ACCOUNT_ID").trim(),
    apiToken: get("CLOUDFLARE_API_TOKEN").trim(),
    accessKeyId: get("R2_ACCESS_KEY_ID").trim(),
    secretAccessKey: get("R2_SECRET_ACCESS_KEY").trim(),
    bucket: get("R2_BUCKET").trim(),
    publicBase: get("R2_PUBLIC_BASE_URL").trim().replace(/\/$/, ""),
    gcsClientEmail,
    gcsPrivateKey: gcsPrivateKey.replace(/\\n/g, "\n"),
    gcsBucket,
    gcsPublicBase,
  };
}

function isHttpsUrl(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

function extensionOf(filename) {
  const value = String(filename || "")
    .trim()
    .toLowerCase();
  const index = value.lastIndexOf(".");
  return index >= 0 ? value.slice(index + 1) : "";
}

function normalizedMime(mime, extension) {
  const value = String(mime || "")
    .trim()
    .toLowerCase()
    .split(";", 1)[0];
  if (!value || value === "application/octet-stream") {
    return Object.prototype.hasOwnProperty.call(MIME_BY_EXTENSION, extension)
      ? MIME_BY_EXTENSION[extension]
      : value;
  }
  return value;
}

function classifyMedia(mime, filename) {
  const extension = extensionOf(filename);
  if (!extension || extension === "svg") return null;
  const effectiveMime = normalizedMime(mime, extension);
  if (IMAGE_EXTENSIONS.has(extension)) {
    return IMAGE_MIME_TYPES.has(effectiveMime)
      ? { kind: "image", mime: effectiveMime, limit: MEDIA_LIMITS.image }
      : null;
  }
  if (extension === "webm" && effectiveMime.startsWith("audio/")) {
    return { kind: "audio", mime: "audio/webm", limit: MEDIA_LIMITS.audio };
  }
  if (VIDEO_EXTENSIONS.has(extension)) {
    return VIDEO_MIME_TYPES.has(effectiveMime)
      ? { kind: "video", mime: effectiveMime, limit: MEDIA_LIMITS.video }
      : null;
  }
  if (AUDIO_EXTENSIONS.has(extension)) {
    const windowsContainer =
      (extension === "m4a" || extension === "aac") &&
      (effectiveMime === "video/mp4" ||
        effectiveMime === "video/quicktime" ||
        effectiveMime === "application/mp4");
    const audioMime =
      AUDIO_MIME_TYPES.has(effectiveMime) ||
      effectiveMime.startsWith("audio/") ||
      windowsContainer;
    if (!audioMime) return null;
    return {
      kind: "audio",
      mime: AUDIO_MIME_TYPES.has(effectiveMime)
        ? effectiveMime
        : MIME_BY_EXTENSION[extension],
      limit: MEDIA_LIMITS.audio,
    };
  }
  if (PDF_EXTENSIONS.has(extension)) {
    return PDF_MIME_TYPES.has(effectiveMime)
      ? { kind: "pdf", mime: effectiveMime, limit: MEDIA_LIMITS.pdf }
      : null;
  }
  if (DOCUMENT_EXTENSIONS.has(extension)) {
    return DOCUMENT_MIME_TYPES.has(effectiveMime)
      ? { kind: "document", mime: effectiveMime, limit: MEDIA_LIMITS.document }
      : null;
  }
  return null;
}

const YARD_MEDIA_PATH =
  /^\/api\/yards\/(?:image\/img_[a-f0-9]{16}\.(?:jpe?g|png|gif|webp)|audio\/aud_[a-f0-9]{16}\.(?:mp3|m4a|aac|ogg|oga|opus|wav|flac|webm)|video\/vid_[a-f0-9]{16}\.(?:mp4|m4v|webm|mov|avi|mkv|3gp|3gpp|3g2))$/;

function requestHostname(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    return new URL(`http://${raw}`).hostname.replace(/^\[|\]$/g, "").toLowerCase();
  } catch {
    return "";
  }
}

function yardMediaHostOk(url, env) {
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host === "::1") return true;
  const requestHost = requestHostname(env.REQUEST_HOST);
  if (requestHost && host === requestHost) return true;
  const origins = String(env.PUBLIC_ORIGINS || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  for (const origin of origins) {
    try {
      if (new URL(origin).hostname.toLowerCase() === host) return true;
    } catch {
      /* skip a bad origin */
    }
  }
  return false;
}

function isYardMediaUrl(value, env) {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    return false;
  }
  if (url.username || url.password || url.hash) return false;
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (!YARD_MEDIA_PATH.test(url.pathname)) return false;
  return yardMediaHostOk(url, env);
}

export function isAllowedHostedMediaUrl(value, env = {}) {
  if (isYardMediaUrl(value, env)) return true;
  if (!isHttpsUrl(value)) return false;
  const url = new URL(String(value));
  if (
    STREAM_HOSTS.has(url.hostname) ||
    url.hostname.endsWith(".cloudflarestream.com")
  )
    return true;
  const publicBases = [];
  const r2Base = String(env.R2_PUBLIC_BASE_URL || "")
    .trim()
    .replace(/\/$/, "");
  if (r2Base) publicBases.push(r2Base);
  const gcsBaseRaw = String(env.GCS_PUBLIC_BASE_URL || "").trim().replace(/\/$/, "");
  const gcsBase = gcsBaseRaw || (env.GCS_BUCKET ? `https://storage.googleapis.com/${env.GCS_BUCKET}` : "");
  if (gcsBase) publicBases.push(gcsBase);
  for (const publicBase of publicBases) {
    if (!isHttpsUrl(publicBase)) continue;
    try {
      const base = new URL(publicBase);
      const basePath = base.pathname.replace(/\/$/, "");
      if (
        url.origin === base.origin &&
        (basePath === "" ||
          url.pathname === basePath ||
          url.pathname.startsWith(`${basePath}/`))
      ) {
        return true;
      }
    } catch {
      /* skip */
    }
  }
  return false;
}

function hmac(key, value) {
  return createHmac("sha256", key).update(value).digest();
}

function sha256Hex(value) {
  return createHash("sha256").update(value).digest("hex");
}

/** Presigned PUT. The phone uploads straight to R2; the secret stays here. */
function presignR2Put(cfg, key) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const region = "auto";
  const service = "s3";
  const host = `${cfg.accountId}.r2.cloudflarestorage.com`;
  const canonicalUri =
    "/" + [cfg.bucket, ...key.split("/")].map(encodeURIComponent).join("/");
  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const signedHeaders = "host";
  const params = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${cfg.accessKeyId}/${scope}`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", "3600"],
    ["X-Amz-SignedHeaders", signedHeaders],
  ].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const canonicalQuery = params
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
  const canonicalRequest = [
    "PUT",
    canonicalUri,
    canonicalQuery,
    `host:${host}\n`,
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");
  let signingKey = hmac(`AWS4${cfg.secretAccessKey}`, dateStamp);
  signingKey = hmac(signingKey, region);
  signingKey = hmac(signingKey, service);
  signingKey = hmac(signingKey, "aws4_request");
  const signature = createHmac("sha256", signingKey)
    .update(stringToSign)
    .digest("hex");
  return `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

function safeKey(filename) {
  const base = String(filename || "file")
    .split(/[/\\]/)
    .pop()
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 80);
  const day = new Date().toISOString().slice(0, 10);
  return `portfolio/${day}/${randomUUID()}-${base}`;
}

function gcsReady(cfg) {
  return Boolean(
    cfg.gcsClientEmail &&
      cfg.gcsPrivateKey &&
      cfg.gcsBucket &&
      isHttpsUrl(cfg.gcsPublicBase),
  );
}

/** Presigned PUT for Google Cloud Storage (V4, service account). */
function presignGcsPut(cfg, key) {
  const now = new Date();
  const googDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = googDate.slice(0, 8);
  const credentialScope = `${dateStamp}/auto/storage/goog4_request`;
  const host = "storage.googleapis.com";
  const canonicalUri =
    "/" + [cfg.gcsBucket, ...key.split("/")].map(encodeURIComponent).join("/");
  const params = [
    ["X-Goog-Algorithm", "GOOG4-RSA-SHA256"],
    ["X-Goog-Credential", `${cfg.gcsClientEmail}/${credentialScope}`],
    ["X-Goog-Date", googDate],
    ["X-Goog-Expires", "3600"],
    ["X-Goog-SignedHeaders", "host"],
  ].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const canonicalQuery = params
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
  const canonicalRequest = [
    "PUT",
    canonicalUri,
    canonicalQuery,
    `host:${host}\n`,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = [
    "GOOG4-RSA-SHA256",
    googDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");
  const signer = createSign("RSA-SHA256");
  signer.update(stringToSign);
  signer.end();
  const signature = signer.sign(cfg.gcsPrivateKey, "hex");
  return `https://${host}${canonicalUri}?${canonicalQuery}&X-Goog-Signature=${signature}`;
}

function r2Ready(cfg) {
  return Boolean(
    cfg.accountId &&
    cfg.accessKeyId &&
    cfg.secretAccessKey &&
    cfg.bucket &&
    isHttpsUrl(cfg.publicBase),
  );
}

function streamReady(cfg) {
  return Boolean(cfg.accountId && cfg.apiToken);
}

async function streamUpload(cfg, filename) {
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${cfg.accountId}/stream/direct_upload`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${cfg.apiToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        maxDurationSeconds: 600,
        meta: { name: filename },
      }),
      signal: AbortSignal.timeout(20_000),
    },
  );
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.success) {
    if (res.status === 401 || res.status === 403) {
      throw new HttpError(
        502,
        `Cloudflare Stream authorization failed (${res.status}). Check CLOUDFLARE_API_TOKEN has Account > Stream > Edit for CLOUDFLARE_ACCOUNT_ID.`,
      );
    }
    throw new HttpError(
      502,
      "Cloudflare Stream could not create an upload. Check Stream is enabled and has available storage.",
    );
  }
  const uid = body.result.uid;
  return {
    provider: "stream",
    method: "POST",
    uploadUrl: body.result.uploadURL,
    publicUrl: `https://iframe.videodelivery.net/${uid}`,
  };
}

/** Called only after the API has authenticated the request. */
export async function uploadTarget(env, body) {
  const cfg = envOf(env);
  const rawFilename = String(body.filename || "file").trim();
  const filename = rawFilename.slice(0, 200);
  const mime = String(body.mime || "");
  const media = classifyMedia(mime, rawFilename);
  if (!media) {
    throw new HttpError(
      400,
      "Unsupported media type. Use a raster image, MP4/MOV/WebM video, common audio, PDF, or document.",
    );
  }
  if (
    !Number.isSafeInteger(body.size) ||
    body.size < 1 ||
    body.size > media.limit
  ) {
    throw new HttpError(
      400,
      `${media.kind} file must be between 1 byte and ${media.limit / 1024 / 1024} MB.`,
    );
  }
  if (media.kind === "video") {
    if (gcsReady(cfg)) {
      const key = safeKey(filename);
      return {
        provider: "gcs",
        method: "PUT",
        uploadUrl: presignGcsPut(cfg, key),
        publicUrl: `${cfg.gcsPublicBase}/${key.split("/").map(encodeURIComponent).join("/")}`,
        headers: { "content-type": media.mime },
      };
    }
    if (!streamReady(cfg))
      throw new HttpError(503, "Cloud video uploads are not configured.");
    return streamUpload(cfg, filename);
  }
  if (gcsReady(cfg)) {
    const key = safeKey(filename);
    return {
      provider: "gcs",
      method: "PUT",
      uploadUrl: presignGcsPut(cfg, key),
      publicUrl: `${cfg.gcsPublicBase}/${key.split("/").map(encodeURIComponent).join("/")}`,
      headers: { "content-type": media.mime },
    };
  }
  if (!r2Ready(cfg))
    throw new HttpError(503, "Cloud file uploads are not configured.");
  const key = safeKey(filename);
  return {
    provider: "r2",
    method: "PUT",
    uploadUrl: presignR2Put(cfg, key),
    publicUrl: `${cfg.publicBase}/${key.split("/").map(encodeURIComponent).join("/")}`,
    headers: { "content-type": media.mime },
  };
}
