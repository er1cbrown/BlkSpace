/**
 * Yard map object on the existing topology.
 * The pin list stays on this house. Sendme and Reticulum only carry that
 * same file. They are not a second map.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { HttpError } from "./http.mjs";

const DEST_RE = /^[0-9a-f]{32}$/;
const FILE_NAME = "yard-map.json";

export function mapDocument(reports) {
  return {
    object: "blkspace.yard-map",
    tags: ["t:blkspace", "t:hbcu-intranet", "t:hbcu-town:yard"],
    reports: Array.isArray(reports) ? reports : [],
  };
}

function onPath(name) {
  const finder = process.platform === "win32" ? "where.exe" : "which";
  const found = spawnSync(finder, [name], { windowsHide: true, timeout: 4000 });
  return found.status === 0;
}

function defaultDir() {
  return path.join(homedir(), ".local", "share", "blkspace", "yard-map");
}

function configDir() {
  return (
    process.env.BLKSPACE_RNS_CONFIG ||
    path.join(homedir(), ".local", "share", "reticulum", "yard-a")
  );
}

function ticketFrom(output) {
  const match = String(output || "").match(/sendme receive (\S+)/);
  return match ? match[1] : "";
}

function runSendme(dir) {
  return new Promise((resolve) => {
    const child = spawn(
      "sendme",
      ["send", "--jobs", "1", "--no-progress", FILE_NAME],
      { cwd: dir, windowsHide: true },
    );
    let out = "";
    const timer = setTimeout(() => {
      resolve({ output: out });
    }, 15000);
    child.stdout.on("data", (buf) => {
      out += buf.toString();
      if (ticketFrom(out)) {
        clearTimeout(timer);
        resolve({ output: out, pid: child.pid });
      }
    });
    child.stderr.on("data", (buf) => {
      out += buf.toString();
    });
    child.on("error", () => {
      clearTimeout(timer);
      resolve({ missing: true, output: out });
    });
    child.on("exit", () => {
      clearTimeout(timer);
      resolve({ output: out, pid: child.pid });
    });
  });
}

function runRncp(file, dest) {
  return new Promise((resolve) => {
    const child = spawn(
      "rncp",
      ["--config", configDir(), file, dest],
      { windowsHide: true },
    );
    const timer = setTimeout(() => {
      child.kill();
      resolve({ code: 1 });
    }, 30000);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1 });
    });
    child.on("error", () => {
      clearTimeout(timer);
      resolve({ code: 1, missing: true });
    });
  });
}

export async function readMapDir(dir) {
  if (!dir || !existsSync(dir)) return [];
  let names = [];
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  const reports = [];
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    try {
      const parsed = JSON.parse(readFileSync(path.join(dir, name), "utf8"));
      const rows = Array.isArray(parsed?.reports) ? parsed.reports : [];
      reports.push(...rows);
    } catch {
      /* skip a torn file */
    }
  }
  return reports;
}

export function createMapPaths(deps = {}) {
  const dir = deps.dir || defaultDir();
  const ready = deps.commandOnPath || onPath;
  const hasConfig =
    deps.configExists ||
    (() => existsSync(path.join(configDir(), "config")));

  async function writeDoc(reports) {
    await mkdir(dir, { recursive: true });
    const file = path.join(dir, FILE_NAME);
    await writeFile(file, JSON.stringify(mapDocument(reports), null, 2));
    return file;
  }

  return {
    dir,
    status() {
      const sendme = ready("sendme");
      const rns = ready("rncp") && ready("rnsd") && hasConfig();
      return {
        ok: true,
        object: "blkspace.yard-map",
        route: "A",
        lanes: {
          local: true,
          sendme,
          rns,
        },
      };
    },
    async publish(reports, input = {}) {
      const lane = String(input.lane || "");
      const file = await writeDoc(reports);
      if (lane === "sendme") {
        if (!ready("sendme")) {
          throw new HttpError(503, "Sendme is not on this machine. The map stays here.");
        }
        const run = deps.share
          ? await deps.share(dir)
          : await runSendme(dir);
        if (run?.missing) {
          throw new HttpError(503, "Sendme is not on this machine. The map stays here.");
        }
        const ticket = ticketFrom(run?.output);
        if (!ticket) throw new HttpError(502, "Sendme did not print a ticket. The map stays here.");
        return { ok: true, lane: "sendme", ticket, file: FILE_NAME };
      }
      if (lane === "rns") {
        const dest = String(input.dest || "").trim().toLowerCase();
        if (!DEST_RE.test(dest)) {
          throw new HttpError(400, "Paste the other machine's destination hash.");
        }
        if (!ready("rncp") || !ready("rnsd") || !hasConfig()) {
          throw new HttpError(503, "Reticulum is not ready. The map stays here.");
        }
        const run = deps.sendRns
          ? await deps.sendRns(file, dest)
          : await runRncp(file, dest);
        if (!run || run.code !== 0) {
          throw new HttpError(502, "The other machine did not take the map. It stays here.");
        }
        return { ok: true, lane: "rns", dest };
      }
      throw new HttpError(400, "Pick sendme or rns.");
    },
  };
}
