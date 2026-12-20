/**
 * This laptop's Sendme receiver and Reticulum node.
 * Both stay off until the page asks for them. The note spool and the
 * native Route B probe are unchanged.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat } from "node:fs/promises";
import net from "node:net";
import { homedir, networkInterfaces } from "node:os";
import path from "node:path";
import { HttpError } from "./http.mjs";

const DEST_RE = /<([0-9a-f]{32})>/gi;
const SENDME_NOISE = new Set([
  "sendme-receive.log",
  "receive-out.txt",
  "receive-err.txt",
  "handled-tickets.txt",
  "watch-sendme.ps1",
]);

const state = {
  rns: null,
  sendme: null,
  rnsStarting: null,
  sendmeStarting: null,
};

export function resetLinkDesk() {
  state.rns = null;
  state.sendme = null;
  state.rnsStarting = null;
  state.sendmeStarting = null;
}

export function destFromOutput(text) {
  const hits = [...String(text || "").matchAll(DEST_RE)];
  if (!hits.length) return "";
  return hits[hits.length - 1][1].toLowerCase();
}

export function lanAddresses(interfaces = networkInterfaces()) {
  const rows = [];
  for (const [name, list] of Object.entries(interfaces || {})) {
    for (const row of list || []) {
      const v4 = row.family === "IPv4" || row.family === 4;
      if (!v4 || row.internal) continue;
      if (String(row.address).startsWith("169.254.")) continue;
      rows.push({ address: row.address, name });
    }
  }
  return rows;
}

function awayFromKeys(dir) {
  const parts = path.resolve(dir).split(path.sep).map((part) => part.toLowerCase());
  if (parts.includes("keys")) {
    throw new HttpError(400, "That folder is for keys. The listener stays out of it.");
  }
}

function defaultConfigDir() {
  return (
    process.env.BLKSPACE_RNS_CONFIG ||
    path.join(homedir(), ".local", "share", "reticulum", "yard-a")
  );
}

function defaultRnsInbox() {
  return process.env.BLKSPACE_RNS_INBOX || path.join(homedir(), "rns-inbox");
}

function defaultSendmeDir() {
  return (
    process.env.BLKSPACE_SENDME_DIR ||
    path.join(homedir(), "Downloads", "blkspace-receive")
  );
}

function scriptsDir() {
  const local = process.env.LOCALAPPDATA;
  if (!local) return "";
  return path.join(
    local,
    "Packages",
    "PythonSoftwareFoundation.Python.3.12_qbz5n2kfra8p0",
    "LocalCache",
    "local-packages",
    "Python312",
    "Scripts",
  );
}

function onPath(name) {
  if (process.platform !== "win32") return "";
  const found = spawnSync("where.exe", [name], {
    windowsHide: true,
    encoding: "utf8",
    timeout: 4000,
  });
  if (found.status !== 0) return "";
  const line = String(found.stdout || "")
    .split(/\r?\n/)
    .map((item) => item.trim())
    .find(Boolean);
  return line && existsSync(line) ? line : "";
}

export function findTool(name, envName) {
  const fromEnv = envName ? process.env[envName] : "";
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const bundled = scriptsDir() ? path.join(scriptsDir(), process.platform === "win32" ? `${name}.exe` : name) : "";
  if (bundled && existsSync(bundled)) return bundled;
  return onPath(name);
}

function attach(child, log) {
  const take = (chunk) => {
    log.text = `${log.text}${chunk}`.slice(-8000);
  };
  child.stdout?.on?.("data", take);
  child.stderr?.on?.("data", take);
  child.on?.("error", () => {
    child.gone = true;
  });
  child.on?.("close", () => {
    child.gone = true;
  });
}

function alive(child) {
  return Boolean(child) && !child.gone && !child.killed;
}

function killTree(pid) {
  if (!pid) return;
  if (process.platform === "win32") {
    spawn("taskkill", ["/PID", String(pid), "/T", "/F"], {
      windowsHide: true,
      stdio: "ignore",
    });
    return;
  }
  try {
    process.kill(pid);
  } catch {
    /* already gone */
  }
}

function pythonCommand(deps) {
  if (deps.python) return deps.python;
  const fromEnv = process.env.BLKSPACE_PYTHON;
  if (fromEnv) return fromEnv.split(/\s+/).filter(Boolean);
  return ["py", "-3.12"];
}

function childEnv() {
  return {
    ...process.env,
    PYTHONIOENCODING: "utf-8",
    PYTHONUTF8: "1",
    PYTHONUNBUFFERED: "1",
  };
}

function tcpOpen(port) {
  return new Promise((resolve) => {
    const sock = net.connect({ host: "127.0.0.1", port }, () => {
      sock.destroy();
      resolve(true);
    });
    sock.setTimeout(800);
    sock.on("timeout", () => {
      sock.destroy();
      resolve(false);
    });
    sock.on("error", () => resolve(false));
  });
}

async function waitFor(read, ms) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() >= end) return null;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

export async function listTop(dir, skip = new Set()) {
  let names = [];
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  const rows = [];
  for (const name of names) {
    if (name.startsWith(".") || skip.has(name)) continue;
    try {
      const info = await stat(path.join(dir, name));
      rows.push({
        name,
        bytes: info.isDirectory() ? null : info.size,
        kind: info.isDirectory() ? "dir" : "file",
        at: new Date(info.mtimeMs).toISOString(),
      });
    } catch {
      /* gone while listing */
    }
  }
  return rows.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
}

async function logTail(file) {
  try {
    const raw = await readFile(file, "utf8");
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(-6);
  } catch {
    return [];
  }
}

function lastLine(log) {
  const lines = String(log?.text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines[lines.length - 1] || "";
}

export async function linkStatus(deps = {}) {
  const inbox = deps.rnsInbox || defaultRnsInbox();
  const sendmeDir = deps.sendmeDir || defaultSendmeDir();
  const port = deps.port ?? 4242;
  const open = deps.portOpen || tcpOpen;
  const rns = state.rns;
  const dest = rns ? destFromOutput(rns.rncpLog.text) || rns.dest || "" : "";
  if (rns && dest) rns.dest = dest;
  const listening = Boolean(await open(port));
  const sendme = state.sendme;
  return {
    ok: true,
    addresses: lanAddresses(deps.interfaces),
    rns: {
      running: Boolean(rns && (alive(rns.rnsd) || alive(rns.rncp) || listening)),
      listening,
      port,
      dest: dest || null,
      inbox,
      owned: Boolean(rns && (alive(rns.rnsd) || alive(rns.rncp))),
      detail: listening
        ? dest
          ? "This laptop is listening. The other machine sends files to this destination."
          : "This laptop is listening. The destination hash is still coming up."
        : "Reticulum is off. Boot it to take files on this Wi-Fi.",
      files: await listTop(inbox),
    },
    sendme: {
      running: Boolean(sendme && alive(sendme.child)),
      inbox: sendmeDir,
      detail:
        sendme && alive(sendme.child)
          ? "Watching the clipboard. Copy a blob ticket after this receiver is open."
          : "The Sendme receiver is off. Open it, then copy a blob ticket.",
      log: await logTail(path.join(sendmeDir, "sendme-receive.log")),
      files: await listTop(sendmeDir, SENDME_NOISE),
    },
  };
}

async function openRns(deps) {
  if (state.rns && (alive(state.rns.rnsd) || alive(state.rns.rncp))) {
    const status = await linkStatus(deps);
    return {
      ok: true,
      already: true,
      dest: status.rns.dest,
      inbox: status.rns.inbox,
      listening: status.rns.listening,
    };
  }
  const py = pythonCommand(deps);
  if (!py[0]) {
    throw new HttpError(503, "Reticulum is not on this machine, so this laptop cannot listen yet.");
  }
  const configDir = deps.configDir || defaultConfigDir();
  awayFromKeys(configDir);
  if (!deps.configReady && !existsSync(path.join(configDir, "config"))) {
    throw new HttpError(503, "Reticulum has no yard config on this machine, so this laptop cannot listen yet.");
  }
  const inbox = deps.rnsInbox || defaultRnsInbox();
  awayFromKeys(inbox);
  await mkdir(inbox, { recursive: true });
  const spawnFn = deps.spawn || spawn;
  const port = deps.port ?? 4242;
  const open = deps.portOpen || tcpOpen;
  const rnsLog = { text: "" };
  const rncpLog = { text: "" };
  const spawned = {
    cwd: configDir,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: childEnv(),
  };
  let rnsd = null;
  if (!(await open(port))) {
    rnsd = spawnFn(py[0], [...py.slice(1), "-m", "RNS.Utilities.rnsd", "--config", configDir], spawned);
    attach(rnsd, rnsLog);
    const up = await waitFor(async () => {
      if (rnsd.gone && !(await open(port))) return null;
      return (await open(port)) ? true : null;
    }, deps.readyMs ?? 20_000);
    if (!up) {
      killTree(rnsd.pid);
      try {
        rnsd.kill();
      } catch {
        /* already gone */
      }
      throw new HttpError(502, lastLine(rnsLog) || "Reticulum did not open the listen port.");
    }
  }
  const rncp = spawnFn(
    py[0],
    [...py.slice(1), "-m", "RNS.Utilities.rncp", "--config", configDir, "-l", "-s", inbox, "-n", "-v"],
    { ...spawned, cwd: inbox },
  );
  attach(rncp, rncpLog);
  const dest = await waitFor(async () => destFromOutput(rncpLog.text) || null, deps.destMs ?? 8_000);
  state.rns = { rnsd, rncp, dest: dest || "", rnsLog, rncpLog, inbox, configDir };
  return { ok: true, already: false, dest: dest || null, inbox, listening: true };
}

export function startRnsNode(deps = {}) {
  if (!state.rnsStarting) {
    state.rnsStarting = openRns(deps).finally(() => {
      state.rnsStarting = null;
    });
  }
  return state.rnsStarting;
}

export function stopRnsNode(deps = {}) {
  const kill = deps.kill || killTree;
  const rns = state.rns;
  state.rns = null;
  if (!rns) return { ok: true, stopped: false };
  for (const child of [rns.rncp, rns.rnsd]) {
    if (!child) continue;
    kill(child.pid);
    try {
      child.kill();
    } catch {
      /* already gone */
    }
  }
  return { ok: true, stopped: true };
}

async function openSendme(deps) {
  if (state.sendme && alive(state.sendme.child)) {
    return { ok: true, already: true, inbox: state.sendme.inbox };
  }
  const dir = deps.sendmeDir || defaultSendmeDir();
  awayFromKeys(dir);
  const script = deps.script || path.join(dir, "watch-sendme.ps1");
  if (!deps.scriptReady && !existsSync(script)) {
    throw new HttpError(503, "The Sendme receiver is not on this machine.");
  }
  await mkdir(dir, { recursive: true });
  const spawnFn = deps.spawn || spawn;
  const shell = deps.powershell || "powershell.exe";
  let since = 0;
  try {
    since = (await stat(path.join(dir, "sendme-receive.log"))).mtimeMs;
  } catch {
    since = 0;
  }
  const child = spawnFn(
    shell,
    ["-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-File", script],
    { cwd: dir, windowsHide: true, stdio: "ignore" },
  );
  child.on?.("error", () => {
    child.gone = true;
  });
  child.on?.("close", () => {
    child.gone = true;
  });
  state.sendme = { child, inbox: dir, script };
  const logFile = path.join(dir, "sendme-receive.log");
  await waitFor(async () => {
    try {
      const info = await stat(logFile);
      return info.mtimeMs > since ? true : null;
    } catch {
      return null;
    }
  }, deps.readyMs ?? 4_000);
  return { ok: true, already: false, inbox: dir };
}

export function startSendmeWatch(deps = {}) {
  if (!state.sendmeStarting) {
    state.sendmeStarting = openSendme(deps).finally(() => {
      state.sendmeStarting = null;
    });
  }
  return state.sendmeStarting;
}

export function stopSendmeWatch(deps = {}) {
  const kill = deps.kill || killTree;
  const sendme = state.sendme;
  state.sendme = null;
  if (!sendme) return { ok: true, stopped: false };
  kill(sendme.child?.pid);
  try {
    sendme.child?.kill();
  } catch {
    /* already gone */
  }
  return { ok: true, stopped: true };
}
