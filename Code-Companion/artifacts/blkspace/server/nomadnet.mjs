/**
 * Route B, NomadNet lane. Optional and opt-in:
 * a headless LXMF inbox plus a NomadNet node file fetch.
 *
 * The bridge is a Python helper because NomadNet/LXMF are Python. It keeps
 * its identity under {app-data}/nomadnet, never beside Nostr keys, and it
 * only runs when a user asks it to. The native rnsd route keeps working
 * without any of this.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "./http.mjs";

const NODE_RE = /^[0-9a-f]{32}$/;
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,119}$/;
const CACHE_MS = 20_000;
const MAX_LISTED = 50;

let probeCache = null;
let receiver = null;
let lastExit = "";

export function nomadnetRoot() {
  return (
    process.env.BLKSPACE_NOMADNET_DIR ||
    path.join(homedir(), ".local", "share", "blkspace", "nomadnet")
  );
}

export function nomadnetInbox() {
  return path.join(nomadnetRoot(), "inbox");
}

export function nomadnetConfigDir() {
  return (
    process.env.BLKSPACE_RNS_CONFIG ||
    path.join(homedir(), ".local", "share", "reticulum", "yard-a")
  );
}

export function bridgeScript() {
  return fileURLToPath(new URL("./nomadnet_bridge.py", import.meta.url));
}

/** Parse the bridge's line protocol. RNS log lines are ignored. */
export function bridgeRows(output) {
  const rows = [];
  for (const line of String(output || "").split(/\r?\n/)) {
    const text = line.trim();
    if (!text.startsWith("{")) continue;
    try {
      rows.push(JSON.parse(text));
    } catch {
      /* a torn line, skip it */
    }
  }
  return rows;
}

export function addressFrom(output) {
  const ready = bridgeRows(output).find((row) => row.event === "ready" && row.address);
  return ready?.address || "";
}

export function nodeHash(raw) {
  const node = String(raw || "").trim().toLowerCase();
  if (!NODE_RE.test(node)) {
    throw new HttpError(400, "Paste the node's 32-character address.");
  }
  return node;
}

export function fileName(raw) {
  const name = String(raw || "").trim();
  if (!FILE_NAME.test(name) || name.includes("..")) {
    throw new HttpError(400, "Pick a plain file name from the node.");
  }
  return name;
}

function bridgeArgs(args) {
  const cfg = nomadnetConfigDir();
  const tail = ["--root", nomadnetRoot()];
  if (existsSync(path.join(cfg, "config"))) tail.push("--rnsconfig", cfg);
  return [...args, ...tail];
}

function runBridge(args, deps = {}) {
  const python = deps.python || process.env.BLKSPACE_PYTHON || "python";
  const script = deps.script || bridgeScript();
  const timeoutMs = deps.timeoutMs ?? 30_000;
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let done = false;
    const finish = (row) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(row);
    };
    let child;
    try {
      child = spawn(python, [script, ...bridgeArgs(args)], {
        windowsHide: true,
        env: { ...process.env, PYTHONIOENCODING: "utf-8" },
      });
    } catch {
      resolve({ ok: false, detail: "Python is not on this machine." });
      return;
    }
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* already gone */
      }
      finish({ ok: false, detail: "The NomadNet bridge took too long." });
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", () =>
      finish({ ok: false, detail: "Python is not on this machine." }),
    );
    child.on("close", () => {
      const rows = bridgeRows(stdout);
      const ok = [...rows].reverse().find((row) => "ok" in row);
      if (ok) return finish(ok);
      const error = [...rows].reverse().find((row) => row.event === "error");
      finish({
        ok: false,
        detail:
          error?.detail ||
          stderr.trim().slice(-300) ||
          "The NomadNet bridge printed nothing.",
      });
    });
  });
}

async function probe(deps = {}) {
  if (probeCache && Date.now() - probeCache.at < CACHE_MS) return probeCache.row;
  const run = deps.bridge || runBridge;
  const row = await run(["--probe"], { ...deps, timeoutMs: deps.probeTimeoutMs ?? 20_000 });
  probeCache = { at: Date.now(), row };
  return row;
}

export function resetNomadnetCache() {
  probeCache = null;
}

export async function listInboxFiles(inbox = nomadnetInbox()) {
  let names = [];
  try {
    names = await readdir(inbox);
  } catch {
    return [];
  }
  const rows = [];
  for (const name of names) {
    const file = path.join(inbox, name);
    try {
      const info = await stat(file);
      if (!info.isFile()) continue;
      rows.push({ name, bytes: info.size, at: new Date(info.mtimeMs).toISOString() });
    } catch {
      /* vanished while listing */
    }
  }
  return rows.sort((a, b) => b.at.localeCompare(a.at)).slice(0, MAX_LISTED);
}

export async function nomadnetStatus(deps = {}) {
  const root = deps.root || nomadnetRoot();
  const inbox = deps.inbox || nomadnetInbox();
  const ready = await probe(deps);
  const files = await listInboxFiles(inbox);
  const live = deps.receiver ?? receiver;
  return {
    ok: true,
    available: Boolean(ready.ok),
    detail: ready.ok
      ? live
        ? "Receiving project files on this identity."
        : "Ready. Start the inbox to hand out an address."
      : ready.detail || "Python with rns and lxmf is required for the NomadNet lane.",
    python: Boolean(ready.ok),
    root,
    inbox,
    address: live?.address || null,
    receiving: Boolean(live),
    lastExit: live ? "" : lastExit,
    files,
  };
}

function waitForReady(child, timeoutMs) {
  return new Promise((resolve) => {
    let buffer = "";
    let done = false;
    const finish = (row) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(row);
    };
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* already gone */
      }
      finish({ ok: false, detail: "The NomadNet inbox did not open in time." });
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      buffer += chunk;
      const ready = bridgeRows(buffer).find((row) => row.event === "ready" && row.address);
      if (ready) finish({ ok: true, address: ready.address });
      const error = bridgeRows(buffer).find((row) => row.event === "error");
      if (error) finish({ ok: false, detail: error.detail });
    });
    child.stderr.on("data", (chunk) => {
      buffer += "";
      lastExit = String(chunk).trim().slice(-300) || lastExit;
    });
    child.on("error", () => finish({ ok: false, detail: "Python is not on this machine." }));
    child.on("close", () => finish({ ok: false, detail: lastExit || "The NomadNet inbox stopped." }));
  });
}

export async function startNomadnetReceiver(deps = {}) {
  if (receiver && !receiver.child.killed) {
    return { ok: true, address: receiver.address, already: true };
  }
  if (deps.startBridge) {
    receiver = await deps.startBridge();
    return { ok: true, address: receiver.address, already: false };
  }
  const ready = await probe(deps);
  if (!ready.ok) throw new HttpError(503, ready.detail || "NomadNet needs Python, rns and lxmf.");
  await mkdir(nomadnetInbox(), { recursive: true });

  const python = deps.python || process.env.BLKSPACE_PYTHON || "python";
  const script = deps.script || bridgeScript();
  lastExit = "";
  const child = spawn(python, [script, "--serve", ...bridgeArgs([])], {
    windowsHide: true,
    env: { ...process.env, PYTHONIOENCODING: "utf-8" },
  });
  child.stdout.on("data", () => {});
  const opened = await waitForReady(child, deps.readyTimeoutMs ?? 40_000);
  if (!opened.ok) {
    try {
      child.kill();
    } catch {
      /* already gone */
    }
    throw new HttpError(502, opened.detail || "The NomadNet inbox did not open.");
  }
  child.on("close", () => {
    if (receiver?.child === child) receiver = null;
  });
  receiver = { child, address: opened.address };
  return { ok: true, address: opened.address, already: false };
}

export function stopNomadnetReceiver() {
  if (!receiver) return { ok: true, stopped: false };
  try {
    receiver.child.kill();
  } catch {
    /* already gone */
  }
  receiver = null;
  return { ok: true, stopped: true };
}

export async function browseNode(input, deps = {}) {
  const node = nodeHash(input?.node);
  const run = deps.bridge || runBridge;
  const row = await run(["--list", node], { ...deps, timeoutMs: deps.timeoutMs ?? 45_000 });
  if (!row.ok) throw new HttpError(502, row.detail || "That node did not answer.");
  const files = Array.isArray(row.files) ? row.files.filter((name) => FILE_NAME.test(name)) : [];
  return { ok: true, node, files };
}

export async function fetchNodeFile(input, deps = {}) {
  const node = nodeHash(input?.node);
  const file = fileName(input?.file);
  const run = deps.bridge || runBridge;
  const row = await run(["--fetch", node, file], {
    ...deps,
    timeoutMs: deps.timeoutMs ?? 120_000,
  });
  if (!row.ok) throw new HttpError(502, row.detail || "That file did not arrive.");
  return {
    ok: true,
    node,
    name: row.name || file,
    bytes: Number(row.bytes || 0),
    inbox: row.inbox || nomadnetInbox(),
  };
}
