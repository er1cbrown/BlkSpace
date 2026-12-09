import { useCallback, useEffect, useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Download, Radio } from "lucide-react";
import {
  NOMADNET_POLICY,
  RNS_POLICY,
  browseNomadnetNode,
  fetchNomadnetFile,
  getNomadnetStatus,
  getReticulumStatus,
  sendRoomNote,
  spoolQueueLine,
  startNomadnetInbox,
  stopNomadnetInbox,
  type NomadnetStatus,
  type ReticulumStatus,
} from "@/lib/reticulum";

function sizeLine(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Optional RNS (Route B). Bundled native rnsd â€” never a Python sidecar. */
export function ReticulumPanel() {
  const [status, setStatus] = useState<ReticulumStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [dest, setDest] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const [nn, setNn] = useState<NomadnetStatus | null>(null);
  const [nnErr, setNnErr] = useState<string | null>(null);
  const [node, setNode] = useState("");
  const [remote, setRemote] = useState<string[]>([]);
  const [nnNote, setNnNote] = useState("");
  const [nnBusy, setNnBusy] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) {
      setErr(null);
      setNnErr(null);
    }
    try {
      setStatus(await getReticulumStatus());
    } catch (e) {
      if (!quiet) setErr(String(e));
    }
    try {
      setNn(await getNomadnetStatus());
    } catch (e) {
      if (!quiet) setNnErr(String(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!nn?.receiving) return;
    const id = window.setInterval(() => {
      void load(true);
    }, 5000);
    return () => window.clearInterval(id);
  }, [nn?.receiving, load]);

  async function copyText(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNnNote(`${label} copied.`);
    } catch {
      setNnNote(`Could not copy ${label.toLowerCase()}.`);
    }
  }

  async function send() {
    setBusy(true);
    setNote("");
    try {
      const sent = await sendRoomNote(text, dest);
      setNote(`The note left this machine for ${sent.dest}.`);
      setText("");
    } catch (e) {
      setNote(e instanceof Error ? e.message : "The other machine did not take the note.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleInbox() {
    setNnBusy(true);
    setNnNote("");
    try {
      if (nn?.receiving) {
        await stopNomadnetInbox();
        setNnNote("The NomadNet inbox closed.");
      } else {
        const opened = await startNomadnetInbox();
        setNnNote(`Give this address to the other machine: ${opened.address}`);
      }
      setNn(await getNomadnetStatus());
    } catch (e) {
      setNnNote(e instanceof Error ? e.message : "The NomadNet inbox did not open.");
    } finally {
      setNnBusy(false);
    }
  }

  async function browse() {
    setNnBusy(true);
    setNnNote("");
    setRemote([]);
    try {
      const found = await browseNomadnetNode(node);
      setRemote(found.files);
      setNnNote(found.files.length ? `${found.files.length} file link(s) on that node.` : "That node shares no files.");
    } catch (e) {
      setNnNote(e instanceof Error ? e.message : "That node did not answer.");
    } finally {
      setNnBusy(false);
    }
  }

  async function pull(file: string) {
    setNnBusy(true);
    setNnNote("");
    try {
      const saved = await fetchNomadnetFile(node, file);
      setNnNote(`${saved.name} arrived (${sizeLine(saved.bytes)}).`);
      setNn(await getNomadnetStatus());
    } catch (e) {
      setNnNote(e instanceof Error ? e.message : "That file did not arrive.");
    } finally {
      setNnBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <Radio className="w-4 h-4 text-cyan-500" />
          Reticulum Â· Route B
        </CardTitle>
        <CardDescription>
          Optional hard-path mesh via bundled native rns/rnsd. Not required for
          TSU feed or Customize.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="flex items-center gap-2">
          <Badge variant={status?.available ? "default" : "outline"}>
            {status?.available ? "rnsd detected (not live)" : "Optional off"}
          </Badge>
          <Button size="sm" variant="ghost" onClick={() => void load()}>
            Refresh
          </Button>
        </div>
        <p className="text-muted-foreground">
          {err ||
            (status?.available
              ? "Native rnsd binary detected; live drain/receive transport is not wired yet."
              : status?.detail) ||
            "Probing RNS bridgeâ€¦"}
        </p>
        {status?.rnsd && (
          <p className="font-mono text-[11px] text-muted-foreground break-all">
            rnsd {status.rnsd}
          </p>
        )}
        {status?.install && (
          <p className="font-mono text-[11px] text-muted-foreground">
            {status.install}
          </p>
        )}
        <p className="font-mono text-[11px] text-muted-foreground">
          {spoolQueueLine(status ?? {})}
        </p>
        <p className="text-[11px] text-muted-foreground">
          The cap keeps the newest lines, drops a line after 7 days, and
          collapses a repeated announce. A note leaves only when the other
          machine on this Wi-Fi is already listening.
        </p>
        <label className="block space-y-1">
          <span className="text-[11px] text-muted-foreground">Note</span>
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={3}
            className="w-full rounded-md border bg-background px-2 py-1 text-sm"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[11px] text-muted-foreground">Destination hash</span>
          <input
            value={dest}
            onChange={(event) => setDest(event.target.value)}
            className="w-full rounded-md border bg-background px-2 py-1 font-mono text-xs"
          />
        </label>
        <Button type="button" size="sm" disabled={busy} onClick={() => void send()}>
          {busy ? "Sendingâ€¦" : "Send on this Wi-Fi"}
        </Button>
        {note ? <p className="text-[11px] text-muted-foreground">{note}</p> : null}
        <ul className="text-[11px] text-muted-foreground space-y-0.5">
          <li>Python sidecar: {String(RNS_POLICY.pythonSidecar)}</li>
          <li>LXMF identity store: {String(RNS_POLICY.lxmfIdentityStore)}</li>
          <li>RNode serial/BLE: {String(RNS_POLICY.rnodeSerialBle)}</li>
          <li>
            Dest hashes next to Nostr keys:{" "}
            {String(RNS_POLICY.destHashesNextToNostrKeys)}
          </li>
        </ul>

        <div className="border-t pt-3 space-y-3">
          <div className="flex items-center gap-2">
            <Download className="w-4 h-4 text-emerald-500" />
            <span className="text-sm font-medium">NomadNet - project files</span>
            <Badge variant={nn?.receiving ? "default" : "outline"}>
              {nn?.receiving ? "receiving" : nn?.available ? "ready" : "off"}
            </Badge>
            {nn?.receiving ? <span className="text-[11px] text-muted-foreground">auto-refreshing</span> : null}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Opt-in: {String(NOMADNET_POLICY.optIn)}. Identity {NOMADNET_POLICY.identity}. {NOMADNET_POLICY.serves}. Files land in {" "}
            <span className="font-mono">{nn?.inbox || "..."}</span>.
          </p>
          <p className="text-muted-foreground">
            {nnErr || nn?.detail || "Probing the NomadNet lane..."}
          </p>
          {nn?.address ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-mono text-[11px] break-all text-muted-foreground">LXMF {nn.address}</p>
              <Button type="button" size="sm" variant="ghost" onClick={() => void copyText(nn.address || "", "Address")}>Copy address</Button>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant={nn?.receiving ? "outline" : "default"} disabled={nnBusy || !nn?.available} onClick={() => void toggleInbox()}>
              {nnBusy ? "Working..." : nn?.receiving ? "Stop NomadNet inbox" : "Start NomadNet inbox"}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={!nn?.inbox} onClick={() => void copyText(nn?.inbox || "", "Inbox path")}>Copy inbox path</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => void load()}>Refresh</Button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {nn?.receiving
              ? "Receiving is on. Give the sender this LXMF address; attachments land here (list auto-refreshes every 5s)."
              : "Press Start to load the inbox identity and show your LXMF address. Needs rnsd running and the sender on the same network."}
          </p>

          <div className="flex flex-wrap items-end gap-2">
            <label className="flex-1 space-y-1 min-w-[12rem]">
              <span className="text-[11px] text-muted-foreground">Node address</span>
              <input
                value={node}
                onChange={(event) => setNode(event.target.value)}
                placeholder="32-character node hash"
                className="w-full rounded-md border bg-background px-2 py-1 font-mono text-xs"
              />
            </label>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={nnBusy || !nn?.available || !node.trim()}
              onClick={() => void browse()}
            >
              Browse
            </Button>
          </div>
          {remote.length > 0 ? (
            <ul className="space-y-1">
              {remote.map((file) => (
                <li key={file} className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] break-all">{file}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={nnBusy}
                    onClick={() => void pull(file)}
                  >
                    Download
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          <div>
            <p className="text-[11px] text-muted-foreground mb-1">
              Received ({nn?.files.length ?? 0})
            </p>
            <ul className="space-y-0.5 text-[11px] text-muted-foreground">
              {(nn?.files ?? []).slice(0, 8).map((file) => (
                <li key={file.name} className="flex justify-between gap-2">
                  <span className="font-mono break-all">{file.name}</span>
                  <span className="shrink-0">{sizeLine(file.bytes)}</span>
                </li>
              ))}
              {nn && nn.files.length === 0 ? <li>Nothing yet.</li> : null}
            </ul>
          </div>
          {nnNote ? <p className="text-[11px] text-muted-foreground">{nnNote}</p> : null}
        </div>
      </CardContent>
    </Card>
  );
}

