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
import { Radio } from "lucide-react";
import {
  getReticulumStatus,
  RNS_POLICY,
  sendRoomNote,
  spoolQueueLine,
  type ReticulumStatus,
} from "@/lib/reticulum";

/** Optional RNS (Route B). Bundled native rnsd — never a Python sidecar. */
export function ReticulumPanel() {
  const [status, setStatus] = useState<ReticulumStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [dest, setDest] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setErr(null);
    try {
      setStatus(await getReticulumStatus());
    } catch (e) {
      setErr(String(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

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

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <Radio className="w-4 h-4 text-cyan-500" />
          Reticulum · Route B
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
            "Probing RNS bridge…"}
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
          {busy ? "Sending…" : "Send on this Wi-Fi"}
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
      </CardContent>
    </Card>
  );
}
