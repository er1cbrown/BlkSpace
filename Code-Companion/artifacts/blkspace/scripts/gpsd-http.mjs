/**
 * Serves the latest gpsd fix as JSON for the Maps page.
 *
 * gpsd speaks its own protocol on TCP 2947. The browser cannot read that.
 * This bridge watches gpsd and answers GET /fix on port 2948.
 * On Windows, with no gpsd, it serves the computer's location in that same shape.
 *
 *   bun scripts/gpsd-http.mjs
 *
 * It listens on the local network so a phone on the car Wi-Fi can poll it.
 * The body is only the latest fix: mode, lat, lon, time.
 */
import { spawn } from "node:child_process";
import http from "node:http";
import net from "node:net";
import { fileURLToPath } from "node:url";
import { parseWindowsLine } from "./house-fix.mjs";

const gpsdHost = process.env.GPSD_HOST || "127.0.0.1";
const gpsdPort = Number(process.env.GPSD_PORT || 2947);
const httpHost = process.env.GPSD_HTTP_HOST || "0.0.0.0";
const httpPort = Number(process.env.GPSD_HTTP_PORT || 2948);

let latest = { class: "TPV", mode: 0, lat: null, lon: null, time: null };
let gpsdLive = false;

function remember(line) {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  if (!msg || msg.class !== "TPV") return;
  latest = {
    class: "TPV",
    mode: Number(msg.mode) || 0,
    lat: Number.isFinite(Number(msg.lat)) ? Number(msg.lat) : null,
    lon: Number.isFinite(Number(msg.lon)) ? Number(msg.lon) : null,
    time: typeof msg.time === "string" ? msg.time : null,
  };
}

function watchWindows() {
  if (process.platform !== "win32") return;
  const script = fileURLToPath(new URL("./win-location.ps1", import.meta.url));
  const child = spawn(
    "powershell.exe",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script],
    { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
  );
  let buffer = "";
  let restarted = false;
  const again = () => {
    if (restarted) return;
    restarted = true;
    setTimeout(watchWindows, 2000);
  };
  child.stdout.on("data", (chunk) => {
    buffer += chunk.toString("utf8");
    let splitAt = buffer.indexOf("\n");
    while (splitAt >= 0) {
      const line = buffer.slice(0, splitAt);
      buffer = buffer.slice(splitAt + 1);
      splitAt = buffer.indexOf("\n");
      if (gpsdLive) continue;
      const fix = parseWindowsLine(line);
      if (fix) latest = fix;
    }
  });
  child.on("error", again);
  child.on("exit", again);
}

function watchGpsd() {
  const socket = net.connect({ host: gpsdHost, port: gpsdPort });
  let buffer = "";
  let stopped = false;
  const again = () => {
    if (stopped) return;
    stopped = true;
    gpsdLive = false;
    socket.destroy();
    setTimeout(watchGpsd, 2000);
  };
  socket.on("connect", () => {
    gpsdLive = true;
    socket.write('?WATCH={"enable":true,"json":true}\n');
  });
  socket.on("data", (chunk) => {
    buffer += chunk.toString("utf8");
    let splitAt = buffer.indexOf("\n");
    while (splitAt >= 0) {
      remember(buffer.slice(0, splitAt));
      buffer = buffer.slice(splitAt + 1);
      splitAt = buffer.indexOf("\n");
    }
  });
  socket.on("error", again);
  socket.on("close", again);
}

const server = http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }
  const path = (req.url || "/").split("?")[0];
  if (req.method === "GET" && path === "/fix") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(latest));
    return;
  }
  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("Not found");
});

server.on("error", (error) => {
  console.error(error.message);
  process.exit(1);
});

server.listen(httpPort, httpHost, () => {
  console.log(`gpsd bridge http://${httpHost}:${httpPort}/fix`);
  watchGpsd();
  watchWindows();
});
