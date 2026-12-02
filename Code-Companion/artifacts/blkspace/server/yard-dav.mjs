/**
 * BlkSpace file sharing: WebDAV over yard-share.
 * Windows 8/10: Add a network location → http://HOST:24442/dav
 * or Explorer \\HOST@24442\DavWWWRoot\dav
 */
import { createReadStream, createWriteStream } from "node:fs";
import {
  mkdir,
  readdir,
  rm,
  stat,
  unlink,
} from "node:fs/promises";
import nodePath from "node:path";
import { realpathSync } from "node:fs";
import { HttpError } from "./http.mjs";
import { isSafeSharePath } from "../src/lib/console-yard.ts";

const PREFIX = "/dav";
const MAX_PUT = 2 * 1024 * 1024 * 1024;

function escapeXml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function davHref(rel) {
  const path = rel ? `${PREFIX}/${rel.split("/").map(encodeURIComponent).join("/")}` : PREFIX;
  return `${path}/`.replace(/\/\/$/, "/");
}

function resolveSafe(root, rel) {
  const clean = String(rel || "").replace(/^\/+/, "").replace(/\/+$/, "");
  if (clean && !isSafeSharePath(clean)) throw new HttpError(404, "Not found.");
  const full = nodePath.resolve(root, clean || ".");
  const base = nodePath.resolve(root);
  if (full !== base && !full.startsWith(base + nodePath.sep)) {
    throw new HttpError(404, "Not found.");
  }
  return { full, rel: clean };
}

function propfindItem(href, info, name) {
  const dir = info.isDirectory();
  const when = new Date(info.mtime).toUTCString();
  return `<D:response>
<D:href>${escapeXml(href)}</D:href>
<D:propstat>
<D:prop>
<D:displayname>${escapeXml(name || href)}</D:displayname>
<D:getlastmodified>${when}</D:getlastmodified>
${dir ? "<D:resourcetype><D:collection/></D:resourcetype>" : `<D:resourcetype/><D:getcontentlength>${info.size}</D:getcontentlength>`}
</D:prop>
<D:status>HTTP/1.1 200 OK</D:status>
</D:propstat>
</D:response>`;
}

export async function handleYardDav(req, res, { root, path }) {
  const rel = path === PREFIX || path === `${PREFIX}/` ? "" : path.slice(PREFIX.length + 1);
  const method = req.method || "GET";

  res.setHeader("DAV", "1");
  res.setHeader(
    "Allow",
    "OPTIONS, GET, HEAD, PUT, DELETE, MKCOL, PROPFIND",
  );

  if (method === "OPTIONS") {
    res.writeHead(200);
    res.end();
    return;
  }

  if (method === "PROPFIND") {
    await mkdir(root, { recursive: true });
    const { full, rel: safe } = resolveSafe(root, rel);
    const info = await stat(full).catch(() => null);
    if (!info) throw new HttpError(404, "Not found.");
    const depth = String(req.headers.depth || "1");
    const items = [
      propfindItem(davHref(safe), info, safe.split("/").pop() || "BlkSpace"),
    ];
    if (depth !== "0" && info.isDirectory()) {
      const names = await readdir(full);
      for (const name of names) {
        const childRel = safe ? `${safe}/${name}` : name;
        if (!isSafeSharePath(childRel) && childRel !== "") continue;
        const childInfo = await stat(nodePath.join(full, name)).catch(() => null);
        if (!childInfo) continue;
        items.push(propfindItem(davHref(childRel), childInfo, name));
      }
    }
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<D:multistatus xmlns:D="DAV:">
${items.join("\n")}
</D:multistatus>`;
    res.writeHead(207, {
      "content-type": "application/xml; charset=utf-8",
    });
    res.end(xml);
    return;
  }

  if (method === "MKCOL") {
    const { full, rel: safe } = resolveSafe(root, rel);
    if (!safe) throw new HttpError(403, "Cannot replace the share root.");
    await mkdir(full, { recursive: true });
    res.writeHead(201);
    res.end();
    return;
  }

  if (method === "PUT") {
    const { full, rel: safe } = resolveSafe(root, rel);
    if (!safe) throw new HttpError(403, "Pick a file name.");
    await mkdir(nodePath.dirname(full), { recursive: true });
    await new Promise((resolve, reject) => {
      let size = 0;
      const out = createWriteStream(full);
      req.on("data", (chunk) => {
        size += chunk.length;
        if (size > MAX_PUT) {
          req.destroy();
          out.destroy();
          unlink(full).catch(() => {});
          reject(new HttpError(413, "File is over 2 GB."));
        }
      });
      req.pipe(out);
      out.on("finish", resolve);
      out.on("error", reject);
      req.on("error", reject);
    });
    res.writeHead(201);
    res.end();
    return;
  }

  if (method === "DELETE") {
    const { full, rel: safe } = resolveSafe(root, rel);
    if (!safe) throw new HttpError(403, "Cannot delete the share root.");
    await rm(full, { recursive: true, force: true });
    res.writeHead(204);
    res.end();
    return;
  }

  if (method === "GET" || method === "HEAD") {
    const { full } = resolveSafe(root, rel);
    let actual;
    try {
      actual = realpathSync(full);
      const base = realpathSync(root);
      if (actual !== base && !actual.startsWith(base + nodePath.sep)) {
        throw new HttpError(404, "Not found.");
      }
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(404, "Not found.");
    }
    const info = await stat(actual);
    if (info.isDirectory()) {
      throw new HttpError(405, "Use PROPFIND for folders.");
    }
    res.writeHead(200, {
      "content-type": "application/octet-stream",
      "content-length": info.size,
    });
    if (method === "HEAD") return res.end();
    createReadStream(actual).pipe(res);
    return;
  }

  throw new HttpError(405, "Method not allowed.");
}

export function lanDavUrls(httpUrls) {
  return httpUrls.map((url) => `${url.replace(/\/$/, "")}/dav`);
}

export function lanDavUnc(httpUrls) {
  const out = [];
  for (const url of httpUrls) {
    try {
      const u = new URL(url);
      out.push(`\\\\${u.hostname}@${u.port || "80"}\\DavWWWRoot\\dav`);
    } catch {
      /* skip */
    }
  }
  return out;
}
