import { createReadStream, readdirSync, statSync } from "node:fs";
import { realpathSync } from "node:fs";
import { networkInterfaces } from "node:os";
import nodePath from "node:path";
import { fileURLToPath } from "node:url";
import { authenticate, createWriteLimiter } from "./auth.mjs";
import { HttpError, json, readJson } from "./http.mjs";
import { uploadTarget } from "./media.mjs";
import { createConnect } from "./connect.mjs";
import { createYards } from "./yards.mjs";
import { createYardDesk } from "./yard-desk.mjs";
import { createYardLive } from "./yard-live.mjs";
import { createYardHotel, defaultYardHotelFile } from "./yard-hotel.mjs";
import { createLinkSpace, defaultLinkSpaceFile } from "./link-space.mjs";
import { createYardRemote, withYardDoc } from "./yard-remote.mjs";
import { createYardFeed, defaultYardFeedFile } from "./yard-feed.mjs";
import { createYardConnect, defaultYardConnectFile } from "./yard-connect.mjs";
import { createYardSale, defaultYardSaleFile } from "./yard-sale.mjs";
import { createYardMail, defaultYardMailFile } from "./yard-mail.mjs";
import { createYardChannel, defaultYardChannelFile } from "./yard-channel.mjs";
import { createYardNight, defaultYardNightFile } from "./yard-night.mjs";
import { createYardRoster, defaultYardRosterFile } from "./yard-roster.mjs";
import { createYardLook, defaultYardLookFile } from "./yard-look.mjs";
import { createYardWall, defaultYardWallFile } from "./yard-wall.mjs";
import { createYardBoard, defaultYardBoardFile } from "./yard-board.mjs";
import { createYardSong, defaultYardSongFile } from "./yard-song.mjs";
import { createYardLinks, defaultYardLinksFile } from "./yard-links.mjs";
import { createYardFriends, defaultYardFriendsFile } from "./yard-friends.mjs";
import { createYardLesson, defaultYardLessonFile } from "./yard-lesson.mjs";
import { createYardPro, defaultYardProFile } from "./yard-pro.mjs";
import { createYardHub, defaultYardHubFile } from "./yard-hub.mjs";
import { createYardHeritage, defaultYardHeritageFile } from "./yard-heritage.mjs";
import { createYardCash, defaultYardCashFile } from "./yard-cash.mjs";
import { createRtmpIngest } from "./rtmp-ingest.mjs";
import { createConsoleLobby } from "./console-lobby.mjs";
import { createTravelReports } from "./travel-reports.mjs";
import { createMapPaths, readMapDir } from "./map-paths.mjs";
import { createHomeGroupStore } from "./homegroup.mjs";
import { handleYardDav } from "./yard-dav.mjs";
import { proxyOsrm, proxySearch } from "./maps-proxy.mjs";
import { createPortfolio } from "./portfolio.mjs";
import {
  SAMPLE_CONSOLE_POSTS,
  isSafeSharePath,
  lanHttpUrls,
  lanSmbUnc,
  musicSharePaths,
  postsFromRows,
  renderConsoleHtml,
  renderLanJson,
  renderLanTxt,
  renderShareIndex,
} from "../src/lib/console-yard.ts";
import { createHubs, termsDocument } from "./hubs.mjs";
import { readYardFile, readYardManifest } from "./yard-photos.mjs";
import {
  listOutboxFiles,
  receiveTicket,
  shareLessonCss,
  shareOutboxFile,
  weixnetStatus,
} from "./weixnet.mjs";
import { readSwordVerses } from "./logos-sword.mjs";
import { runHomeworkCell } from "./homework.mjs";
import {
  closeNvimSession,
  inputNvimSession,
  openNvimSession,
  readNvimSession,
  runNvimPython,
  showNvimBuffer,
} from "./nvim-embed.mjs";
import {
  openHostChannel,
  publishRace,
  publishRaceProgress,
  publishScroll,
} from "./host-channel.mjs";
import { sendRoomNote } from "./room-link.mjs";
import {
  browseNode,
  fetchNodeFile,
  nomadnetStatus,
  startNomadnetReceiver,
  stopNomadnetReceiver,
} from "./nomadnet.mjs";
import {
  linkStatus,
  startRnsNode,
  startSendmeWatch,
  stopRnsNode,
  stopSendmeWatch,
} from "./link-desk.mjs";
import {
  readLimited,
  saveYardAudio,
  serveYardAudio,
  YARD_AUDIO_MAX_BYTES,
} from "./yard-audio.mjs";
import {
  saveYardImage,
  serveYardImage,
  YARD_IMAGE_MAX_BYTES,
} from "./yard-image.mjs";
import { unlink } from "node:fs/promises";
import {
  ingestYardVideo,
  serveYardVideo,
  yardVideoDir,
} from "./yard-video.mjs";

const interactionRoutes = new Map([
  // Canonical interaction routes.
  ["/api/portfolio/interactions/like", "like"],
  ["/api/portfolio/interactions/like/set", "like"],
  ["/api/portfolio/interactions/repost", "repost"],
  ["/api/portfolio/interactions/repost/set", "repost"],
  ["/api/portfolio/interactions/reply", "reply"],
  ["/api/portfolio/interactions/follow", "follow"],
  ["/api/portfolio/interactions/follow/set", "follow"],
  // Singular/plural and legacy /api/portfolio aliases keep the contract easy
  // to adopt for clients that already group portfolio mutations together.
  ["/api/portfolio/interactions/likes", "like"],
  ["/api/portfolio/interactions/reposts", "repost"],
  ["/api/portfolio/interactions/replies", "reply"],
  ["/api/portfolio/interactions/follows", "follow"],
  ["/api/portfolio/like", "like"],
  ["/api/portfolio/likes", "like"],
  ["/api/portfolio/repost", "repost"],
  ["/api/portfolio/reposts", "repost"],
  ["/api/portfolio/reply", "reply"],
  ["/api/portfolio/replies", "reply"],
  ["/api/portfolio/follow", "follow"],
  ["/api/portfolio/follows", "follow"],
  ["/api/portfolio/interaction", "dispatch"],
  ["/api/portfolio/interactions", "dispatch"],
  ["/api/portfolio/interaction/like", "like"],
  ["/api/portfolio/interaction/repost", "repost"],
  ["/api/portfolio/interaction/reply", "reply"],
  ["/api/portfolio/interaction/follow", "follow"],
]);

const followingListRoutes = new Set([
  "/api/portfolio/following",
  "/api/portfolio/interactions/following",
]);

const identityRoutes = new Set([
  "/api/portfolio/identity",
  "/api/portfolio/identities",
]);

const replyListRoutes = new Set([
  "/api/portfolio/replies",
  "/api/portfolio/interactions/replies",
]);

const notificationListRoutes = new Set([
  "/api/portfolio/notifications",
  "/api/portfolio/interactions/notifications",
  "/api/portfolio/notification",
]);

const notificationReadRoutes = new Set([
  "/api/portfolio/notifications/read",
  "/api/portfolio/notifications/mark-read",
  "/api/portfolio/notifications/markRead",
  "/api/portfolio/interactions/notifications/read",
  "/api/portfolio/interactions/notifications/mark-read",
  "/api/portfolio/notification/read",
]);

function withoutTrailingSlash(path) {
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

function notificationItemRoute(path) {
  const match = path.match(
    /^\/api\/portfolio\/(?:interactions\/)?notifications\/([^/]+)\/read$/,
  );
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    throw new HttpError(400, "Invalid notification ID.");
  }
}

function dispatchInteraction(type, portfolio, body, pubkey) {
  switch (type) {
    case "like":
      return portfolio.setLike(body, pubkey);
    case "repost":
      return portfolio.setRepost(body, pubkey);
    case "reply":
      return portfolio.createReply(body, pubkey);
    case "follow":
      return portfolio.setFollow(body, pubkey);
    default:
      throw new HttpError(400, "Unknown portfolio interaction type.");
  }
}

function notificationOptions(url, body = {}) {
  const source = body || {};
  return {
    limit: url.searchParams.get("limit") ?? source.limit ?? undefined,
    cursor: url.searchParams.get("cursor") ?? source.cursor ?? "",
    unreadOnly:
      url.searchParams.get("unreadOnly") ??
      url.searchParams.get("unread") ??
      source.unreadOnly ??
      source.unread ??
      false,
  };
}

const SHARE_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
};

function shareRoot(env) {
  const raw =
    env.YARD_SHARE_DIR ||
    fileURLToPath(new URL("../yard-share/", import.meta.url));
  return nodePath.resolve(raw);
}

function listShareFiles(root) {
  const out = [];
  function walk(dir, prefix) {
    let names;
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      const rel = prefix ? `${prefix}/${name}` : name;
      if (!isSafeSharePath(rel) || out.length >= 200) continue;
      const full = nodePath.join(dir, name);
      let info;
      try {
        info = statSync(full);
      } catch {
        continue;
      }
      if (info.isDirectory()) walk(full, rel);
      else if (info.isFile()) out.push(rel);
    }
  }
  walk(root, "");
  return out;
}

export function createApiHandler(env, { origins, development = false } = {}) {
  const portfolio = createPortfolio(env);
  const hubs = createHubs(env);
  const connect = createConnect(env);
  const yards = createYards(env);
  const desk = createYardDesk(env);
  const live = createYardLive();
  const hotel = createYardHotel({
    file: env.YARD_HOTEL_FILE || defaultYardHotelFile(),
  });
  const linkSpace = createLinkSpace({
    file: env.LINK_SPACE_FILE || defaultLinkSpaceFile(),
  });
  const yardFeed = createYardFeed({
    file: env.YARD_FEED_FILE || defaultYardFeedFile(),
  });
  const yardConnect = createYardConnect({
    file: env.YARD_CONNECT_FILE || defaultYardConnectFile(),
  });
  const yardSale = createYardSale({
    file: env.YARD_SALE_FILE || defaultYardSaleFile(),
  });
  const yardMail = createYardMail({
    file: env.YARD_MAIL_FILE || defaultYardMailFile(),
  });
  const yardChannel = createYardChannel({
    file: env.YARD_CHANNEL_FILE || defaultYardChannelFile(),
  });
  const yardNight = createYardNight({
    file: env.YARD_NIGHT_FILE || defaultYardNightFile(),
  });
  const yardRoster = createYardRoster({
    file: env.YARD_ROSTER_FILE || defaultYardRosterFile(),
  });
  const yardLook = createYardLook({
    file: env.YARD_LOOK_FILE || defaultYardLookFile(),
  });
  const yardWall = createYardWall({
    file: env.YARD_WALL_FILE || defaultYardWallFile(),
  });
  const yardBoard = createYardBoard({
    file: env.YARD_BOARD_FILE || defaultYardBoardFile(),
  });
  const yardSong = createYardSong({
    file: env.YARD_SONG_FILE || defaultYardSongFile(),
  });
  const yardLinks = createYardLinks({
    file: env.YARD_LINKS_FILE || defaultYardLinksFile(),
  });
  const yardFriends = createYardFriends({
    file: env.YARD_FRIENDS_FILE || defaultYardFriendsFile(),
  });
  const yardLesson = createYardLesson({
    file: env.YARD_LESSON_FILE || defaultYardLessonFile(),
  });
  const yardPro = createYardPro({
    file: env.YARD_PRO_FILE || defaultYardProFile(),
  });
  const yardHub = createYardHub({
    file: env.YARD_HUB_FILE || defaultYardHubFile(),
  });
  const yardHeritage = createYardHeritage({
    file: env.YARD_HERITAGE_FILE || defaultYardHeritageFile(),
  });
  const yardCash = createYardCash({
    file: env.YARD_CASH_FILE || defaultYardCashFile(),
  });
  const remote = createYardRemote(env);
  const pageDoc = (kind, factory, fallback, run) =>
    withYardDoc(remote, kind, factory, fallback, run);
  async function connectOrYard(read, yard) {
    try {
      return await read();
    } catch (err) {
      if (err instanceof HttpError && err.status === 503) return yard();
      throw err;
    }
  }
  const rtmp = createRtmpIngest();
  const lobby = createConsoleLobby({
    file:
      env.CONSOLE_LOBBY_FILE ||
      nodePath.join(shareRoot(env), "lobby.json"),
  });
  const travel = createTravelReports({
    file:
      env.TRAVEL_REPORTS_FILE ||
      nodePath.join(shareRoot(env), "travel-reports.json"),
  });
  const mapPaths = createMapPaths({
    dir: env.YARD_MAP_DIR || nodePath.join(shareRoot(env), "yard-map"),
  });
  const mapLimit = createWriteLimiter(20);
  const homeGroup = createHomeGroupStore({
    file:
      env.HOMEGROUP_FILE ||
      nodePath.join(shareRoot(env), "homegroup.json"),
  });
  const configuredLimit = Number(env.WRITE_LIMIT);
  const limit = createWriteLimiter(
    Number.isInteger(configuredLimit) && configuredLimit > 0
      ? configuredLimit
      : 60,
  );
  const uploadLimit = createWriteLimiter(10);
  return async (req, res) => {
    try {
      const url = new URL(req.url, "http://internal");
      const path = withoutTrailingSlash(url.pathname);
      const allowed =
        origins || (development ? [`http://${req.headers.host}`] : []);
      const requestOrigin = req.headers.origin;
      if (requestOrigin && (development || allowed.includes(requestOrigin))) {
        res.setHeader("access-control-allow-origin", requestOrigin);
        res.setHeader("vary", "Origin");
      }
      res.setHeader(
        "access-control-allow-headers",
        "authorization, content-type",
      );
      res.setHeader(
        "access-control-allow-methods",
        "GET, POST, PUT, DELETE, OPTIONS, PROPFIND, MKCOL",
      );
      if (req.method === "OPTIONS" && !path.startsWith("/dav")) {
        res.writeHead(204);
        res.end();
        return;
      }

      if (
        req.method === "GET" &&
        (path === "/console.html" ||
          path === "/api/console" ||
          path === "/api/console.html")
      ) {
        let posts = SAMPLE_CONSOLE_POSTS;
        try {
          const listed = await portfolio.posts({ limit: 40 });
          const live = postsFromRows(listed.rows || []);
          if (live.length) posts = live;
        } catch {
          // Unconfigured Turso or SQL errors: keep the sample yard readable.
        }
        const port = Number(env.PORT) || 24442;
        const urls = lanHttpUrls(networkInterfaces(), port);
        if (url.searchParams.get("leave") === "1") {
          lobby.leave({
            who: url.searchParams.get("who"),
            box: url.searchParams.get("box"),
          });
        } else {
          lobby.checkIn({
            who: url.searchParams.get("who"),
            game: url.searchParams.get("game"),
            box: url.searchParams.get("box"),
            via: url.searchParams.get("via"),
          });
        }
        const html = renderConsoleHtml(
          posts,
          urls,
          musicSharePaths(listShareFiles(shareRoot(env))),
          lobby.list(),
          url.searchParams.get("plain") === "1",
        );
        res.writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
        });
        res.end(html);
        return;
      }

      if (path === "/dav" || path.startsWith("/dav/")) {
        await handleYardDav(req, res, { root: shareRoot(env), path });
        return;
      }

      if (req.method === "GET" && path === "/api/homegroup") {
        return json(res, 200, homeGroup.publicView());
      }
      if (req.method === "POST" && path === "/api/homegroup") {
        const port = Number(env.PORT) || 24442;
        const urls = lanHttpUrls(networkInterfaces(), port);
        mapLimit(`homegroup:${req.socket?.remoteAddress || "lan"}`);
        const created = homeGroup.create({
          owner: "yard",
          smb: lanSmbUnc(urls),
          share: "BlkSpace",
        });
        return json(res, 200, { ok: true, invite: created });
      }
      if (req.method === "POST" && path === "/api/homegroup/join") {
        const { body } = await readJson(req);
        const joined = homeGroup.join(body.pin);
        if (!joined.ok) throw new HttpError(403, joined.error);
        return json(res, 200, joined);
      }

      if (req.method === "GET" && path === "/api/maps/reports") {
        const incoming = await readMapDir(
          env.YARD_MAP_INBOX || mapPaths.dir,
        );
        if (incoming.length) travel.merge(incoming);
        return json(res, 200, { ok: true, reports: travel.list() });
      }
      if (req.method === "GET" && path === "/api/maps/paths") {
        return json(res, 200, mapPaths.status());
      }
      if (req.method === "POST" && path === "/api/maps/paths") {
        const { body } = await readJson(req);
        const ip = String(req.socket?.remoteAddress || "lan");
        mapLimit(`maps-path:${ip}`);
        const shared = await mapPaths.publish(travel.list(), body);
        return json(res, 200, shared);
      }
      if (req.method === "POST" && path === "/api/maps/reports") {
        const { body } = await readJson(req);
        const ip = String(req.socket?.remoteAddress || "lan");
        mapLimit(`maps:${ip}`);
        const row = travel.add(body);
        if (!row) throw new HttpError(400, "Mark a place with a type.");
        return json(res, 200, { ok: true, report: row, reports: travel.list() });
      }
      if (req.method === "GET" && path.startsWith("/api/maps/osrm")) {
        const got = await proxyOsrm(req.url, env);
        res.writeHead(got.status, {
          "content-type": "application/json",
          "cache-control": "no-store",
        });
        res.end(got.text);
        return;
      }
      if (req.method === "GET" && path === "/api/maps/search") {
        const lat = Number(url.searchParams.get("lat"));
        const lon = Number(url.searchParams.get("lon"));
        const near =
          Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
        const got = await proxySearch(url.searchParams.get("q"), near, env);
        res.writeHead(got.status, {
          "content-type": "application/json",
          "cache-control": "no-store",
        });
        res.end(got.text);
        return;
      }

      if (req.method === "GET" && path === "/lan.json") {
        const port = Number(env.PORT) || 24442;
        const body = renderLanJson(
          lanHttpUrls(networkInterfaces(), port),
          lobby.list(),
        );
        res.writeHead(200, {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
        });
        res.end(body);
        return;
      }

      if (req.method === "GET" && path === "/lan.txt") {
        const port = Number(env.PORT) || 24442;
        const body = renderLanTxt(
          lanHttpUrls(networkInterfaces(), port),
          lobby.list(),
        );
        res.writeHead(200, {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "no-store",
        });
        res.end(body);
        return;
      }

      if (
        (req.method === "GET" || req.method === "HEAD") &&
        (path === "/yard-share" || path.startsWith("/yard-share/"))
      ) {
        const root = shareRoot(env);
        const rel = path === "/yard-share" ? "" : path.slice("/yard-share/".length);
        if (!rel) {
          const html = renderShareIndex(listShareFiles(root));
          res.writeHead(200, {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-store",
          });
          if (req.method === "HEAD") return res.end();
          res.end(html);
          return;
        }
        if (!isSafeSharePath(rel)) throw new HttpError(404, "Not found.");
        const filename = nodePath.resolve(root, rel);
        let actualRoot;
        let actual;
        try {
          actualRoot = realpathSync(root);
          actual = realpathSync(filename);
        } catch {
          throw new HttpError(404, "Not found.");
        }
        if (!actual.startsWith(actualRoot + nodePath.sep))
          throw new HttpError(404, "Not found.");
        const info = statSync(actual);
        if (info.isDirectory()) {
          const names = readdirSync(actual).filter((n) => !n.startsWith(".")).sort();
          const entries = [];
          for (const name of names) {
            const childRel = rel ? `${rel}/${name}` : name;
            if (!isSafeSharePath(childRel)) continue;
            try {
              const child = statSync(nodePath.join(actual, name));
              entries.push(child.isDirectory() ? `${childRel}/` : childRel);
            } catch {
              // skip
            }
          }
          const html = renderShareIndex(entries);
          res.writeHead(200, {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-store",
          });
          if (req.method === "HEAD") return res.end();
          res.end(html);
          return;
        }
        if (!info.isFile()) throw new HttpError(404, "Not found.");
        res.writeHead(200, {
          "content-type":
            SHARE_TYPES[nodePath.extname(actual).toLowerCase()] ||
            "application/octet-stream",
          "content-length": info.size,
          "cache-control": "no-store",
        });
        if (req.method === "HEAD") return res.end();
        const stream = createReadStream(actual);
        stream.on("error", () => res.destroy());
        res.on("close", () => stream.destroy());
        stream.pipe(res);
        return;
      }

      if (req.method === "GET" && path === "/api/health") {
        return json(res, 200, {
          ok: true,
          service: "blkspace",
          version: env.BLKSPACE_REVISION || "development",
          storage: "cloud",
        });
      }

      // Local digiKam publishes. Files stay on this machine until the pic post
      // path stores them in the browser blob store or hosted media.
      if (req.method === "GET" && path === "/api/yard-photos/manifest") {
        return json(res, 200, readYardManifest());
      }
      if (req.method === "GET" && path === "/api/yard-photos/file") {
        const file = readYardFile(url.searchParams.get("name"));
        if (!file) return json(res, 404, { ok: false, error: "Not found" });
        res.writeHead(200, {
          "content-type": file.mime,
          "content-length": file.size,
          "cache-control": "no-store",
        });
        res.end(file.body);
        return;
      }

      if (req.method === "GET" && path === "/api/portfolio/posts") {
        // Reads stay public. If a caller supplies a proof, validate it and
        // include viewer-specific like/repost state without changing the
        // legacy unauthenticated response.
        let viewerPubkey = "";
        if (req.headers.authorization) {
          viewerPubkey = authenticate(req, "", allowed);
        }
        try {
          return json(
            res,
            200,
            await portfolio.posts({
              town: url.searchParams.get("town") || "",
              channel: url.searchParams.get("channel") || "",
              limit: url.searchParams.get("limit") || undefined,
              cursor: url.searchParams.get("cursor") || "",
              viewerPubkey,
            }),
          );
        } catch (err) {
          if (err instanceof HttpError && err.status === 503) {
            return json(
              res,
              200,
              yardFeed.list({
                town: url.searchParams.get("town") || "",
                limit: url.searchParams.get("limit") || 50,
                viewerPubkey,
              }),
            );
          }
          throw err;
        }
      }
      if (req.method === "GET" && followingListRoutes.has(path)) {
        const pubkey = authenticate(req, "", allowed);
        try {
          return json(res, 200, await portfolio.following(pubkey));
        } catch (err) {
          if (err instanceof HttpError && err.status === 503) {
            return json(res, 200, yardFeed.following(pubkey));
          }
          throw err;
        }
      }
      if (
        req.method === "GET" &&
        path.startsWith("/api/yards/rtmp/media/")
      ) {
        const match = path.match(
          /^\/api\/yards\/rtmp\/media\/(rtmp_[0-9a-f]{16})\/([^/]+)$/,
        );
        if (!match) throw new HttpError(404, "Not found.");
        const file = rtmp.media(match[1], match[2]);
        res.writeHead(200, {
          "content-type": file.mime,
          "content-length": file.body.length,
          "cache-control": "no-store",
        });
        res.end(file.body);
        return;
      }
      if (req.method === "GET" && path === "/api/yards/rtmp") {
        const id = url.searchParams.get("id") || "";
        if (id) return json(res, 200, { ok: true, session: rtmp.read(id) });
        return json(res, 200, {
          ok: true,
          sessions: rtmp.list(url.searchParams.get("yard") || ""),
        });
      }
      if (req.method === "GET" && path === "/api/yards/live") {
        const id = url.searchParams.get("id") || "";
        if (id) {
          return json(res, 200, { ok: true, session: live.read(id) });
        }
        return json(res, 200, {
          ok: true,
          sessions: live.list(url.searchParams.get("yard") || ""),
        });
      }
      if (req.method === "GET" && path === "/api/yards/hotel") {
        return json(
          res,
          200,
          await pageDoc("hotel", createYardHotel, hotel, (store) =>
            store.snapshot(url.searchParams.get("yard") || "tsu"),
          ),
        );
      }
      if (req.method === "POST" && path === "/api/yards/hotel") {
        const parsed = await readJson(req, 8 * 1024);
        return json(
          res,
          200,
          await pageDoc("hotel", createYardHotel, hotel, (store) =>
            store.step(parsed.body),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/rooms") {
        return json(
          res,
          200,
          await desk.rooms(url.searchParams.get("yard") || ""),
        );
      }
      if (req.method === "GET" && path === "/api/yards/rooms/watch") {
        const pubkey = authenticate(req, "", allowed);
        return json(
          res,
          200,
          await desk.readWatch(pubkey, url.searchParams.get("room") || ""),
        );
      }
      if (req.method === "GET" && path === "/api/yards/messages/key") {
        const pubkey = authenticate(req, "", allowed);
        return json(
          res,
          200,
          await connectOrYard(
            () =>
              desk.dmKey(
                pubkey,
                url.searchParams.get("yard") || "",
                url.searchParams.get("handle") || "",
              ),
            () =>
              yardMail.key(
                pubkey,
                url.searchParams.get("yard") || "",
                url.searchParams.get("handle") || "",
              ),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/boards") {
        return json(
          res,
          200,
          await connectOrYard(
            () => desk.boards(url.searchParams.get("yard") || ""),
            () => yardBoard.boards(url.searchParams.get("yard") || ""),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/pins") {
        return json(
          res,
          200,
          await connectOrYard(
            () => desk.pins(url.searchParams.get("yard") || ""),
            () => yardBoard.pins(url.searchParams.get("yard") || ""),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/mixtapes") {
        return json(
          res,
          200,
          await desk.mixtapes(url.searchParams.get("yard") || ""),
        );
      }
      if (req.method === "GET" && path === "/api/yards/battles") {
        return json(
          res,
          200,
          await desk.battles(url.searchParams.get("yard") || ""),
        );
      }
      if (req.method === "POST" && path === "/api/nvim/session") {
        const { raw, body } = await readJson(req);
        const pubkey = authenticate(req, raw, allowed);
        limit(`nvim:${pubkey}`);
        return json(res, 200, await openNvimSession(body));
      }
      if (req.method === "GET" && path === "/api/nvim/session") {
        const pubkey = authenticate(req, "", allowed);
        limit(`nvim:${pubkey}`);
        return json(res, 200, await readNvimSession());
      }
      if (req.method === "POST" && path === "/api/nvim/input") {
        const { raw, body } = await readJson(req);
        const pubkey = authenticate(req, raw, allowed);
        limit(`nvim:${pubkey}`);
        return json(res, 200, await inputNvimSession(body));
      }
      if (req.method === "POST" && path === "/api/nvim/close") {
        const { raw } = await readJson(req);
        const pubkey = authenticate(req, raw, allowed);
        limit(`nvim:${pubkey}`);
        return json(res, 200, await closeNvimSession());
      }
      if (req.method === "POST" && path === "/api/nvim/buffer") {
        const { raw, body } = await readJson(req);
        const pubkey = authenticate(req, raw, allowed);
        limit(`nvim:${pubkey}`);
        return json(res, 200, await showNvimBuffer(body));
      }
      if (req.method === "POST" && path === "/api/nvim/run") {
        const { raw, body } = await readJson(req);
        const pubkey = authenticate(req, raw, allowed);
        limit(`nvim:${pubkey}`);
        return json(res, 200, await runNvimPython(body));
      }
      if (req.method === "POST" && path === "/api/homework/run") {
        if (env.BLKSPACE_HOMEWORK !== "1") {
          throw new HttpError(
            403,
            "Homework run is off. Set BLKSPACE_HOMEWORK=1 on this machine.",
          );
        }
        const { raw, body } = await readJson(req);
        const pubkey = authenticate(req, raw, allowed);
        limit(`homework:${pubkey}`);
        const result = await runHomeworkCell(body.lang, body.source);
        return json(res, 200, { output: result });
      }
      if (req.method === "GET" && path === "/api/logos/sword") {
        const row = await readSwordVerses(
          url.searchParams.get("module") || "KJV",
          url.searchParams.getAll("ref"),
        );
        return json(res, 200, row);
      }
      if (req.method === "GET" && path === "/api/yards/mod") {
        let pubkey = "";
        if (req.headers.authorization) pubkey = authenticate(req, "", allowed);
        return json(
          res,
          200,
          await desk.modDesk(pubkey, url.searchParams.get("yard") || ""),
        );
      }
      if (req.method === "GET" && path === "/api/host/channel") {
        const pubkey = authenticate(req, "", allowed);
        limit(`host:${pubkey}`);
        return openHostChannel(res, url.searchParams.get("yard") || "");
      }
      if (req.method === "GET" && path === "/api/yards/typeverse/races") {
        return json(
          res,
          200,
          await desk.typeverseRaces(
            url.searchParams.get("yard") || "",
            url.searchParams.get("id") || "",
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/messages") {
        const pubkey = authenticate(req, "", allowed);
        return json(
          res,
          200,
          await connectOrYard(
            () =>
              desk.messages(
                pubkey,
                url.searchParams.get("yard") || "",
                url.searchParams.get("peer") || "",
              ),
            () =>
              yardMail.messages(
                pubkey,
                url.searchParams.get("yard") || "",
                url.searchParams.get("peer") || "",
              ),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/wb") {
        const pubkey = authenticate(req, "", allowed);
        return json(
          res,
          200,
          await connectOrYard(
            () => desk.wb(pubkey, url.searchParams.get("yard") || ""),
            () =>
              yardSale.wb(
                pubkey,
                url.searchParams.get("yard") || "",
                url.searchParams.get("handle") || "",
              ),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/sale") {
        return json(
          res,
          200,
          await connectOrYard(
            () => desk.listings(url.searchParams.get("yard") || ""),
            () => yardSale.listings(url.searchParams.get("yard") || ""),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/sale/escrows") {
        const pubkey = authenticate(req, "", allowed);
        return json(
          res,
          200,
          await connectOrYard(
            () => desk.myEscrows(pubkey),
            () => yardSale.escrows(pubkey),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/sale/copies") {
        const pubkey = authenticate(req, "", allowed);
        return json(
          res,
          200,
          await connectOrYard(
            () => desk.myCopies(pubkey),
            () => yardSale.copies(pubkey),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/channels") {
        return json(
          res,
          200,
          await connectOrYard(
            () => yards.channels(url.searchParams.get("yard") || ""),
            () => yardChannel.channels(url.searchParams.get("yard") || ""),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/channels/lines") {
        return json(
          res,
          200,
          yardChannel.lines(
            url.searchParams.get("yard") || "",
            url.searchParams.get("channel") || "",
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/counts") {
        return json(
          res,
          200,
          await connectOrYard(
            () => yards.counts(),
            () => yardRoster.counts(),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/members") {
        return json(
          res,
          200,
          await connectOrYard(
            () => yards.members(url.searchParams.get("yard") || ""),
            () => yardRoster.members(url.searchParams.get("yard") || ""),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/mine") {
        const pubkey = authenticate(req, "", allowed);
        return json(
          res,
          200,
          await connectOrYard(
            () => yards.mine(pubkey),
            () => yardRoster.mine(pubkey),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/look") {
        return json(
          res,
          200,
          await pageDoc("look", createYardLook, yardLook, (store) =>
            store.get(url.searchParams.get("handle") || ""),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/wall") {
        return json(
          res,
          200,
          await pageDoc("wall", createYardWall, yardWall, (store) =>
            store.list(url.searchParams.get("handle") || ""),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/song") {
        return json(
          res,
          200,
          await pageDoc("song", createYardSong, yardSong, (store) =>
            store.get(url.searchParams.get("handle") || ""),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/links") {
        return json(
          res,
          200,
          await pageDoc("links", createYardLinks, yardLinks, (store) =>
            store.get(url.searchParams.get("handle") || ""),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/friends") {
        return json(
          res,
          200,
          await pageDoc("friends", createYardFriends, yardFriends, (store) =>
            store.get(url.searchParams.get("handle") || ""),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/lesson") {
        return json(res, 200, yardLesson.list());
      }
      if (req.method === "GET" && path === "/api/yards/pro") {
        return json(
          res,
          200,
          await pageDoc("pro", createYardPro, yardPro, (store) =>
            store.get(url.searchParams.get("handle") || ""),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/hub") {
        return json(res, 200, yardHub.items(url.searchParams.get("topic") || ""));
      }
      if (req.method === "GET" && path === "/api/yards/heritage") {
        return json(res, 200, yardHeritage.list());
      }
      if (req.method === "GET" && path === "/api/yards/cash") {
        return json(res, 200, yardCash.list());
      }
      if (req.method === "GET" && path === "/api/yards/events") {
        let viewer = "";
        if (req.headers.authorization) viewer = authenticate(req, "", allowed);
        return json(
          res,
          200,
          await connectOrYard(
            () => yards.events(url.searchParams.get("yard") || "", viewer),
            () => yardNight.events(url.searchParams.get("yard") || "", viewer),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/yards/guests") {
        return json(
          res,
          200,
          await connectOrYard(
            () => yards.guests(url.searchParams.get("eventId") || ""),
            () => yardNight.guests(url.searchParams.get("eventId") || ""),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/connect/orgs") {
        return json(
          res,
          200,
          await connect.orgs(url.searchParams.get("type") || ""),
        );
      }
      if (req.method === "GET" && path === "/api/connect/org") {
        return json(
          res,
          200,
          await connect.org(url.searchParams.get("id") || ""),
        );
      }
      if (req.method === "GET" && path === "/api/connect/opportunities") {
        return json(
          res,
          200,
          await connectOrYard(
            () =>
              connect.opportunities({
                orgId: url.searchParams.get("orgId") || "",
                orgType: url.searchParams.get("type") || "",
              }),
            () =>
              yardConnect.opportunities({
                orgId: url.searchParams.get("orgId") || "",
                orgType: url.searchParams.get("type") || "",
              }),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/connect/opportunity") {
        return json(
          res,
          200,
          await connectOrYard(
            () => connect.opportunity(url.searchParams.get("id") || ""),
            () => yardConnect.opportunity(url.searchParams.get("id") || ""),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/terms") {
        return json(res, 200, termsDocument());
      }
      if (req.method === "GET" && path === "/api/weixnet/status") {
        return json(res, 200, await weixnetStatus());
      }
      if (req.method === "GET" && path === "/api/weixnet/outbox") {
        const pubkey = authenticate(req, "", allowed);
        limit(`weixnet:${pubkey}`);
        return json(res, 200, await listOutboxFiles());
      }
      if (req.method === "POST" && path === "/api/weixnet/room") {
        const { raw, body } = await readJson(req);
        const pubkey = authenticate(req, raw, allowed);
        limit(`weixnet:${pubkey}`);
        return json(res, 200, await sendRoomNote(body));
      }
      if (req.method === "POST" && path === "/api/weixnet/sendme") {
        const { raw, body } = await readJson(req);
        const pubkey = authenticate(req, raw, allowed);
        limit(`weixnet:${pubkey}`);
        return json(res, 200, await shareOutboxFile(body));
      }
      if (req.method === "POST" && path === "/api/weixnet/lesson") {
        const { raw, body } = await readJson(req);
        const pubkey = authenticate(req, raw, allowed);
        limit(`weixnet:${pubkey}`);
        return json(res, 200, await shareLessonCss(body));
      }
      if (req.method === "POST" && path === "/api/weixnet/receive") {
        const { raw, body } = await readJson(req);
        const pubkey = authenticate(req, raw, allowed);
        limit(`weixnet:${pubkey}`);
        return json(res, 200, await receiveTicket(body));
      }
      if (req.method === "GET" && path === "/api/weixnet/nomadnet") {
        const pubkey = authenticate(req, "", allowed);
        limit(`weixnet:${pubkey}`);
        return json(res, 200, await nomadnetStatus());
      }
      if (req.method === "POST" && path === "/api/weixnet/nomadnet/serve") {
        const { raw } = await readJson(req);
        const pubkey = authenticate(req, raw, allowed);
        limit(`weixnet:${pubkey}`);
        return json(res, 200, await startNomadnetReceiver());
      }
      if (req.method === "POST" && path === "/api/weixnet/nomadnet/stop") {
        const { raw } = await readJson(req);
        authenticate(req, raw, allowed);
        return json(res, 200, stopNomadnetReceiver());
      }
      if (req.method === "POST" && path === "/api/weixnet/nomadnet/browse") {
        const { raw, body } = await readJson(req);
        const pubkey = authenticate(req, raw, allowed);
        limit(`weixnet:${pubkey}`);
        return json(res, 200, await browseNode(body));
      }
      if (req.method === "POST" && path === "/api/weixnet/nomadnet/fetch") {
        const { raw, body } = await readJson(req);
        const pubkey = authenticate(req, raw, allowed);
        limit(`weixnet:${pubkey}`);
        return json(res, 200, await fetchNodeFile(body));
      }
      if (req.method === "GET" && path === "/api/weixnet/space") {
        const owner = url.searchParams.get("owner") || "";
        return json(
          res,
          200,
          await pageDoc("link-space", createLinkSpace, linkSpace, (store) =>
            owner ? store.snapshot(owner) : store.list(),
          ),
        );
      }
      if (req.method === "POST" && path === "/api/weixnet/space") {
        const parsed = await readJson(req, 8 * 1024);
        return json(
          res,
          200,
          await pageDoc("link-space", createLinkSpace, linkSpace, (store) =>
            store.step(parsed.body),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/weixnet/link") {
        const pubkey = authenticate(req, "", allowed);
        limit(`weixnet:${pubkey}`);
        return json(res, 200, await linkStatus());
      }
      if (req.method === "POST" && path === "/api/weixnet/link/rns") {
        const { raw } = await readJson(req);
        const pubkey = authenticate(req, raw, allowed);
        limit(`weixnet:${pubkey}`);
        return json(res, 200, await startRnsNode());
      }
      if (req.method === "POST" && path === "/api/weixnet/link/rns/stop") {
        const { raw } = await readJson(req);
        authenticate(req, raw, allowed);
        return json(res, 200, stopRnsNode());
      }
      if (req.method === "POST" && path === "/api/weixnet/link/sendme") {
        const { raw } = await readJson(req);
        const pubkey = authenticate(req, raw, allowed);
        limit(`weixnet:${pubkey}`);
        return json(res, 200, await startSendmeWatch());
      }
      if (req.method === "POST" && path === "/api/weixnet/link/sendme/stop") {
        const { raw } = await readJson(req);
        authenticate(req, raw, allowed);
        return json(res, 200, stopSendmeWatch());
      }
      if (req.method === "GET" && path === "/api/portfolio/hubs") {
        return json(
          res,
          200,
          await connectOrYard(
            () => hubs.list(),
            () => yardHub.listDoors(),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/portfolio/gate") {
        return json(
          res,
          200,
          await hubs.gate(url.searchParams.get("handle") || ""),
        );
      }
      const hubRead = path.match(
        /^\/api\/portfolio\/hub\/([^/]+)(?:\/([^/]+))?$/,
      );
      if (req.method === "GET" && hubRead) {
        const handle = decodeURIComponent(hubRead[1]);
        const slug = hubRead[2] ? decodeURIComponent(hubRead[2]) : "";
        return json(
          res,
          200,
          await connectOrYard(
            () => (slug ? hubs.page(handle, slug) : hubs.door(handle)),
            () => (slug ? yardHub.page(handle, slug) : yardHub.door(handle)),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/connect/cred") {
        return json(
          res,
          200,
          await connect.cred(url.searchParams.get("handle") || ""),
        );
      }
      if (req.method === "GET" && path === "/api/connect/interests") {
        return json(
          res,
          200,
          await connectOrYard(
            () => connect.interests(url.searchParams.get("opportunityId") || ""),
            () => yardConnect.interests(url.searchParams.get("opportunityId") || ""),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/connect/inbox") {
        const pubkey = authenticate(req, "", allowed);
        return json(
          res,
          200,
          await connectOrYard(
            () => connect.inbox(pubkey),
            () => yardConnect.inbox(pubkey),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/connect/my-interests") {
        const pubkey = authenticate(req, "", allowed);
        return json(
          res,
          200,
          await connectOrYard(
            () => connect.mine(pubkey),
            () => yardConnect.mine(pubkey),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/portfolio/follows") {
        try {
          return json(
            res,
            200,
            await portfolio.followSummary(url.searchParams.get("handle") || ""),
          );
        } catch (err) {
          if (err instanceof HttpError && err.status === 503) {
            return json(
              res,
              200,
              yardFeed.followSummary(url.searchParams.get("handle") || ""),
            );
          }
          throw err;
        }
      }
      if (req.method === "GET" && replyListRoutes.has(path)) {
        const postUid = url.searchParams.get("postUid") || "";
        const postId = url.searchParams.get("postId") || "";
        try {
          if (!postUid) {
            throw new HttpError(503, "Shared post storage is not configured.");
          }
          return json(
            res,
            200,
            await portfolio.replies(postUid, {
              limit: url.searchParams.get("limit") || undefined,
              cursor: url.searchParams.get("cursor") || "",
            }),
          );
        } catch (err) {
          if (err instanceof HttpError && err.status === 503) {
            return json(res, 200, yardFeed.replies({ postId, postUid }));
          }
          throw err;
        }
      }
      if (req.method === "GET" && path === "/api/portfolio/blob")
        return json(res, 200, await portfolio.blob(url.searchParams.get("id")));
      if (req.method === "POST" && path === "/api/portfolio/blob") {
        const { raw, body } = await readJson(req);
        const pubkey = authenticate(req, raw, allowed);
        limit(`blob:${pubkey}`);
        return json(res, 200, await portfolio.saveBlob(body));
      }
      const yardAudio = path.match(
        /^\/api\/yards\/audio\/(aud_[a-f0-9]{16}\.(?:mp3|m4a|aac|ogg|oga|opus|wav|flac|webm))$/,
      );
      if (
        yardAudio &&
        (req.method === "GET" || req.method === "HEAD")
      ) {
        await serveYardAudio(req, res, env, yardAudio[1]);
        return;
      }
      if (req.method === "POST" && path === "/api/yards/audio") {
        const bytes = await readLimited(req, YARD_AUDIO_MAX_BYTES);
        const pubkey = authenticate(req, bytes, allowed);
        limit(`audio:${pubkey}`);
        return json(
          res,
          200,
          await saveYardAudio(env, {
            name: url.searchParams.get("name") || "",
            mime: req.headers["content-type"] || "",
            bytes,
          }),
        );
      }
      const yardImage = path.match(
        /^\/api\/yards\/image\/(img_[a-f0-9]{16}\.(?:jpe?g|png|gif|webp))$/,
      );
      if (yardImage && (req.method === "GET" || req.method === "HEAD")) {
        await serveYardImage(req, res, env, yardImage[1]);
        return;
      }
      if (req.method === "POST" && path === "/api/yards/image") {
        const bytes = await readLimited(req, YARD_IMAGE_MAX_BYTES);
        const pubkey = authenticate(req, bytes, allowed);
        limit(`image:${pubkey}`);
        return json(
          res,
          200,
          await saveYardImage(env, {
            name: url.searchParams.get("name") || "",
            mime: req.headers["content-type"] || "",
            bytes,
          }),
        );
      }
      const yardVideo = path.match(
        /^\/api\/yards\/video\/(vid_[a-f0-9]{16}\.(?:mp4|m4v|webm|mov|avi|mkv|3gp|3gpp|3g2))$/,
      );
      if (yardVideo && (req.method === "GET" || req.method === "HEAD")) {
        await serveYardVideo(req, res, env, yardVideo[1]);
        return;
      }
      if (req.method === "POST" && path === "/api/yards/video") {
        const ingested = await ingestYardVideo(req, env, {
          name: url.searchParams.get("name") || "",
          mime: req.headers["content-type"] || "",
        });
        try {
          const pubkey = authenticate(req, { sha256: ingested.sha256 }, allowed);
          limit(`video:${pubkey}`);
        } catch (err) {
          const stored = String(ingested.saved?.url || "").split("/").pop();
          if (stored) {
            await unlink(nodePath.join(yardVideoDir(env), stored)).catch(
              () => {},
            );
          }
          throw err;
        }
        return json(res, 200, ingested.saved);
      }

      // Notification listing is intentionally authenticated even though the
      // older post/blob reads are public. NIP-98 binds a GET proof to the
      // empty body and the exact path (including its query string).
      if (req.method === "GET" && notificationListRoutes.has(path)) {
        const pubkey = authenticate(req, "", allowed);
        return json(
          res,
          200,
          await portfolio.notifications(pubkey, notificationOptions(url)),
        );
      }

      const routeKind = interactionRoutes.get(path);
      const isNotificationRead = notificationReadRoutes.has(path);
      const notificationId = notificationItemRoute(path);
      const isSocialMutation =
        routeKind ||
        notificationListRoutes.has(path) ||
        identityRoutes.has(path) ||
        isNotificationRead ||
        notificationId !== null;
      const isWriteMethod = ["POST", "PUT", "PATCH", "DELETE"].includes(
        req.method,
      );

      if (!isWriteMethod || !isSocialMutation) {
        if (
          req.method !== "POST" ||
          ![
            "/api/portfolio/post",
            "/api/media/upload-target",
            "/api/connect/org",
            "/api/connect/opportunity",
            "/api/connect/interest",
            "/api/connect/interest/status",
            "/api/yards/join",
            "/api/yards/channels",
            "/api/yards/channels/lines",
            "/api/yards/rooms",
            "/api/yards/live",
            "/api/yards/rtmp",
            "/api/yards/rooms/close",
            "/api/yards/rooms/watch",
            "/api/yards/messages/key",
            "/api/yards/boards",
            "/api/yards/pins",
            "/api/yards/mixtapes",
            "/api/yards/battles",
            "/api/yards/typeverse/races",
            "/api/yards/typeverse/races/join",
            "/api/yards/typeverse/races/progress",
            "/api/yards/typeverse/races/finish",
            "/api/yards/mod/report",
            "/api/yards/mod/hide",
            "/api/yards/mod/ban",
            "/api/yards/mod/dismiss",
            "/api/yards/mod/cap",
            "/api/yards/mod/appeal",
            "/api/yards/messages",
            "/api/yards/sale",
            "/api/yards/sale/buy",
            "/api/yards/sale/pass",
            "/api/yards/sale/pass/buy",
            "/api/yards/sale/deliver",
            "/api/yards/sale/release",
            "/api/yards/events",
            "/api/yards/rsvp",
            "/api/yards/rsvp/cancel",
            "/api/yards/look",
            "/api/yards/wall",
            "/api/yards/song",
            "/api/yards/links",
            "/api/yards/friends",
            "/api/yards/lesson",
            "/api/yards/pro",
            "/api/yards/hub",
            "/api/yards/heritage",
            "/api/yards/cash",
            "/api/portfolio/hub",
            "/api/portfolio/hub/page",
            "/api/portfolio/hub/page/delete",
            "/api/portfolio/terms",
            "/api/ledger/tip",
            "/api/ledger/earn",
            "/api/ledger/payout",
          ].includes(path)
        ) {
          throw new HttpError(404, "API route not found.");
        }
      }

      // A POST notification-list alias is useful for clients that can only
      // sign request bodies, while the canonical contract remains GET.
      if (isWriteMethod && notificationListRoutes.has(path)) {
        const { raw, body } = await readJson(req);
        const pubkey = authenticate(req, raw, allowed);
        return json(
          res,
          200,
          await portfolio.notifications(pubkey, notificationOptions(url, body)),
        );
      }

      const { raw, body } = await readJson(req);
      const pubkey = authenticate(req, raw, allowed);
      limit(`pub:${pubkey}`);

      if (isNotificationRead || notificationId !== null) {
        const readBody = notificationId ? { ...body, notificationId } : body;
        return json(
          res,
          200,
          await portfolio.markNotificationsRead(readBody, pubkey),
        );
      }

      if (identityRoutes.has(path)) {
        return json(res, 200, await portfolio.registerIdentity(body, pubkey));
      }

      if (routeKind) {
        const interactionType =
          routeKind === "dispatch"
            ? body.type || body.action || body.kind
            : routeKind;
        if (routeKind === "dispatch" && typeof interactionType !== "string") {
          throw new HttpError(400, "Interaction type is required.");
        }
        try {
          return json(
            res,
            200,
            await dispatchInteraction(interactionType, portfolio, body, pubkey),
          );
        } catch (err) {
          if (err instanceof HttpError && err.status === 503) {
            if (interactionType === "reply") {
              return json(res, 200, yardFeed.reply(body, pubkey));
            }
            if (interactionType === "like") {
              return json(res, 200, yardFeed.like(body, pubkey));
            }
            if (interactionType === "follow") {
              return json(res, 200, yardFeed.follow(body, pubkey));
            }
          }
          throw err;
        }
      }

      if (path === "/api/yards/channels") {
        return json(
          res,
          200,
          await connectOrYard(
            () => yards.createChannels(body, pubkey),
            () => yardChannel.create(body, pubkey),
          ),
        );
      }
      if (path === "/api/yards/channels/lines") {
        const posted = yardChannel.post(body, pubkey);
        publishScroll(posted.line);
        return json(res, 200, posted);
      }
      if (path === "/api/yards/look") {
        return json(
          res,
          200,
          await pageDoc("look", createYardLook, yardLook, (store) =>
            store.save(body, pubkey),
          ),
        );
      }
      if (path === "/api/yards/wall") {
        return json(
          res,
          200,
          await pageDoc("wall", createYardWall, yardWall, (store) =>
            store.write(body, pubkey),
          ),
        );
      }
      if (path === "/api/yards/song") {
        return json(
          res,
          200,
          await pageDoc("song", createYardSong, yardSong, (store) =>
            store.save(body, pubkey),
          ),
        );
      }
      if (path === "/api/yards/links") {
        return json(
          res,
          200,
          await pageDoc("links", createYardLinks, yardLinks, (store) =>
            store.save(body, pubkey),
          ),
        );
      }
      if (path === "/api/yards/friends") {
        return json(
          res,
          200,
          await pageDoc("friends", createYardFriends, yardFriends, (store) =>
            store.save(body, pubkey),
          ),
        );
      }
      if (path === "/api/yards/lesson") {
        return json(res, 200, yardLesson.save(body, pubkey));
      }
      if (path === "/api/yards/pro") {
        return json(
          res,
          200,
          await pageDoc("pro", createYardPro, yardPro, (store) =>
            store.save(body, pubkey),
          ),
        );
      }
      if (path === "/api/yards/hub") {
        return json(res, 200, yardHub.saveItem(body, pubkey));
      }
      if (path === "/api/yards/heritage") {
        return json(res, 200, yardHeritage.save(body, pubkey));
      }
      if (path === "/api/yards/cash") {
        return json(res, 200, yardCash.save(body, pubkey));
      }
      if (path === "/api/yards/join") {
        return json(
          res,
          200,
          await connectOrYard(
            async () => {
              const joined = await yards.join(body, pubkey);
              const wallet = await desk.grantJoin(joined.yardId, joined.handle);
              return { ...joined, balance: wallet.balance };
            },
            () => yardRoster.join(body, pubkey),
          ),
        );
      }
      if (path === "/api/yards/rooms") {
        return json(res, 200, await desk.createRoom(body, pubkey));
      }
      if (path === "/api/yards/live") {
        const action = String(body.action || "");
        if (action === "start") {
          return json(res, 200, { ok: true, session: live.start(body, pubkey) });
        }
        if (action === "join") {
          return json(res, 200, { ok: true, viewer: live.join(body, pubkey) });
        }
        if (action === "offer") {
          return json(res, 200, { ok: true, viewer: live.offer(body, pubkey) });
        }
        if (action === "answer") {
          return json(res, 200, { ok: true, viewer: live.answer(body, pubkey) });
        }
        if (action === "candidate") {
          return json(res, 200, {
            ok: true,
            viewer: live.candidate(body, pubkey),
          });
        }
        if (action === "end") {
          return json(res, 200, { ok: true, ...live.end(body, pubkey) });
        }
        throw new HttpError(400, "Unknown live action.");
      }
      if (path === "/api/yards/rtmp") {
        const action = String(body.action || "");
        if (action === "start") {
          return json(res, 200, {
            ok: true,
            session: await rtmp.start(body, pubkey),
          });
        }
        if (action === "end") {
          return json(res, 200, { ok: true, ...rtmp.end(body, pubkey) });
        }
        throw new HttpError(400, "Unknown ingest action.");
      }
      if (path === "/api/yards/boards") {
        return json(
          res,
          200,
          await connectOrYard(
            () => desk.saveBoard(body, pubkey),
            () => yardBoard.saveBoard(body, pubkey),
          ),
        );
      }
      if (path === "/api/yards/pins") {
        return json(
          res,
          200,
          await connectOrYard(
            () => desk.savePin(body, pubkey),
            () => yardBoard.savePin(body, pubkey),
          ),
        );
      }
      if (path === "/api/yards/mixtapes") {
        return json(res, 200, await desk.saveMixtape(body, pubkey));
      }
      if (path === "/api/yards/battles") {
        return json(res, 200, await desk.saveBattle(body, pubkey));
      }
      if (path === "/api/yards/typeverse/races") {
        const created = await desk.createTypeverseRace(body, pubkey);
        publishRace(created.race);
        return json(res, 200, created);
      }
      if (path === "/api/yards/typeverse/races/join") {
        const joined = await desk.joinTypeverseRace(body, pubkey);
        publishRace(joined.race);
        return json(res, 200, joined);
      }
      if (path === "/api/yards/typeverse/races/progress") {
        const saved = await desk.typeverseProgress(body, pubkey);
        publishRaceProgress(saved);
        return json(res, 200, { ok: true });
      }
      if (path === "/api/yards/typeverse/races/finish") {
        const finished = await desk.finishTypeverseRace(body, pubkey);
        publishRace(finished.race);
        return json(res, 200, finished);
      }
      if (path === "/api/yards/mod/report") {
        return json(res, 200, await desk.fileReport(body, pubkey));
      }
      if (path === "/api/yards/mod/hide") {
        return json(res, 200, await desk.hideReported(body, pubkey));
      }
      if (path === "/api/yards/mod/ban") {
        return json(res, 200, await desk.banReported(body, pubkey));
      }
      if (path === "/api/yards/mod/dismiss") {
        return json(res, 200, await desk.dismissReported(body, pubkey));
      }
      if (path === "/api/yards/mod/cap") {
        return json(res, 200, await desk.setEarnCap(body, pubkey));
      }
      if (path === "/api/yards/mod/appeal") {
        return json(res, 200, await desk.fileAppeal(body, pubkey));
      }
      if (path === "/api/yards/rooms/close") {
        return json(res, 200, await desk.closeRoom(body, pubkey));
      }
      if (path === "/api/yards/rooms/watch") {
        return json(res, 200, await desk.pushWatch(body, pubkey));
      }
      if (path === "/api/yards/messages/key") {
        return json(
          res,
          200,
          await connectOrYard(
            () => desk.saveDmKey(body, pubkey),
            () => yardMail.saveKey(body, pubkey),
          ),
        );
      }
      if (path === "/api/yards/messages") {
        return json(
          res,
          200,
          await connectOrYard(
            () => desk.sendMessage(body, pubkey),
            () => yardMail.send(body, pubkey),
          ),
        );
      }
      if (path === "/api/yards/sale") {
        return json(
          res,
          200,
          await connectOrYard(
            () => desk.createListing(body, pubkey),
            () => yardSale.create(body, pubkey),
          ),
        );
      }
      if (path === "/api/yards/sale/buy") {
        return json(
          res,
          200,
          await connectOrYard(
            () => desk.buy(body, pubkey),
            () => yardSale.buy(body, pubkey),
          ),
        );
      }
      if (path === "/api/yards/sale/pass") {
        return json(
          res,
          200,
          await connectOrYard(
            () => desk.offerPass(body, pubkey),
            () => yardSale.offerPass(body, pubkey),
          ),
        );
      }
      if (path === "/api/yards/sale/pass/buy") {
        return json(
          res,
          200,
          await connectOrYard(
            () => desk.buyPass(body, pubkey),
            () => yardSale.buyPass(body, pubkey),
          ),
        );
      }
      if (path === "/api/yards/sale/deliver") {
        return json(
          res,
          200,
          await connectOrYard(
            () => desk.deliver(body, pubkey),
            () => yardSale.deliver(body, pubkey),
          ),
        );
      }
      if (path === "/api/yards/sale/release") {
        return json(
          res,
          200,
          await connectOrYard(
            () => desk.release(body, pubkey),
            () => yardSale.release(body, pubkey),
          ),
        );
      }
      if (path === "/api/yards/events") {
        return json(
          res,
          200,
          await connectOrYard(
            () => yards.createEvent(body, pubkey),
            () => yardNight.create(body, pubkey),
          ),
        );
      }
      if (path === "/api/yards/rsvp") {
        return json(
          res,
          200,
          await connectOrYard(
            () => yards.rsvp(body, pubkey),
            () => yardNight.rsvp(body, pubkey),
          ),
        );
      }
      if (path === "/api/yards/rsvp/cancel") {
        return json(
          res,
          200,
          await connectOrYard(
            () => yards.cancelRsvp(body, pubkey),
            () => yardNight.cancel(body, pubkey),
          ),
        );
      }
      if (path === "/api/connect/org") {
        return json(res, 200, await connect.createOrg(body, pubkey));
      }
      if (path === "/api/connect/opportunity") {
        return json(res, 200, await connect.createOpportunity(body, pubkey));
      }
      if (path === "/api/connect/interest") {
        return json(
          res,
          200,
          await connectOrYard(
            () => connect.expressInterest(body, pubkey),
            () => yardConnect.express(body, pubkey),
          ),
        );
      }
      if (path === "/api/connect/interest/status") {
        return json(res, 200, await connect.setStatus(body, pubkey));
      }
      if (path === "/api/portfolio/hub") {
        return json(
          res,
          200,
          await connectOrYard(
            () => hubs.saveDoor(body, pubkey),
            () => yardHub.saveDoor(body, pubkey),
          ),
        );
      }
      if (path === "/api/portfolio/hub/page") {
        return json(
          res,
          200,
          await connectOrYard(
            () => hubs.savePage(body, pubkey),
            () => yardHub.savePage(body, pubkey),
          ),
        );
      }
      if (path === "/api/portfolio/hub/page/delete") {
        return json(
          res,
          200,
          await connectOrYard(
            () => hubs.deletePage(body, pubkey),
            () => yardHub.deletePage(body, pubkey),
          ),
        );
      }
      if (path === "/api/portfolio/terms") {
        return json(res, 200, await hubs.acceptTerms(body, pubkey));
      }
      if (path === "/api/ledger/tip") {
        return json(res, 200, await hubs.tip(body, pubkey));
      }
      if (path === "/api/ledger/earn") {
        return json(res, 200, await hubs.earn());
      }
      if (path === "/api/ledger/payout") {
        return json(res, 200, await hubs.payout(body));
      }
      if (path === "/api/portfolio/post") {
        const respond = (saved, abuse) =>
          json(res, 200, {
            ...saved,
            maliciousScore: abuse?.overall ?? 0,
            riskLevel: abuse?.risk ?? "low",
            paused: Boolean(abuse?.paused),
          });
        try {
          const saved = await portfolio.savePost(
            body,
            pubkey,
            development ? req.headers.host || "" : "",
          );
          const handle =
            typeof body.authorHandle === "string"
              ? body.authorHandle.trim().toLowerCase()
              : "";
          let abuse = null;
          if (handle) {
            try {
              abuse = await desk.midfFor(handle);
            } catch {
              abuse = null;
            }
          }
          return respond(saved, abuse);
        } catch (err) {
          if (!(err instanceof HttpError) || err.status !== 503) throw err;
          return respond(yardFeed.save(body, pubkey), null);
        }
      }
      uploadLimit(pubkey);
      return json(res, 200, { ok: true, ...(await uploadTarget(env, body)) });
    } catch (err) {
      // Never expose upstream response bodies, credentials or database URLs.
      json(res, err instanceof HttpError ? err.status : 502, {
        ok: false,
        error:
          err instanceof HttpError
            ? err.message
            : "Cloud service unavailable. Please retry.",
      });
    }
  };
}
