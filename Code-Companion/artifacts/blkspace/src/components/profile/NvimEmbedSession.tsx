import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hasWebKey } from "@/lib/auth";
import { hostedGet, hostedPost } from "@/lib/hosted-api";

type SessionBody = {
  running?: boolean;
  file?: string;
  mode?: string;
  lines?: string[];
  truncated?: boolean;
  error?: string;
};

async function readBody(res: Response): Promise<SessionBody> {
  return (await res.json().catch(() => ({}))) as SessionBody;
}

/**
 * Neovim stays in this page. The process is `nvim --embed` on the machine
 * that serves the yard. The buffer is look CSS only.
 */
export function NvimEmbedSession({ css }: { css: string }) {
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState("");
  const [file, setFile] = useState("");
  const [lines, setLines] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [keys, setKeys] = useState("");

  function apply(body: SessionBody) {
    setRunning(Boolean(body.running));
    setMode(body.mode || "");
    setFile(body.file || "");
    setLines(Array.isArray(body.lines) ? body.lines : []);
  }

  async function refresh() {
    const res = await hostedGet("/api/nvim/session");
    const body = await readBody(res);
    if (!res.ok) throw new Error(body.error || "Neovim did not answer.");
    apply(body);
  }

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      void refresh().catch(() => setRunning(false));
    }, 1000);
    return () => clearInterval(timer);
  }, [running]);

  async function open() {
    if (!hasWebKey()) {
      setNote("Sign in on this browser before Neovim can start here.");
      return;
    }
    setBusy(true);
    setNote("Starting Neovim in this page.");
    try {
      const res = await hostedPost("/api/nvim/session", { css });
      const body = await readBody(res);
      if (!res.ok) throw new Error(body.error || "Neovim did not answer.");
      apply(body);
      setNote(
        "Neovim is running in this page. The file is look CSS only. :w saves it, then Load CSS file.",
      );
    } catch (error) {
      setRunning(false);
      setNote(error instanceof Error ? error.message : "Neovim did not answer.");
    } finally {
      setBusy(false);
    }
  }

  async function send(sequence: string) {
    setBusy(true);
    try {
      const res = await hostedPost("/api/nvim/input", { keys: sequence });
      const body = await readBody(res);
      if (!res.ok) throw new Error(body.error || "Neovim did not take that key.");
      apply(body);
      if (!body.running) {
        setNote("The session closed. Load CSS file if you saved with :w.");
      }
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Neovim did not take that key.");
    } finally {
      setBusy(false);
    }
  }

  async function close() {
    setBusy(true);
    try {
      const res = await hostedPost("/api/nvim/close", {});
      const body = await readBody(res);
      if (!res.ok) throw new Error(body.error || "The session did not close.");
      apply(body);
      setNote("The session closed. Load CSS file if you saved with :w.");
    } catch (error) {
      setNote(error instanceof Error ? error.message : "The session did not close.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border p-4 space-y-3 text-sm">
      <p className="font-medium">Neovim in this page</p>
      <p className="text-[11px] text-muted-foreground">
        This session runs on the machine that serves the yard. Music stays on
        the Music tab. i types, Esc stops, :w saves, :q quits.
      </p>
      {!running ? (
        <Button type="button" size="sm" disabled={busy} onClick={() => void open()}>
          {busy ? "Starting…" : "Open embedded session"}
        </Button>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            Mode: {mode || "normal"}
            {file ? ` · ${file}` : ""}
          </p>
          <pre className="max-h-64 overflow-auto rounded-md bg-muted p-2 font-mono text-xs">
            {lines.length > 0 ? lines.join("\n") : " "}
          </pre>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => void send("i")}>
              i
            </Button>
            <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => void send("<Esc>")}>
              Esc
            </Button>
            <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => void send(":w<CR>")}>
              :w
            </Button>
            <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => void send(":q<CR>")}>
              :q
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void close()}>
              Close
            </Button>
          </div>
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (!keys) return;
              void send(keys).then(() => setKeys(""));
            }}
          >
            <Input
              value={keys}
              onChange={(event) => setKeys(event.target.value)}
              placeholder="Keys, such as i or :w"
              aria-label="Neovim keys"
              disabled={busy}
            />
            <Button type="submit" size="sm" disabled={busy || keys.length === 0}>
              Send
            </Button>
          </form>
        </>
      )}
      {note ? <p className="text-xs">{note}</p> : null}
    </div>
  );
}
