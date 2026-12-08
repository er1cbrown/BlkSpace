import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hasWebKey } from "@/lib/auth";
import { hostedGet, hostedPost } from "@/lib/hosted-api";

type SessionBody = {
  running?: boolean;
  view?: string;
  file?: string;
  mode?: string;
  lines?: string[];
  output?: string[];
  truncated?: boolean;
  error?: string;
};

async function readBody(res: Response): Promise<SessionBody> {
  return (await res.json().catch(() => ({}))) as SessionBody;
}

const VIEWS = [
  { id: "css", label: "Look" },
  { id: "python", label: "Python" },
  { id: "r", label: "R" },
  { id: "tex", label: "TeX" },
  { id: "rust", label: "Rust" },
  { id: "tsx", label: "TypeScript" },
] as const;

type CellView = (typeof VIEWS)[number]["id"];

const RUN_LABEL: Record<Exclude<CellView, "css">, { start: string; done: string; fail: string }> = {
  python: {
    start: "Running the Python file.",
    done: "Run used Space pr. The look file is still CSS.",
    fail: "Python did not run.",
  },
  r: {
    start: "Running the R file.",
    done: "Run used Rscript. The look file is still CSS.",
    fail: "R did not run.",
  },
  tex: {
    start: "Compiling the TeX note.",
    done: "Run used Tectonic. The look file is still CSS.",
    fail: "TeX did not compile.",
  },
  rust: {
    start: "Compiling the Rust file.",
    done: "Run used rustc. The look file is still CSS.",
    fail: "Rust did not compile.",
  },
  tsx: {
    start: "Running the TypeScript file.",
    done: "Run used bun and React. The look file is still CSS.",
    fail: "TypeScript did not run.",
  },
};

function canRun(current: string): current is Exclude<CellView, "css"> {
  return current === "python" || current === "r" || current === "tex" || current === "rust" || current === "tsx";
}

/**
 * Neovim stays in this page. The process is `nvim --embed` on the machine
 * that serves the yard. Look is CSS. Python, R, TeX, Rust, and TypeScript are cells.
 */
export function NvimEmbedSession({ css }: { css: string }) {
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [runBusy, setRunBusy] = useState(false);
  const [mode, setMode] = useState("");
  const [view, setView] = useState("css");
  const [file, setFile] = useState("");
  const [lines, setLines] = useState<string[]>([]);
  const [output, setOutput] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [keys, setKeys] = useState("");

  function apply(body: SessionBody) {
    setRunning(Boolean(body.running));
    setMode(body.mode || "");
    setView(body.view || "css");
    setFile(body.file || "");
    setLines(Array.isArray(body.lines) ? body.lines : []);
    setOutput(Array.isArray(body.output) ? body.output : []);
  }

  async function refresh() {
    const res = await hostedGet("/api/nvim/session");
    const body = await readBody(res);
    if (!res.ok) throw new Error(body.error || "Neovim did not answer.");
    apply(body);
  }

  useEffect(() => {
    if (!running || busy) return;
    const timer = setInterval(() => {
      void refresh().catch(() => setRunning(false));
    }, 1000);
    return () => clearInterval(timer);
  }, [running, busy]);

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
        "Neovim is running in this page. Look is CSS. Python uses Space pr. R uses Rscript. TeX uses Tectonic. Rust uses rustc. TypeScript uses bun and React.",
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

  async function show(kind: CellView) {
    setBusy(true);
    try {
      const res = await hostedPost("/api/nvim/buffer", { kind });
      const body = await readBody(res);
      if (!res.ok) throw new Error(body.error || "That buffer did not open.");
      apply(body);
    } catch (error) {
      setNote(error instanceof Error ? error.message : "That buffer did not open.");
    } finally {
      setBusy(false);
    }
  }

  async function run() {
    if (!canRun(view)) return;
    const label = RUN_LABEL[view];
    setBusy(true);
    setRunBusy(true);
    setNote(label.start);
    try {
      const res = await hostedPost("/api/nvim/run", { kind: view });
      const body = await readBody(res);
      if (!res.ok) throw new Error(body.error || label.fail);
      apply(body);
      setNote(label.done);
    } catch (error) {
      setNote(error instanceof Error ? error.message : label.fail);
    } finally {
      setBusy(false);
      setRunBusy(false);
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
        This session runs on the machine that serves the yard. Look is CSS.
        Python uses Space pr. R uses Rscript. TeX uses Tectonic. Rust uses rustc.
        TypeScript uses bun and React. Music stays on the Music tab.
      </p>
      {!running ? (
        <Button type="button" size="sm" disabled={busy} onClick={() => void open()}>
          {busy ? "Starting…" : "Open embedded session"}
        </Button>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {VIEWS.map((item) => (
              <Button
                key={item.id}
                type="button"
                size="sm"
                variant={view === item.id ? "default" : "outline"}
                disabled={busy}
                onClick={() => void show(item.id)}
              >
                {item.label}
              </Button>
            ))}
            {canRun(view) ? (
              <Button type="button" size="sm" disabled={busy} onClick={() => void run()}>
                {runBusy ? "Running…" : "Run"}
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">
            Mode: {mode || "normal"}
            {file ? ` · ${file}` : ""}
          </p>
          <pre className="max-h-64 overflow-auto rounded-md bg-muted p-2 font-mono text-xs">
            {lines.length > 0 ? lines.join("\n") : " "}
          </pre>
          {output.length > 0 ? (
            <pre className="max-h-40 overflow-auto rounded-md bg-muted p-2 font-mono text-xs">
              {output.join("\n")}
            </pre>
          ) : null}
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
