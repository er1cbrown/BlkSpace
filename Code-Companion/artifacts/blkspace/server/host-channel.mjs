/**
 * One channel on the machine that hosts the yard.
 * A signed-in browser holds the stream. Race progress and scroll lines
 * travel on that stream. The verse text stays off it.
 */
import { HttpError } from "./http.mjs";

const YARD_RE = /^[a-z0-9-]{2,40}$/;
const MAX_LISTENERS = 40;
const rooms = new Map();

export function resetHostChannels() {
  rooms.clear();
}

function yardOf(value) {
  const yard = String(value || "").trim().toLowerCase();
  if (!YARD_RE.test(yard)) throw new HttpError(400, "Choose a yard.");
  return yard;
}

function roomFor(yard) {
  let room = rooms.get(yard);
  if (!room) {
    room = new Set();
    rooms.set(yard, room);
  }
  return room;
}

export function publishHost(frame) {
  const yard = String(frame?.yardId || "").trim().toLowerCase();
  const room = rooms.get(yard);
  if (!room || !frame?.channel) return 0;
  const body = `event: ${frame.channel}\ndata: ${JSON.stringify(frame)}\n\n`;
  for (const send of room) send(body);
  return room.size;
}

export function publishRace(race) {
  if (!race || typeof race !== "object") return 0;
  return publishHost({
    channel: "race",
    yardId: race.yardId,
    raceId: race.id,
    status: race.status || "",
    startedAt: race.startedAt || "",
    winnerHandle: race.winnerHandle || "",
    hostHandle: race.hostHandle || "",
    entries: Array.isArray(race.entries)
      ? race.entries.map((entry) => ({
          handle: entry.handle,
          progress: entry.progress,
          finishedAt: entry.finishedAt || "",
        }))
      : [],
  });
}

export function publishRaceProgress(row) {
  if (!row?.yardId || !row?.raceId || !row?.handle) return 0;
  return publishHost({
    channel: "race",
    yardId: row.yardId,
    raceId: row.raceId,
    handle: row.handle,
    progress: row.progress,
  });
}

export function publishScroll(line) {
  if (!line?.yardId || !line?.channelId) return 0;
  return publishHost({
    channel: "scroll",
    yardId: line.yardId,
    channelId: line.channelId,
    line: {
      id: line.id,
      yardId: line.yardId,
      channelId: line.channelId,
      handle: line.handle,
      body: line.body,
      createdAt: line.createdAt,
    },
  });
}

export function openHostChannel(res, yardRaw) {
  const yard = yardOf(yardRaw);
  const room = roomFor(yard);
  if (room.size >= MAX_LISTENERS) {
    throw new HttpError(429, "This yard channel is full.");
  }
  let closed = false;
  const send = (body) => {
    if (!closed) res.write(body);
  };
  room.add(send);
  const beat = setInterval(() => {
    if (!closed) res.write(": ping\n\n");
  }, 15_000);
  beat.unref?.();
  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(beat);
    room.delete(send);
    if (room.size === 0) rooms.delete(yard);
    if (!res.writableEnded) res.end();
  };
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
    "x-accel-buffering": "no",
  });
  res.on("close", close);
  send(
    `event: ready\ndata: ${JSON.stringify({ channel: "ready", yardId: yard })}\n\n`,
  );
  return close;
}
