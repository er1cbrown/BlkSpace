import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  getLinkStatus,
  startLinkRns,
  startLinkSendme,
  stopLinkRns,
  stopLinkSendme,
  type LinkFile,
  type LinkStatus,
} from "@/lib/link-desk";
import { Radio, Ticket } from "lucide-react";

function sizeLine(bytes: number | null, kind: LinkFile["kind"]): string {
  if (kind === "dir" || bytes == null) return "folder";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function FileList({ files, empty }: { files: LinkFile[]; empty: string }) {
  if (files.length === 0) return <p className="text-[11px] text-muted-foreground">{empty}</p>;
  return (
    <ul className="space-y-0.5 text-[11px] text-muted-foreground">
      {files.map((file) => (
        <li key={file.name} className="flex justify-between gap-2">
          <span className="font-mono break-all">{file.name}</span>
          <span className="shrink-0">{sizeLine(file.bytes, file.kind)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Boots the Reticulum node and the Sendme clipboard receiver on this laptop. */
export function LinkDeskCard() {
  const [status, setStatus] = useState<LinkStatus | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      setStatus(await getLinkStatus());
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Could not read this laptop.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!status?.rns.listening && !status?.sendme.running) return;
    const id = window.setInterval(() => {
      void load();
    }, 5000);
    return () => window.clearInterval(id);
  }, [status?.rns.listening, status?.sendme.running, load]);

  async function run(label: string, action: () => Promise<unknown>, done: string) {
    setBusy(label);
    setNote("");
    try {
      await action();
      setNote(done);
      setStatus(await getLinkStatus());
    } catch (error) {
      setNote(error instanceof Error ? error.message : "That did not start.");
    } finally {
      setBusy("");
    }
  }

  async function copyDest() {
    const dest = status?.rns.dest;
    if (!dest) return;
    try {
      await navigator.clipboard.writeText(dest);
      setNote("Destination copied.");
    } catch {
      setNote("Could not copy the destination.");
    }
  }

  const rnsOn = Boolean(status?.rns.listening);
  const sendmeOn = Boolean(status?.sendme.running);

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">This laptop</CardTitle>
        <CardDescription>
          Sendme takes a blob ticket from the clipboard. Reticulum takes a file sent to this destination on the same Wi-Fi.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-cyan-500" />
            <span className="font-medium">Reticulum</span>
            <Badge variant={rnsOn ? "default" : "outline"}>{rnsOn ? "listening" : "off"}</Badge>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {status?.rns.detail || "Checking the Reticulum node…"}
          </p>
          {status?.addresses?.length ? (
            <p className="font-mono text-[11px] text-muted-foreground break-all">
              {status.addresses.map((row) => `${row.address} (${row.name})`).join(" · ")}
              {rnsOn ? ` · TCP ${status.rns.port}` : ""}
            </p>
          ) : null}
          {status?.rns.dest ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-mono text-[11px] break-all text-muted-foreground">{status.rns.dest}</p>
              <Button type="button" size="sm" variant="ghost" onClick={() => void copyDest()}>
                Copy destination
              </Button>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={busy !== ""}
              onClick={() =>
                void run("rns", startLinkRns, "Reticulum is up. Give the other machine the destination.")
              }
            >
              {busy === "rns" ? "Starting…" : rnsOn ? "Reticulum is on" : "Boot Reticulum"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy !== "" || !status?.rns.owned}
              onClick={() => void run("rns-stop", stopLinkRns, "Reticulum stopped.")}
            >
              Stop
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Inbox <span className="font-mono">{status?.rns.inbox || "…"}</span>
          </p>
          <FileList files={status?.rns.files ?? []} empty="No Reticulum files yet." />
        </div>

        <div className="border-t pt-3 space-y-2">
          <div className="flex items-center gap-2">
            <Ticket className="w-4 h-4 text-emerald-500" />
            <span className="font-medium">Sendme</span>
            <Badge variant={sendmeOn ? "default" : "outline"}>{sendmeOn ? "watching" : "off"}</Badge>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {status?.sendme.detail || "Checking the Sendme receiver…"} A ticket that is already on the clipboard when the receiver opens is left alone.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={busy !== ""}
              onClick={() =>
                void run("sendme", startLinkSendme, "Sendme is watching the clipboard. Copy a blob ticket now.")
              }
            >
              {busy === "sendme" ? "Opening…" : sendmeOn ? "Sendme is watching" : "Open Sendme receiver"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy !== "" || !sendmeOn}
              onClick={() => void run("sendme-stop", stopLinkSendme, "Sendme receiver closed.")}
            >
              Stop
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Saves into <span className="font-mono">{status?.sendme.inbox || "…"}</span>
          </p>
          {status?.sendme.log?.length ? (
            <ul className="space-y-0.5 text-[11px] text-muted-foreground">
              {status.sendme.log.map((line, index) => (
                <li key={`${index}-${line}`} className="font-mono break-all">
                  {line}
                </li>
              ))}
            </ul>
          ) : null}
          <FileList files={status?.sendme.files ?? []} empty="No Sendme files yet." />
        </div>
        {note ? <p className="text-[11px] text-muted-foreground">{note}</p> : null}
      </CardContent>
    </Card>
  );
}
