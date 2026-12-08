/**
 * One embedded Neovim for this machine.
 * `nvim --embed` has no window. The page is the screen: it reads the buffer
 * and sends keys on the msgpack pipe. The file is look CSS only.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { lessonFileBody } from "./weixnet.mjs";
import { HttpError } from "./http.mjs";

const MAX_KEYS = 2000;
const MAX_LINES = 200;
const START_MS = 25_000;
const CALL_MS = 8_000;
const NVIM_MISSING =
  "Neovim is not on this machine, so a session cannot start here.";

export class ShortRead extends Error {}

let current = null;

export function encodeMsgpack(value) {
  const parts = [];
  writeValue(parts, value);
  return Buffer.concat(parts);
}

function writeValue(parts, value) {
  if (value === null || value === undefined) {
    parts.push(Buffer.from([0xc0]));
    return;
  }
  if (value === false) {
    parts.push(Buffer.from([0xc2]));
    return;
  }
  if (value === true) {
    parts.push(Buffer.from([0xc3]));
    return;
  }
  if (typeof value === "number" && Number.isInteger(value)) {
    writeInt(parts, value);
    return;
  }
  if (typeof value === "string") {
    writeString(parts, Buffer.from(value, "utf8"));
    return;
  }
  if (Array.isArray(value)) {
    if (value.length <= 15) parts.push(Buffer.from([0x90 | value.length]));
    else {
      const head = Buffer.alloc(3);
      head[0] = 0xdc;
      head.writeUInt16BE(value.length, 1);
      parts.push(head);
    }
    for (const item of value) writeValue(parts, item);
    return;
  }
  if (typeof value === "object") {
    const keys = Object.keys(value);
    if (keys.length <= 15) parts.push(Buffer.from([0x80 | keys.length]));
    else {
      const head = Buffer.alloc(3);
      head[0] = 0xde;
      head.writeUInt16BE(keys.length, 1);
      parts.push(head);
    }
    for (const key of keys) {
      writeValue(parts, key);
      writeValue(parts, value[key]);
    }
    return;
  }
  throw new Error("That value cannot go to Neovim.");
}

function writeInt(parts, value) {
  if (value >= 0 && value <= 0x7f) {
    parts.push(Buffer.from([value]));
    return;
  }
  if (value < 0 && value >= -32) {
    parts.push(Buffer.from([0x100 + value]));
    return;
  }
  if (value >= 0 && value <= 0xffff) {
    const buf = Buffer.alloc(3);
    buf[0] = 0xcd;
    buf.writeUInt16BE(value, 1);
    parts.push(buf);
    return;
  }
  if (value >= 0 && value <= 0xffffffff) {
    const buf = Buffer.alloc(5);
    buf[0] = 0xce;
    buf.writeUInt32BE(value >>> 0, 1);
    parts.push(buf);
    return;
  }
  if (value >= -128 && value < 0) {
    const buf = Buffer.alloc(2);
    buf[0] = 0xd0;
    buf.writeInt8(value, 1);
    parts.push(buf);
    return;
  }
  if (value >= -32768 && value < 0) {
    const buf = Buffer.alloc(3);
    buf[0] = 0xd1;
    buf.writeInt16BE(value, 1);
    parts.push(buf);
    return;
  }
  const buf = Buffer.alloc(5);
  buf[0] = 0xd2;
  buf.writeInt32BE(value, 1);
  parts.push(buf);
}

function writeString(parts, raw) {
  if (raw.length <= 31) {
    parts.push(Buffer.concat([Buffer.from([0xa0 | raw.length]), raw]));
    return;
  }
  if (raw.length <= 0xff) {
    parts.push(Buffer.concat([Buffer.from([0xd9, raw.length]), raw]));
    return;
  }
  const head = Buffer.alloc(3);
  head[0] = 0xda;
  head.writeUInt16BE(raw.length, 1);
  parts.push(Buffer.concat([head, raw]));
}

function need(buf, state, size) {
  if (state.i + size > buf.length) throw new ShortRead("short");
}

function readString(buf, state, size) {
  need(buf, state, size);
  const text = buf.toString("utf8", state.i, state.i + size);
  state.i += size;
  return text;
}

function readBytes(buf, state, size) {
  need(buf, state, size);
  const bytes = buf.subarray(state.i, state.i + size);
  state.i += size;
  return bytes;
}

export function decodeMsgpack(buf, offset = 0) {
  const state = { i: offset };
  const value = readValue(buf, state);
  return { value, offset: state.i };
}

function readValue(buf, state) {
  need(buf, state, 1);
  const marker = buf[state.i++];
  if (marker <= 0x7f) return marker;
  if (marker >= 0xe0) return marker - 0x100;
  if ((marker & 0xf0) === 0x80) return readMap(buf, state, marker & 0x0f);
  if ((marker & 0xf0) === 0x90) return readArray(buf, state, marker & 0x0f);
  if ((marker & 0xe0) === 0xa0) return readString(buf, state, marker & 0x1f);
  switch (marker) {
    case 0xc0:
      return null;
    case 0xc2:
      return false;
    case 0xc3:
      return true;
    case 0xcc:
      need(buf, state, 1);
      return buf[state.i++];
    case 0xcd:
      need(buf, state, 2);
      state.i += 2;
      return buf.readUInt16BE(state.i - 2);
    case 0xce:
      need(buf, state, 4);
      state.i += 4;
      return buf.readUInt32BE(state.i - 4);
    case 0xcf:
      need(buf, state, 8);
      state.i += 8;
      return Number(buf.readBigUInt64BE(state.i - 8));
    case 0xd0:
      need(buf, state, 1);
      state.i += 1;
      return buf.readInt8(state.i - 1);
    case 0xd1:
      need(buf, state, 2);
      state.i += 2;
      return buf.readInt16BE(state.i - 2);
    case 0xd2:
      need(buf, state, 4);
      state.i += 4;
      return buf.readInt32BE(state.i - 4);
    case 0xd3:
      need(buf, state, 8);
      state.i += 8;
      return Number(buf.readBigInt64BE(state.i - 8));
    case 0xca:
      need(buf, state, 4);
      state.i += 4;
      return buf.readFloatBE(state.i - 4);
    case 0xcb:
      need(buf, state, 8);
      state.i += 8;
      return buf.readDoubleBE(state.i - 8);
    case 0xd9: {
      need(buf, state, 1);
      return readString(buf, state, buf[state.i++]);
    }
    case 0xda: {
      need(buf, state, 2);
      const size = buf.readUInt16BE(state.i);
      state.i += 2;
      return readString(buf, state, size);
    }
    case 0xdb: {
      need(buf, state, 4);
      const size = buf.readUInt32BE(state.i);
      state.i += 4;
      return readString(buf, state, size);
    }
    case 0xc4: {
      need(buf, state, 1);
      return readBytes(buf, state, buf[state.i++]);
    }
    case 0xc5: {
      need(buf, state, 2);
      const size = buf.readUInt16BE(state.i);
      state.i += 2;
      return readBytes(buf, state, size);
    }
    case 0xc6: {
      need(buf, state, 4);
      const size = buf.readUInt32BE(state.i);
      state.i += 4;
      return readBytes(buf, state, size);
    }
    case 0xdc: {
      need(buf, state, 2);
      const size = buf.readUInt16BE(state.i);
      state.i += 2;
      return readArray(buf, state, size);
    }
    case 0xdd: {
      need(buf, state, 4);
      const size = buf.readUInt32BE(state.i);
      state.i += 4;
      return readArray(buf, state, size);
    }
    case 0xde: {
      need(buf, state, 2);
      const size = buf.readUInt16BE(state.i);
      state.i += 2;
      return readMap(buf, state, size);
    }
    case 0xdf: {
      need(buf, state, 4);
      const size = buf.readUInt32BE(state.i);
      state.i += 4;
      return readMap(buf, state, size);
    }
    case 0xd4:
      return readExt(buf, state, 1);
    case 0xd5:
      return readExt(buf, state, 2);
    case 0xd6:
      return readExt(buf, state, 4);
    case 0xd7:
      return readExt(buf, state, 8);
    case 0xd8:
      return readExt(buf, state, 16);
    case 0xc7: {
      need(buf, state, 1);
      return readExt(buf, state, buf[state.i++]);
    }
    case 0xc8: {
      need(buf, state, 2);
      const size = buf.readUInt16BE(state.i);
      state.i += 2;
      return readExt(buf, state, size);
    }
    case 0xc9: {
      need(buf, state, 4);
      const size = buf.readUInt32BE(state.i);
      state.i += 4;
      return readExt(buf, state, size);
    }
    default:
      throw new Error(`Neovim sent an unknown message byte ${marker}.`);
  }
}

function readArray(buf, state, size) {
  const values = [];
  for (let i = 0; i < size; i++) values.push(readValue(buf, state));
  return values;
}

function readMap(buf, state, size) {
  const values = {};
  for (let i = 0; i < size; i++) {
    const key = readValue(buf, state);
    values[String(key)] = readValue(buf, state);
  }
  return values;
}

function readExt(buf, state, size) {
  need(buf, state, 1 + size);
  const type = buf.readInt8(state.i);
  state.i += 1 + size;
  return { ext: type };
}

/** Prefer the installed nvim config. A missing lazyvim app folder must not win. */
export function nvimLaunchEnv(env = process.env) {
  const next = { ...env };
  const roots = [];
  if (env.LOCALAPPDATA) roots.push(env.LOCALAPPDATA);
  if (env.XDG_CONFIG_HOME) roots.push(env.XDG_CONFIG_HOME);
  const home = env.HOME || env.USERPROFILE || "";
  if (home) roots.push(path.join(home, ".config"));
  for (const root of roots) {
    if (existsSync(path.join(root, "nvim", "init.lua"))) {
      delete next.NVIM_APPNAME;
      return next;
    }
    if (existsSync(path.join(root, "lazyvim", "init.lua"))) {
      next.NVIM_APPNAME = "lazyvim";
      return next;
    }
  }
  return next;
}

function modeName(mode) {
  if (mode === "i" || mode === "ic") return "insert";
  if (mode === "n" || mode === "no") return "normal";
  if (mode === "c" || mode === "cv") return "command";
  if (mode === "v" || mode === "V" || mode === "\x16") return "visual";
  return mode || "normal";
}

function errorText(error) {
  if (Array.isArray(error)) {
    const text = error.find((item) => typeof item === "string");
    return text || "Neovim refused that request.";
  }
  if (error && typeof error === "object" && typeof error.message === "string") {
    return error.message;
  }
  return "Neovim refused that request.";
}

function emptySnapshot() {
  return {
    ok: true,
    running: false,
    embedded: true,
    file: "",
    mode: "",
    lines: [],
    truncated: false,
  };
}

function attach(child, timeoutMs) {
  let buffer = Buffer.alloc(0);
  let seq = 0;
  const pending = new Map();
  let failed = null;

  const fail = (error) => {
    if (failed) return;
    failed = error;
    for (const waiter of pending.values()) waiter.reject(error);
    pending.clear();
  };

  const take = () => {
    if (buffer.length === 0) return;
    try {
      const message = decodeMsgpack(buffer, 0);
      buffer = buffer.subarray(message.offset);
      const value = message.value;
      if (Array.isArray(value) && value[0] === 1) {
        const waiter = pending.get(value[1]);
        if (waiter) {
          pending.delete(value[1]);
          if (value[2] != null) waiter.reject(new Error(errorText(value[2])));
          else waiter.resolve(value[3]);
        }
      }
      take();
    } catch (error) {
      if (error instanceof ShortRead) return;
      fail(error);
    }
  };

  child.stderr.on("data", () => {
    /* Keep the pipe clear. Plugin notes are not the session screen. */
  });
  child.stdout.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    take();
  });
  child.on("error", (error) => {
    if (error && error.code === "ENOENT") fail(new HttpError(503, NVIM_MISSING));
    else fail(error instanceof Error ? error : new Error(String(error)));
  });
  child.on("exit", () => {
    fail(new Error("The Neovim session closed."));
  });

  const request = (method, params, ms = timeoutMs) => {
    if (failed) return Promise.reject(failed);
    const id = ++seq;
    const packet = encodeMsgpack([0, id, method, params]);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error("Neovim did not answer."));
      }, ms);
      pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      child.stdin.write(packet, (error) => {
        if (error) {
          clearTimeout(timer);
          pending.delete(id);
          reject(error);
        }
      });
    });
  };

  return { request, fail };
}

async function snapshotOf(session) {
  if (!session || !session.running) return emptySnapshot();
  let lines = [];
  let mode = "normal";
  try {
    const raw = await session.request("nvim_buf_get_lines", [0, 0, -1, false], CALL_MS);
    lines = Array.isArray(raw) ? raw.map((line) => String(line)) : [];
    const got = await session.request("nvim_get_mode", [], CALL_MS);
    mode = modeName(got && got.mode);
  } catch {
    session.running = false;
    return { ...emptySnapshot(), file: session.file };
  }
  const truncated = lines.length > MAX_LINES;
  return {
    ok: true,
    running: true,
    embedded: true,
    file: session.file,
    mode,
    lines: truncated ? lines.slice(0, MAX_LINES) : lines,
    truncated,
  };
}

export async function openNvimSession(input, deps = {}) {
  const prepared = lessonFileBody(input?.css);
  await closeNvimSession();
  const dir = deps.dir || (await mkdtemp(path.join(tmpdir(), "blkspace-nvim-")));
  const file = path.join(dir, "myyard-look.css");
  await writeFile(file, prepared.css, "utf8");
  const bin = deps.bin || "nvim";
  const args = deps.args || ["--embed", "-n"];
  const child = spawn(bin, args, {
    cwd: dir,
    env: deps.env || nvimLaunchEnv(),
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });
  const io = attach(child, deps.timeoutMs || START_MS);
  const session = {
    child,
    file,
    running: true,
    request: io.request,
  };
  current = session;
  try {
    await io.request(
      "nvim_cmd",
      [{ cmd: "edit", args: [file.replaceAll("\\", "/")] }, {}],
      deps.timeoutMs || START_MS,
    );
  } catch (error) {
    await closeNvimSession();
    if (error instanceof HttpError) throw error;
    const missing = error && error.code === "ENOENT";
    throw new HttpError(503, missing ? NVIM_MISSING : error.message || "Neovim did not answer.");
  }
  return snapshotOf(session);
}

export async function readNvimSession() {
  return snapshotOf(current);
}

export async function inputNvimSession(input) {
  const keys = String(input?.keys ?? "");
  if (!keys) throw new HttpError(400, "Type a key first.");
  if (keys.length > MAX_KEYS) throw new HttpError(400, "That key list is too long.");
  if (!current || !current.running) {
    throw new HttpError(404, "No Neovim session is open.");
  }
  const session = current;
  try {
    // nvim_input only queues keys. feedkeys with "x" runs them before we read.
    await session.request(
      "nvim_exec_lua",
      [
        "local keys = ...\nvim.api.nvim_feedkeys(vim.api.nvim_replace_termcodes(keys, true, false, true), 'nx', false)",
        [keys],
      ],
      CALL_MS,
    );
  } catch (error) {
    session.running = false;
    if (/session closed/i.test(String(error && error.message))) {
      return { ...emptySnapshot(), file: session.file || "" };
    }
    throw new HttpError(503, error.message || "The Neovim session closed.");
  }
  return snapshotOf(session);
}

export async function closeNvimSession() {
  const session = current;
  current = null;
  if (!session) return emptySnapshot();
  session.running = false;
  const child = session.child;
  if (child && child.exitCode === null && !child.killed) {
    try {
      child.stdin.end();
    } catch {
      /* already closed */
    }
    child.kill();
  }
  return { ...emptySnapshot(), file: session.file || "" };
}
