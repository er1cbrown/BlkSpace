import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "@/lib/tauri-api";

/** Optional Reticulum (RNS) Route B — bundled native rns/rnsd, never required on Tier 0. */
export interface ReticulumStatus {
  ok: boolean;
  available: boolean;
  reason: string;
  detail: string;
  rnsd?: string | null;
  rns?: string | null;
  bundled?: boolean;
  lxmf?: boolean;
  rnode?: boolean;
  pythonSidecar?: boolean;
  spoolDir?: string;
  keysDir?: string;
  install?: string | null;
  /** Queued lines still on this laptop. */
  spoolRecords?: number;
  /** Lines removed from the spool. Stays 0 until a receipt takes one off. */
  spoolDrained?: number;
  spoolBytes?: number;
  spoolMaxBytes?: number;
}

export const SPOOL_MAX_BYTES = 256 * 1024;

/** One line for the panel. Counts come from the desktop status probe. */
export function spoolQueueLine(status: {
  spoolRecords?: number;
  spoolDrained?: number;
  spoolBytes?: number;
  spoolMaxBytes?: number;
}): string {
  const records = status.spoolRecords ?? 0;
  const drained = status.spoolDrained ?? 0;
  const bytes = status.spoolBytes ?? 0;
  const maxBytes = status.spoolMaxBytes ?? SPOOL_MAX_BYTES;
  return `${records} spooled · ${drained} drained · ${bytes} / ${maxBytes} bytes`;
}

export const RNS_INSTALL_HINT =
  "Full: drop native rnsd/rns next to the app (or set BLKSPACE_RNSD). Do not pip install rns.";

export const RNS_POLICY = {
  pythonSidecar: false,
  lxmfIdentityStore: false,
  rnodeSerialBle: false,
  destHashesNextToNostrKeys: false,
} as const;

export async function getReticulumStatus(): Promise<ReticulumStatus> {
  if (!isTauri()) {
    return {
      ok: true,
      available: false,
      reason: "web_only",
      detail:
        "RNS is desktop Full only. Bundled native rnsd — no Python sidecar, no LXMF store, no RNode.",
      bundled: false,
      lxmf: false,
      rnode: false,
      pythonSidecar: false,
      install: RNS_INSTALL_HINT,
      spoolRecords: 0,
      spoolDrained: 0,
      spoolBytes: 0,
      spoolMaxBytes: SPOOL_MAX_BYTES,
    };
  }
  return invoke<ReticulumStatus>("reticulum_status");
}

export async function reticulumAnnounceYard(
  yard: string,
  handle: string,
): Promise<unknown> {
  return invoke("reticulum_announce_yard", { yard, handle });
}

export async function sendRoomNote(text: string, dest: string): Promise<{
  ok: boolean;
  dest?: string;
  bytes?: number;
  error?: string;
}> {
  const { hostedPost } = await import("@/lib/hosted-api");
  const res = await hostedPost("/api/weixnet/room", { text, dest });
  const body = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    dest?: string;
    bytes?: number;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(body.error || "The other machine did not take the note.");
  }
  return { ok: true, dest: body.dest, bytes: body.bytes };
}

export async function reticulumSendYardNote(
  yard: string,
  handle: string,
  text: string,
): Promise<unknown> {
  return invoke("reticulum_send_yard_note", { yard, handle, text });
}

/* ------------------------------------------------------------------ *
 * NomadNet lane (opt-in). Real NomadNet/LXMF, separate from the native
 * rnsd route. The identity lives in the BlkSpace app-data folder, never
 * beside Nostr keys, and nothing here runs until a user starts it.
 * ------------------------------------------------------------------ */

export interface NomadnetFile {
  name: string;
  bytes: number;
  at: string;
}

export interface NomadnetStatus {
  ok: boolean;
  available: boolean;
  detail: string;
  python: boolean;
  root: string;
  inbox: string;
  address: string | null;
  receiving: boolean;
  lastExit?: string;
  files: NomadnetFile[];
}

export const NOMADNET_POLICY = {
  optIn: true,
  identity: "app-data/nomadnet (never beside Nostr keys)",
  transport: "Reticulum, TCP/AutoInterface only",
  serves: "LXMF file attachments and NomadNet node file links",
} as const;

async function nomadnetJson<T>(res: Response, fallback: string): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || body.ok === false) {
    throw new Error(body.error || fallback);
  }
  return body as T;
}

export async function getNomadnetStatus(): Promise<NomadnetStatus> {
  const { hostedGet } = await import("@/lib/hosted-api");
  return nomadnetJson<NomadnetStatus>(
    await hostedGet("/api/weixnet/nomadnet"),
    "Could not read the NomadNet lane.",
  );
}

export async function startNomadnetInbox(): Promise<{ ok: boolean; address: string }> {
  const { hostedPost } = await import("@/lib/hosted-api");
  return nomadnetJson(
    await hostedPost("/api/weixnet/nomadnet/serve", {}),
    "The NomadNet inbox did not open.",
  );
}

export async function stopNomadnetInbox(): Promise<{ ok: boolean; stopped: boolean }> {
  const { hostedPost } = await import("@/lib/hosted-api");
  return nomadnetJson(
    await hostedPost("/api/weixnet/nomadnet/stop", {}),
    "The NomadNet inbox did not close.",
  );
}

export async function browseNomadnetNode(
  node: string,
): Promise<{ ok: boolean; node: string; files: string[] }> {
  const { hostedPost } = await import("@/lib/hosted-api");
  return nomadnetJson(
    await hostedPost("/api/weixnet/nomadnet/browse", { node }),
    "That node did not answer.",
  );
}

export async function fetchNomadnetFile(
  node: string,
  file: string,
): Promise<{ ok: boolean; name: string; bytes: number; inbox: string }> {
  const { hostedPost } = await import("@/lib/hosted-api");
  return nomadnetJson(
    await hostedPost("/api/weixnet/nomadnet/fetch", { node, file }),
    "That file did not arrive.",
  );
}
