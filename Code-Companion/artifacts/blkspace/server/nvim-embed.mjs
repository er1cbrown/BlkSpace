/**
 * One embedded Neovim for this machine.
 * `nvim --embed` has no window. The page is the screen: it reads the buffer
 * and sends keys on the msgpack pipe. Look is CSS. Python, R, TeX, Rust, and TypeScript are cells.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lessonFileBody } from "./weixnet.mjs";
import { HttpError } from "./http.mjs";

const MAX_KEYS = 2000;
const MAX_LINES = 200;
const MAX_CELL = 8_000;
const START_MS = 25_000;
const CALL_MS = 8_000;
const RUN_MS = 15_000;
const RUST_RUN_MS = 45_000;
export const PYTHON_FILE_NAME = "myyard-cell.py";
export const R_FILE_NAME = "myyard-cell.R";
export const TEX_FILE_NAME = "myyard-cell.tex";
export const RUST_FILE_NAME = "myyard-cell.rs";
export const TSX_FILE_NAME = "myyard-cell.tsx";
export const PYTHON_STARTER = `# BlkSpace cell. Run uses Space pr (miniconda).
print("hello")
`;
export const R_STARTER = `# BlkSpace cell. Run uses Rscript.
print("hello")
`;
export const TEX_STARTER = `\\documentclass{article}
\\begin{document}
hello
\\end{document}
`;
export const RUST_STARTER = `// BlkSpace cell. Run uses rustc.
fn main() {
    println!("hello");
}
`;
export const TSX_STARTER = `// BlkSpace cell. Run uses bun and React.
import { renderToStaticMarkup } from "react-dom/server";

export function Hello() {
  return <p>hello</p>;
}

console.log(renderToStaticMarkup(<Hello />));
`;
const CELL_FILES = {
  css: "myyard-look.css",
  python: PYTHON_FILE_NAME,
  r: R_FILE_NAME,
  tex: TEX_FILE_NAME,
  rust: RUST_FILE_NAME,
  tsx: TSX_FILE_NAME,
};
const CELL_STARTERS = {
  python: PYTHON_STARTER,
  r: R_STARTER,
  tex: TEX_STARTER,
  rust: RUST_STARTER,
  tsx: TSX_STARTER,
};
const CELL_NAMES = {
  python: "Python",
  r: "R",
  tex: "TeX",
  rust: "Rust",
  tsx: "TypeScript",
};
const PYTHON_PHI = [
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
    view: "",
    file: "",
    pythonFile: "",
    mode: "",
    lines: [],
    output: [],
    truncated: false,
  };
}

export function cellBody(kind, raw) {
  const starter = CELL_STARTERS[kind];
  if (!starter) throw new HttpError(400, "Choose Python, R, TeX, Rust, or TypeScript.");
  const name = CELL_NAMES[kind] || "cell";
  if (raw != null && typeof raw !== "string") {
    throw new HttpError(400, `The ${name} buffer is text.`);
  }
  const source = typeof raw === "string" && raw.trim() ? raw : starter;
  if (source.length > MAX_CELL) {
    throw new HttpError(400, "That cell is too long.");
  }
  const lower = source.toLowerCase();
  if (PYTHON_PHI.some((hit) => lower.includes(hit))) {
    throw new HttpError(
      400,
      "Message blocked: looks like clinical or patient information. Use the hospital system.",
    );
  }
  return source.endsWith("\n") ? source : `${source}\n`;
}

export function pythonFileBody(raw) {
  return cellBody("python", raw);
}

const RUN_LUA = `
local kind = ...
vim.cmd("stopinsert")
local file = vim.fn.expand("%:p")
local function ends(suf)
  return file:sub(-#suf) == suf
end
local function launch(cmd)
  vim.cmd("split | terminal " .. cmd)
end
vim.cmd("write")
if kind == "python" then
  if not ends(".py") then error("Open the Python buffer before Run.") end
  local ran = false
  local ok, map = pcall(vim.fn.maparg, "<leader>pr", "n", false, true)
  if ok and type(map) == "table" and type(map.callback) == "function" then
    ran = pcall(map.callback)
  end
  if not ran then
    local py = vim.g.hw_python
    if type(py) ~= "string" or py == "" or vim.fn.executable(py) ~= 1 then
      local home = vim.fn.expand("~")
      py = home .. "/miniconda3/python.exe"
      if vim.fn.executable(py) ~= 1 then
        py = home .. "/miniconda3/bin/python"
      end
    end
    launch(vim.fn.shellescape(py) .. " " .. vim.fn.shellescape(file))
  end
elseif kind == "r" then
  if not ends(".R") then error("Open the R buffer before Run.") end
  if vim.fn.executable("Rscript") ~= 1 then
    error("R is not on this machine, so this cell cannot run here.")
  end
  launch(vim.fn.shellescape("Rscript") .. " " .. vim.fn.shellescape(file))
elseif kind == "tex" then
  if not ends(".tex") then error("Open the TeX buffer before Run.") end
  if vim.fn.executable("tectonic") ~= 1 then
    error("Tectonic is not on this machine, so this note cannot compile here.")
  end
  launch(vim.fn.shellescape("tectonic") .. " " .. vim.fn.shellescape(file))
elseif kind == "rust" then
  if not ends(".rs") then error("Open the Rust buffer before Run.") end
  if vim.fn.executable("rustc") ~= 1 then
    error("Rust is not on this machine, so this cell cannot compile here.")
  end
  local suffix = vim.fn.has("win32") == 1 and ".exe" or ""
  local out = file:gsub("%.rs$", suffix)
  local function finish()
    local buf = vim.api.nvim_get_current_buf()
    if vim.bo[buf].buftype ~= "terminal" then
      error("Run did not start Rust.")
    end
    local job = vim.b[buf].terminal_job_id
    if job then
      vim.wait(20000, function()
        return vim.fn.jobwait({ job }, 0)[1] ~= -1
      end)
    end
    local lines = vim.api.nvim_buf_get_lines(buf, 0, -1, false)
    pcall(vim.cmd, "wincmd p")
    return lines
  end
  launch(vim.fn.shellescape("rustc") .. " " .. vim.fn.shellescape(file) .. " -o " .. vim.fn.shellescape(out))
  local compiled = finish()
  if vim.fn.filereadable(out) ~= 1 then
    return compiled
  end
  launch(vim.fn.shellescape(out))
  return finish()
elseif kind == "tsx" then
  if not ends(".tsx") then error("Open the TypeScript buffer before Run.") end
  if vim.fn.executable("bun") ~= 1 then
    error("Bun is not on this machine, so this cell cannot run here.")
  end
  launch(vim.fn.shellescape("bun") .. " " .. vim.fn.shellescape(file))
else
  error("Choose Python, R, TeX, Rust, or TypeScript to run.")
end
local buf = vim.api.nvim_get_current_buf()
if vim.bo[buf].buftype ~= "terminal" then
  if kind == "r" then error("Run did not start R.") end
  if kind == "tex" then error("Run did not start TeX.") end
  if kind == "rust" then error("Run did not start Rust.") end
  if kind == "tsx" then error("Run did not start TypeScript.") end
  error("Run did not start Python.")
end
local job = vim.b[buf].terminal_job_id
if job then
  vim.wait(8000, function()
    return vim.fn.jobwait({ job }, 0)[1] ~= -1
  end)
end
local lines = vim.api.nvim_buf_get_lines(buf, 0, -1, false)
pcall(vim.cmd, "wincmd p")
return lines
`;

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

  const send = (method, params, ms = timeoutMs) => {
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

  let chain = Promise.resolve();
  const request = (method, params, ms = timeoutMs) => {
    const run = chain.then(() => send(method, params, ms));
    chain = run.then(
      () => {},
      () => {},
    );
    return run;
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
  const output = Array.isArray(session.output) ? session.output : [];
  return {
    ok: true,
    running: true,
    embedded: true,
    view: session.view || "css",
    file: (session.files && session.files[session.view]) || session.file,
    pythonFile: session.pythonFile || "",
    mode,
    lines: truncated ? lines.slice(0, MAX_LINES) : lines,
    output: output.length > MAX_LINES ? output.slice(0, MAX_LINES) : output,
    truncated,
  };
}

function slash(file) {
  return String(file).replaceAll("\\", "/");
}

/** `vim.fn.executable` walks every PATH entry on a miss and can sit for seconds. */
function commandOnPath(name) {
  const finder = process.platform === "win32" ? "where.exe" : "which";
  const found = spawnSync(finder, [name], { windowsHide: true, timeout: 4000 });
  return found.status === 0;
}

/** The cell file lives in a temp dir. Point it at the yard's React install. */
function yardNodeModules() {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    const modules = path.join(dir, "node_modules");
    const react = path.join(modules, "react", "package.json");
    const reactDom = path.join(modules, "react-dom", "package.json");
    if (existsSync(react) && existsSync(reactDom)) return modules;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return "";
}

async function linkYardModules(dir) {
  const modules = yardNodeModules();
  const link = path.join(dir, "node_modules");
  if (!modules || existsSync(link)) return;
  const type = process.platform === "win32" ? "junction" : "dir";
  try {
    await symlink(modules, link, type);
  } catch {
    /* Run shows the missing package if the link cannot be made. */
  }
}

async function editFile(session, file, ms) {
  await session.request("nvim_cmd", [{ cmd: "edit", args: [slash(file)] }, {}], ms);
}

export async function openNvimSession(input, deps = {}) {
  const prepared = lessonFileBody(input?.css);
  const cells = {
    python: cellBody("python", input?.python),
    r: cellBody("r", input?.r),
    tex: cellBody("tex", input?.tex),
    rust: cellBody("rust", input?.rust),
    tsx: cellBody("tsx", input?.tsx),
  };
  await closeNvimSession();
  const dir = deps.dir || (await mkdtemp(path.join(tmpdir(), "blkspace-nvim-")));
  const file = path.join(dir, CELL_FILES.css);
  const files = { css: file };
  await writeFile(file, prepared.css, "utf8");
  for (const kind of ["python", "r", "tex", "rust", "tsx"]) {
    files[kind] = path.join(dir, CELL_FILES[kind]);
    await writeFile(files[kind], cells[kind], "utf8");
  }
  await linkYardModules(dir);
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
    files,
    pythonFile: files.python,
    view: "css",
    output: [],
    running: true,
    request: io.request,
  };
  current = session;
  try {
    await editFile(session, file, deps.timeoutMs || START_MS);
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

export async function showNvimBuffer(input) {
  const kind = ["css", "python", "r", "tex", "rust", "tsx"].includes(input?.kind) ? input.kind : "";
  if (!kind) throw new HttpError(400, "Choose Look, Python, R, TeX, Rust, or TypeScript.");
  if (!current || !current.running) throw new HttpError(404, "No Neovim session is open.");
  const file = current.files?.[kind];
  try {
    await editFile(current, file, CALL_MS);
  } catch (error) {
    current.running = false;
    throw new HttpError(503, error.message || "The Neovim session closed.");
  }
  current.view = kind;
  return snapshotOf(current);
}

export async function runNvimPython(input) {
  if (!current || !current.running) throw new HttpError(404, "No Neovim session is open.");
  const kind = input?.kind || current.view;
  if (kind === "css") {
    throw new HttpError(400, "The look file is CSS. Choose Python, R, TeX, Rust, or TypeScript to run.");
  }
  if (!["python", "r", "tex", "rust", "tsx"].includes(kind)) {
    throw new HttpError(400, "Choose Python, R, TeX, Rust, or TypeScript to run.");
  }
  if (current.view !== kind) await showNvimBuffer({ kind });
  if (kind === "r" && !commandOnPath("Rscript")) {
    throw new HttpError(400, "R is not on this machine, so this cell cannot run here.");
  }
  if (kind === "tex" && !commandOnPath("tectonic")) {
    throw new HttpError(400, "Tectonic is not on this machine, so this note cannot compile here.");
  }
  if (kind === "rust" && !commandOnPath("rustc")) {
    throw new HttpError(400, "Rust is not on this machine, so this cell cannot compile here.");
  }
  if (kind === "tsx" && !commandOnPath("bun")) {
    throw new HttpError(400, "Bun is not on this machine, so this cell cannot run here.");
  }
  let raw;
  try {
    const runMs = kind === "rust" ? RUST_RUN_MS : RUN_MS;
    raw = await current.request("nvim_exec_lua", [RUN_LUA, [kind]], runMs);
  } catch (error) {
    if (/session closed/i.test(String(error && error.message))) {
      current.running = false;
      return { ...emptySnapshot(), file: current.file || "", pythonFile: current.pythonFile || "" };
    }
    throw new HttpError(400, error.message || "Run did not start.");
  }
  const output = (Array.isArray(raw) ? raw : [String(raw ?? "")])
    .map((line) => String(line))
    .filter((line, index, all) => line.length > 0 || index < all.length - 1);
  current.output = output;
  current.view = kind;
  const snap = await snapshotOf(current);
  return { ...snap, output };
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
