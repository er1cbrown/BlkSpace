/**
 * Live reachability for the lanes the web app can actually open.
 * Real-money actions are gated (env + configured asset) and execution is not wired.
 * A reachable RPC is not a mint.
 */
import { spawn } from "node:child_process";
import { access, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { cssForLazyVimOpen } from "../src/lib/myyard-lazyvim-lesson.ts";
import { MAX_CSS_LEN, sanitizeCustomCss } from "../src/lib/myyard-layout.ts";
import { probeWeixnetRelays } from "../src/lib/weixnet-relays.ts";
import { HttpError } from "./http.mjs";

export const IROH_RELAY_HTTP = "https://use1-1.relay.n0.iroh.link/";

function readConfig() {
  return {
    bi9RpcUrl: process.env.BI9_RPC_URL || process.env.VITE_BI9_RPC_URL || "https://cloudflare-eth.com",
    bi9ChainId: Number(process.env.BI9_CHAIN_ID || process.env.VITE_BI9_CHAIN_ID || 1),
    bi9Contract: (process.env.BI9_CONTRACT || process.env.VITE_BI9_CONTRACT || "").trim(),
    bkspcRpcUrl: process.env.BKSPC_RPC_URL || process.env.VITE_BKSPC_RPC_URL || "https://api.devnet.solana.com",
    bkspcMint: (process.env.BKSPC_MINT || process.env.VITE_BKSPC_MINT || "").trim(),
    bkspcCluster: (process.env.SOLANA_CLUSTER || process.env.VITE_SOLANA_CLUSTER || "devnet").trim(),
    // Real-money actions require explicit operator gates + configured assets.
    bi9Trades: process.env.BI9_TRADES_ENABLED === "true",
    bi9CashOut: process.env.BI9_CASHOUT_ENABLED === "true",
    bkspcTrades: process.env.BKSPC_TRADES_ENABLED === "true",
    bkspcCashOut: process.env.BKSPC_CASHOUT_ENABLED === "true",
  };
}

export const BI9_RPC_URL = process.env.BI9_RPC_URL || process.env.VITE_BI9_RPC_URL || "https://cloudflare-eth.com";
export const BI9_CHAIN_ID = Number(process.env.BI9_CHAIN_ID || process.env.VITE_BI9_CHAIN_ID || 1);
export const BI9_CONTRACT = (process.env.BI9_CONTRACT || process.env.VITE_BI9_CONTRACT || "").trim();
export const BKSPC_RPC_URL = process.env.BKSPC_RPC_URL || process.env.VITE_BKSPC_RPC_URL || "https://api.devnet.solana.com";
export const BKSPC_MINT = (process.env.BKSPC_MINT || process.env.VITE_BKSPC_MINT || "").trim();
export const BKSPC_CLUSTER = (process.env.SOLANA_CLUSTER || process.env.VITE_SOLANA_CLUSTER || "devnet").trim();

const CACHE_MS = 20_000;
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const TICKET = /^[A-Za-z0-9._:-]{16,8000}$/;
const LESSON_PHI = [
  "mrn",
  "patient name",
  "date of birth",
  "dob:",
  "ssn",
  "social security",
  "diagnosed with",
  "prescription",
  "hipaa",
  "medical record",
  "room number",
];
export const LESSON_FILE_NAME = "myyard-look.css";
const SENDME_MISSING =
  "Sendme is not available on this machine, so a file cannot leave from here.";
let cache = null;

function homePath(...parts) {
  return path.join(os.homedir(), ...parts);
}

export function weixnetOutbox() {
  return process.env.WEIXNET_OUTBOX || homePath(".local/share/blkspace/weixnet-outbox");
}

export function weixnetInbox() {
  return process.env.WEIXNET_INBOX || homePath(".local/share/blkspace/weixnet-inbox");
}

function plainFileName(name) {
  const file = String(name || "");
  if (!FILE_NAME.test(file) || file.includes("..")) {
    throw new HttpError(400, "Use a plain file name in the WeixNet outbox.");
  }
  return file;
}

function insideDir(root, name) {
  const base = path.resolve(root);
  const file = path.resolve(base, name);
  if (file !== base && !file.startsWith(base + path.sep)) {
    throw new HttpError(400, "That file is outside the WeixNet folder.");
  }
  return file;
}

export function ticketFromSendmeOutput(output) {
  const match = String(output || "").match(/sendme receive (\S+)/);
  return match ? match[1] : "";
}

export function parseRnsStatus(output) {
  const text = String(output || "");
  const up = /Status\s*:\s*Up/.test(text);
  const clients = Number(text.match(/Clients\s*:\s*(\d+)/)?.[1] ?? 0);
  const listen = text.match(/127\.0\.0\.1:\d+/)?.[0] || "";
  return { up, clients, listen };
}

function chooseLane(relays, sendme) {
  const social = relays.some((row) => row.ok) ? "nostr" : "queued";
  return {
    social,
    file: sendme ? "sendme" : "unavailable",
    detail:
      social === "nostr"
        ? "Text goes to the first Nostr relay that accepts it. A file goes through sendme."
        : "No relay answered. Text stays queued. A file still goes through sendme when that program is installed.",
  };
}

async function commandOnPath(name) {
  if (!/^[a-z0-9._-]+$/i.test(name)) return false;
  const dirs = (process.env.PATH || "").split(path.delimiter);
  for (const dir of dirs) {
    if (!dir) continue;
    try {
      await access(path.join(dir, name));
      return true;
    } catch {
      /* next dir */
    }
  }
  return false;
}

async function fileExists(file) {
  if (!file) return false;
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

async function jsonRpc(url, method, params, fetchFn, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: controller.signal,
    });
    const body = await res.json();
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    if (body?.error?.message) return { ok: false, error: body.error.message };
    return { ok: true, result: body?.result };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function httpReachable(url, fetchFn, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { method: "GET", signal: controller.signal });
    return { ok: res.ok, status: res.status };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function weixnetStatus(deps = {}) {
  const now = deps.now ?? Date.now;
  if (!deps.force && cache && now() - cache.at < CACHE_MS) return cache.value;
  const fetchFn = deps.fetchFn ?? fetch;
  const timeoutMs = deps.timeoutMs ?? 4000;
  const probeRelays =
    deps.probeRelays ?? (() => probeWeixnetRelays(timeoutMs));
  const localRns = deps.localRns ?? readLocalReticulum;
  const cfg = readConfig();
  const [relays, bi9rpc, bkspcRpc, irohHttp, sendme, rns, rnsd, irohBin, rnsdEnv, local] =
    await Promise.all([
      probeRelays(),
      jsonRpc(cfg.bi9RpcUrl, "eth_chainId", [], fetchFn, timeoutMs),
      jsonRpc(cfg.bkspcRpcUrl, "getHealth", [], fetchFn, timeoutMs),
      httpReachable(IROH_RELAY_HTTP, fetchFn, timeoutMs),
      commandOnPath("sendme"),
      commandOnPath("rns"),
      commandOnPath("rnsd"),
      commandOnPath("iroh"),
      fileExists(process.env.BLKSPACE_RNSD),
      localRns(),
    ]);
  const chainId =
    bi9rpc.ok && typeof bi9rpc.result === "string"
      ? Number.parseInt(bi9rpc.result, 16)
      : null;
  const value = {
    ok: true,
    at: new Date(now()).toISOString(),
    chainSocket: "not-connected",
    lane: chooseLane(relays, sendme),
    nostr: {
      reachable: relays.some((row) => row.ok),
      relays,
    },
    bi9: {
      reachable: chainId === cfg.bi9ChainId,
      chainId,
      rpcUrl: cfg.bi9RpcUrl,
      contract: cfg.bi9Contract,
      deployed: Boolean(cfg.bi9Contract),
      // Status gates only; no real-money execution endpoints are wired.
      trades: cfg.bi9Trades && Boolean(cfg.bi9Contract),
      cashOut: cfg.bi9CashOut && Boolean(cfg.bi9Contract),
      executionLive: false,
      detail: bi9rpc.ok
        ? (cfg.bi9Contract
            ? (cfg.bi9Trades || cfg.bi9CashOut ? "Asset configured; gate enabled but execution is not wired." : "Asset configured; real-money actions remain gated.")
            : "RPC reachable; BI9 contract not configured.")
        : bi9rpc.error || "Ethereum did not answer",
    },
    bkspc: {
      reachable: bkspcRpc.ok && bkspcRpc.result === "ok",
      cluster: cfg.bkspcCluster,
      health: bkspcRpc.ok ? String(bkspcRpc.result ?? "") : "",
      rpcUrl: cfg.bkspcRpcUrl,
      mint: cfg.bkspcMint,
      configured: Boolean(cfg.bkspcMint),
      // Status gates only; no real-money execution endpoints are wired.
      trades: cfg.bkspcTrades && Boolean(cfg.bkspcMint),
      cashOut: cfg.bkspcCashOut && Boolean(cfg.bkspcMint),
      executionLive: false,
      detail: bkspcRpc.ok
        ? (cfg.bkspcMint
            ? (cfg.bkspcTrades || cfg.bkspcCashOut ? "Mint configured; gate enabled but execution is not wired." : "Mint configured; real-money actions remain gated.")
            : "RPC reachable; BKSPC mint not configured.")
        : bkspcRpc.error || "Solana RPC did not answer",
    },
    iroh: {
      relayHttp: irohHttp.ok === true,
      localNode: false,
      binary: irohBin,
      detail: irohHttp.ok
        ? `n0 relay reachable via HTTPS.${irohBin ? " iroh CLI present." : ""} No in-process Iroh node in this server (Tauri iroh feature is separate).`
        : irohHttp.error || "The n0 relay did not answer.",
    },
    sendme: {
      installed: sendme,
      detail: sendme
        ? "sendme is on PATH. An outbox file can leave, and the LazyVim look file can leave as myyard-look.css."
        : "sendme is not installed. A file drop still needs that CLI.",
    },
    rns: {
      installed: rns || rnsd || rnsdEnv,
      pythonSidecar: false,
      localTcp: local.up === true,
      clients: local.clients || 0,
      listen: local.listen || "",
      detail: local.up
        ? `A local TCP node is up${local.listen ? ` on ${local.listen}` : ""} with ${local.clients || 0} client(s). The app did not launch it.`
        : rns || rnsd || rnsdEnv
          ? "A native rns binary is visible. Live receive is still unwired."
          : "No local Reticulum node answered. Route B stays queued. No Python sidecar.",
    },
  };
  cache = { at: now(), value };
  return value;
}

export function resetWeixnetStatusCache() {
  cache = null;
}

async function readLocalReticulum() {
  const config =
    process.env.RNS_CONFIG ||
    process.env.BLKSPACE_RNS_CONFIG ||
    homePath(".local/share/reticulum/yard-a");
  if (!(await fileExists(path.join(config, "config")))) {
    return { up: false, clients: 0, listen: "" };
  }
  const candidates = [
    process.env.RNS_STATUS_BIN,
    homePath(".local/opt/reticulum/bin/rnstatus"),
  ].filter(Boolean);
  for (const name of ["rnstatus", "rnstatus.exe"]) {
    const hit = await commandOnPath(name);
    if (hit) candidates.push(name);
  }
  for (const bin of candidates) {
    try {
      const output = await collectCommand(bin, ["--config", config], {
        timeoutMs: 4000,
        cwd: config,
        env: { PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" },
      });
      const parsed = parseRnsStatus(output);
      if (parsed.up || /Status\s*:/.test(output)) return parsed;
    } catch {
      // try next candidate
    }
  }
  // Last resort: python module (pip installs where rnstatus may not be on PATH).
  for (const py of [process.env.BLKSPACE_PYTHON, "python", "python3"]) {
    if (!py) continue;
    try {
      const output = await collectCommand(py, ["-m", "RNS.Utilities.rnstatus", "--config", config], {
        timeoutMs: 4000,
        cwd: config,
        env: { PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" },
      });
      const parsed = parseRnsStatus(output);
      if (parsed.up || /Status\s*:/.test(output)) return parsed;
    } catch {
      // try next
    }
  }
  // Windows/pip installs: rnstatus can crash on unicode arrows (cp1252) and
  // the binary may not be on PATH. A live rnsd shared instance still proves
  // the local node is up.
  const port = await sharedInstancePort(config);
  if (port) return { up: true, clients: 0, listen: `127.0.0.1:${port}` };
  return { up: false, clients: 0, listen: "" };
}

async function sharedInstancePort(configDir) {
  try {
    const raw = await readFile(path.join(configDir, "config"), "utf8");
    const shared = /^\s*share_instance\s*=\s*yes\s*$/mi.test(raw);
    const m = raw.match(/^\s*shared_instance_port\s*=\s*(\d+)\s*$/mi);
    const port = Number(m?.[1] || 37428);
    if (!shared || !port) return 0;
    // Probe the TCP shared-instance port.
    return await new Promise((resolve) => {
      const net = requireNodeNet();
      const sock = net.createConnection({ host: "127.0.0.1", port }, () => {
        sock.destroy();
        resolve(port);
      });
      sock.setTimeout(800);
      sock.on("timeout", () => { sock.destroy(); resolve(0); });
      sock.on("error", () => resolve(0));
    });
  } catch {
    return 0;
  }
}

function requireNodeNet() {
  return createRequire(import.meta.url)("node:net");
}

function collectCommand(bin, args, opts) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd: opts.cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, ...(opts.env || {}) },
    });
    let out = "";
    const timer = setTimeout(() => {
      child.kill();
      resolve(out);
    }, opts.timeoutMs);
    child.stdout.on("data", (buf) => {
      out += buf.toString();
    });
    child.stderr.on("data", (buf) => {
      out += buf.toString();
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("exit", () => {
      clearTimeout(timer);
      resolve(out);
    });
  });
}

async function runSendme(args, opts, deps) {
  if (deps.run) return deps.run(args, opts);
  const bin = deps.sendmeBin || "sendme";
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd: opts.cwd,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let settled = false;
    const finish = (value, error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve({ ...value, child });
    };
    const timer = setTimeout(() => finish({ pid: child.pid, output: out }), opts.timeoutMs);
    child.stdout.on("data", (buf) => {
      out += buf.toString();
      if (!opts.waitForExit && ticketFromSendmeOutput(out)) {
        finish({ pid: child.pid, output: out });
      }
    });
    child.stderr.on("data", (buf) => {
      out += buf.toString();
    });
    child.on("error", (error) => {
      if (error && error.code === "ENOENT") {
        finish(null, new HttpError(503, SENDME_MISSING));
        return;
      }
      finish(null, error);
    });
    child.on("exit", (code) => {
      if (opts.waitForExit || !ticketFromSendmeOutput(out)) {
        if (code && code !== 0) finish(null, new Error(out || `sendme exited ${code}`));
        else finish({ pid: child.pid, output: out, code });
      }
    });
  });
}

export async function listOutboxFiles(deps = {}) {
  const outbox = deps.outbox ?? weixnetOutbox();
  let names = [];
  try {
    names = await readdir(outbox);
  } catch (err) {
    if (err && err.code === "ENOENT") return { ok: true, files: [] };
    throw err;
  }
  const files = [];
  for (const name of names) {
    if (!FILE_NAME.test(name) || name.includes("..")) continue;
    try {
      const info = await stat(insideDir(outbox, name));
      if (!info.isFile()) continue;
      files.push({ name, bytes: info.size });
    } catch {
      /* skip names that disappear while listing */
    }
  }
  files.sort((a, b) => a.name.localeCompare(b.name));
  return { ok: true, files };
}

function lessonLooksClinical(text) {
  const lower = String(text || "").toLowerCase();
  return LESSON_PHI.some((hit) => lower.includes(hit));
}

/** Look CSS only. Empty text becomes the LazyVim lesson. Music is not in this file. */
export function lessonFileBody(raw) {
  if (raw != null && typeof raw !== "string") {
    throw new HttpError(400, "The lesson file is CSS text.");
  }
  const source = typeof raw === "string" ? raw : "";
  if (source.length > MAX_CSS_LEN) {
    throw new HttpError(400, "That CSS is too long to send.");
  }
  if (lessonLooksClinical(source)) {
    throw new HttpError(
      400,
      "Message blocked: looks like clinical or patient information. Use the hospital system.",
    );
  }
  if (/\.(mp3|wav|ogg|m4a|flac|aac)\b/i.test(source) || /data:\s*audio/i.test(source)) {
    throw new HttpError(
      400,
      "The lesson file is look CSS only. Music stays on the Music tab.",
    );
  }
  const opened = cssForLazyVimOpen(source);
  const css = sanitizeCustomCss(opened);
  if (!css.trim()) {
    throw new HttpError(
      400,
      "That CSS cannot leave. Remote links and imports stay off the ticket.",
    );
  }
  return { css, stripped: css !== opened };
}

export async function shareLessonCss(input, deps = {}) {
  const prepared = lessonFileBody(input?.css);
  const outbox = deps.outbox ?? weixnetOutbox();
  await mkdir(outbox, { recursive: true });
  await writeFile(insideDir(outbox, LESSON_FILE_NAME), prepared.css, "utf8");
  const shared = await shareOutboxFile({ file: LESSON_FILE_NAME }, deps);
  return { ...shared, lookOnly: true, stripped: prepared.stripped };
}

export async function shareOutboxFile(input, deps = {}) {
  const name = plainFileName(input?.file);
  const outbox = deps.outbox ?? weixnetOutbox();
  const file = insideDir(outbox, name);
  if (!(await fileExists(file))) {
    throw new HttpError(404, "That file is not in the WeixNet outbox.");
  }
  const run = await runSendme(
    ["send", "--jobs", "1", "--no-progress", name],
    { cwd: outbox, timeoutMs: deps.timeoutMs ?? 15000, waitForExit: false },
    deps,
  );
  const ticket = ticketFromSendmeOutput(run.output);
  if (!ticket) throw new HttpError(502, "sendme did not print a ticket.");
  return { ok: true, lane: "sendme", file: name, ticket, pid: run.pid ?? null };
}

export async function receiveTicket(input, deps = {}) {
  const ticket = String(input?.ticket || "");
  if (!TICKET.test(ticket)) throw new HttpError(400, "That ticket is not a sendme ticket.");
  const inbox = deps.inbox ?? weixnetInbox();
  const run = await runSendme(
    ["receive", "--jobs", "1", "--no-progress", ticket],
    { cwd: inbox, timeoutMs: deps.timeoutMs ?? 20000, waitForExit: true },
    deps,
  );
  return {
    ok: true,
    lane: "sendme",
    inbox,
    detail: String(run.output || "").trim().slice(0, 500),
  };
}
