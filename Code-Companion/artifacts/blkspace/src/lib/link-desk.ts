import { hostedGet, hostedPost } from "@/lib/hosted-api";

export interface LinkFile {
  name: string;
  bytes: number | null;
  kind: "file" | "dir";
  at: string;
}

export interface LinkAddress {
  address: string;
  name: string;
}

export interface LinkStatus {
  ok: boolean;
  addresses: LinkAddress[];
  rns: {
    running: boolean;
    listening: boolean;
    port: number;
    dest: string | null;
    inbox: string;
    owned: boolean;
    detail: string;
    files: LinkFile[];
  };
  sendme: {
    running: boolean;
    inbox: string;
    detail: string;
    log: string[];
    files: LinkFile[];
  };
}

async function read<T>(res: Response, fallback: string): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || body.ok === false) {
    throw new Error(body.error || fallback);
  }
  return body as T;
}

export async function getLinkStatus(): Promise<LinkStatus> {
  return read(await hostedGet("/api/weixnet/link"), "Could not read this laptop.");
}

export async function startLinkRns(): Promise<{ ok: boolean; dest?: string | null; already?: boolean }> {
  return read(await hostedPost("/api/weixnet/link/rns", {}), "Reticulum did not start.");
}

export async function stopLinkRns(): Promise<{ ok: boolean; stopped: boolean }> {
  return read(await hostedPost("/api/weixnet/link/rns/stop", {}), "Reticulum did not stop.");
}

export async function startLinkSendme(): Promise<{ ok: boolean; inbox?: string; already?: boolean }> {
  return read(await hostedPost("/api/weixnet/link/sendme", {}), "The Sendme receiver did not open.");
}

export async function stopLinkSendme(): Promise<{ ok: boolean; stopped: boolean }> {
  return read(await hostedPost("/api/weixnet/link/sendme/stop", {}), "The Sendme receiver did not close.");
}
