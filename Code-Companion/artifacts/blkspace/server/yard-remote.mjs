/**
 * One JSON document per yard kind in Turso.
 * When Turso is unset this throws 503 and the caller keeps the yard file.
 * A second laptop with the same database reads the document the first laptop wrote.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { HttpError } from "./http.mjs";

function arg(value) {
  if (value === null || value === undefined) return { type: "null" };
  if (typeof value === "number") {
    return Number.isInteger(value)
      ? { type: "integer", value: String(value) }
      : { type: "float", value: String(value) };
  }
  return { type: "text", value: String(value) };
}

export function createYardRemote(env = {}) {
  const base = (env.TURSO_DATABASE_URL || "")
    .trim()
    .replace(/^libsql:\/\//, "https://")
    .replace(/\/$/, "");
  const token = (env.TURSO_AUTH_TOKEN || "").trim();
  let ready;

  async function query(sql, args = []) {
    if (!base || !token) {
      throw new HttpError(503, "Shared yard storage is not configured.");
    }
    const res = await fetch(`${base}/v2/pipeline`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        requests: [
          { type: "execute", stmt: { sql, args: args.map(arg) } },
          { type: "close" },
        ],
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const payload = await res.json().catch(() => null);
    const entry = payload?.results?.[0];
    if (!res.ok || entry?.type !== "ok" || entry.response?.type !== "execute") {
      throw new HttpError(
        502,
        "Shared yard storage could not complete the request. Please retry.",
      );
    }
    const result = entry.response.result;
    return (result.rows || []).map((row) =>
      Object.fromEntries(
        result.cols.map((col, i) => [col.name, row[i]?.value ?? null]),
      ),
    );
  }

  async function ensure() {
    if (!ready) {
      ready = query(`CREATE TABLE IF NOT EXISTS yard_docs (
        kind TEXT NOT NULL,
        doc_key TEXT NOT NULL,
        body TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (kind, doc_key)
      )`);
    }
    await ready;
  }

  return {
    async read(kind) {
      await ensure();
      const rows = await query(
        "SELECT body FROM yard_docs WHERE kind = ? AND doc_key = ?",
        [kind, "file"],
      );
      const body = rows[0]?.body;
      return typeof body === "string" ? body : "";
    },
    async write(kind, body) {
      await ensure();
      await query(
        `INSERT INTO yard_docs (kind, doc_key, body, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(kind, doc_key) DO UPDATE SET
           body = excluded.body,
           updated_at = excluded.updated_at`,
        [kind, "file", body, new Date().toISOString()],
      );
    },
  };
}

/**
 * Run the existing file store against the Turso document.
 * A missing database falls through to the long-lived yard file.
 */
export async function withYardDoc(remote, kind, factory, fallback, run) {
  try {
    const raw = await remote.read(kind);
    const dir = mkdtempSync(path.join(tmpdir(), "yard-doc-"));
    const file = path.join(dir, "doc.json");
    if (raw) writeFileSync(file, raw);
    try {
      const store = factory({ file });
      const result = run(store);
      let next = "";
      try {
        next = readFileSync(file, "utf8");
      } catch {
        next = "";
      }
      if (next !== raw) await remote.write(kind, next);
      if (result && typeof result === "object") {
        return { ...result, storage: "turso" };
      }
      return result;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  } catch (err) {
    if (err instanceof HttpError && err.status === 503) return run(fallback);
    throw err;
  }
}
