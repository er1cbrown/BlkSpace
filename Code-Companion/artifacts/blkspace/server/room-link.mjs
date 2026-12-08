/**
 * One note across the room link. This does not start rnsd.
 * The other machine must already be listening. The note never sits beside keys.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { HttpError } from "./http.mjs";

const DEST_RE = /^[0-9a-f]{32}$/;
const MAX_NOTE = 500;
const PHI = [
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

export function noteBody(raw) {
  if (typeof raw !== "string" || !raw.trim()) {
    throw new HttpError(400, "Write a short note.");
  }
  const text = raw.trim();
  if (text.length > MAX_NOTE) throw new HttpError(400, "That note is too long.");
  const lower = text.toLowerCase();
  if (PHI.some((hit) => lower.includes(hit))) {
    throw new HttpError(
      400,
      "Message blocked: looks like clinical or patient information. Use the hospital system.",
    );
  }
  return text.endsWith("\n") ? text : `${text}\n`;
}

export function destOf(raw) {
  const dest = String(raw || "").trim().toLowerCase();
  if (!DEST_RE.test(dest)) {
    throw new HttpError(400, "Paste the other machine's destination hash.");
  }
  return dest;
}

function assertAwayFromKeys(dir) {
  const parts = path.resolve(dir).split(path.sep).map((part) => part.toLowerCase());
  if (parts.includes("keys")) {
    throw new HttpError(400, "That folder is for keys. The note stays out of it.");
  }
}

function onPath(name) {
  const finder = process.platform === "win32" ? "where.exe" : "which";
  const found = spawnSync(finder, [name], { windowsHide: true, timeout: 4000 });
  return found.status === 0;
}

function defaultConfigDir() {
  return path.join(homedir(), ".local", "share", "reticulum", "yard-a");
}

function defaultOutDir() {
  return path.join(homedir(), ".local", "share", "blkspace", "room-notes");
}

function runRncp({ configDir, file, dest, timeoutMs }) {
  return new Promise((resolve) => {
    const child = spawn("rncp", ["--config", configDir, file, dest], { windowsHide: true });
    const timer = setTimeout(() => {
      child.kill();
      resolve({ code: 1, error: "The other machine did not take the note." });
    }, timeoutMs);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({
        code: code ?? 1,
        error: code === 0 ? "" : "The other machine did not take the note.",
      });
    });
    child.on("error", () => {
      clearTimeout(timer);
      resolve({ code: 1, error: "Reticulum is not on this machine, so this note stays here." });
    });
  });
}

export async function sendRoomNote(input, deps = {}) {
  const text = noteBody(input?.text);
  const dest = destOf(input?.dest);
  const ready = deps.commandOnPath || onPath;
  if (!ready("rnsd") || !ready("rncp")) {
    throw new HttpError(503, "Reticulum is not on this machine, so this note stays here.");
  }
  const configDir = deps.configDir || defaultConfigDir();
  const outDir = deps.outDir || defaultOutDir();
  assertAwayFromKeys(configDir);
  assertAwayFromKeys(outDir);
  if (!existsSync(path.join(configDir, "config"))) {
    throw new HttpError(
      503,
      "Reticulum has no room config on this machine, so this note stays here.",
    );
  }
  await mkdir(outDir, { recursive: true });
  const file = path.join(outDir, `note-${Date.now()}.txt`);
  await writeFile(file, text, "utf8");
  const run = deps.run || runRncp;
  const result = await run({ configDir, file, dest, timeoutMs: deps.timeoutMs || 30_000 });
  if (!result || result.code !== 0) {
    throw new HttpError(502, result?.error || "The other machine did not take the note.");
  }
  const receipt = {
    at: new Date().toISOString(),
    dest,
    bytes: Buffer.byteLength(text),
  };
  await appendFile(path.join(outDir, "receipts.jsonl"), `${JSON.stringify(receipt)}\n`, "utf8");
  return { ok: true, dest, bytes: receipt.bytes };
}
