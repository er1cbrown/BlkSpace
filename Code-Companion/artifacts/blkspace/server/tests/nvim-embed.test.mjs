import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test } from "bun:test";
import {
  cellBody,
  closeNvimSession,
  decodeMsgpack,
  encodeMsgpack,
  inputNvimSession,
  nvimLaunchEnv,
  openNvimSession,
  pythonFileBody,
  runNvimPython,
  showNvimBuffer,
} from "../nvim-embed.mjs";

describe("embedded neovim", () => {
  test("msgpack round trip keeps a neovim request", () => {
    const request = [0, 1, "nvim_input", ["<Esc>"]];
    const decoded = decodeMsgpack(encodeMsgpack(request));
    expect(decoded.value).toEqual(request);
    const reply = decodeMsgpack(encodeMsgpack([1, 7, null, ["color: red;"]]));
    expect(reply.value).toEqual([1, 7, null, ["color: red;"]]);
  });

  test("the installed nvim config wins over a missing lazyvim app name", async () => {
    const root = path.join(tmpdir(), `blkspace-nvim-env-${process.pid}`);
    await mkdir(path.join(root, "nvim"), { recursive: true });
    await writeFile(path.join(root, "nvim", "init.lua"), "-- test\n");
    const env = nvimLaunchEnv({
      LOCALAPPDATA: root,
      HOME: "",
      USERPROFILE: "",
      XDG_CONFIG_HOME: "",
      NVIM_APPNAME: "lazyvim",
    });
    expect(env.NVIM_APPNAME).toBeUndefined();
  });

  test("clinical text and a song do not start a session", async () => {
    await expect(
      openNvimSession({ css: ".myyard-name { content: 'patient name Jane'; }" }),
    ).rejects.toThrow(/clinical/);
    await expect(
      openNvimSession({ css: ".myyard-player { content: 'track.mp3'; }" }),
    ).rejects.toThrow(/Music stays on the Music tab/);
  });

  test("a clean nvim embed shows the lesson and takes a key", async () => {
    const opened = await openNvimSession(
      { css: ".myyard-name { color: red; }" },
      { args: ["--embed", "--clean", "-n"], timeoutMs: 8000 },
    );
    try {
      expect(opened.running).toBe(true);
      expect(opened.embedded).toBe(true);
      expect(opened.mode).toBe("normal");
      expect(opened.lines.some((line) => line.includes("color: red"))).toBe(true);
      expect(opened.file.endsWith("myyard-look.css")).toBe(true);
      const typed = await inputNvimSession({ keys: "Goembedded<Esc>" });
      expect(typed.lines.at(-1)).toBe("embedded");
      expect(typed.mode).toBe("normal");
      expect(opened.view).toBe("css");
      await expect(runNvimPython({ kind: "css" })).rejects.toThrow(/look file is CSS/);
    } finally {
      await closeNvimSession();
    }
  });

  test("clinical text does not become a cell", () => {
    expect(() => pythonFileBody("print('patient name Jane')")).toThrow(/clinical/);
    expect(() => cellBody("r", "patient name Jane")).toThrow(/clinical/);
    expect(() => cellBody("tex", "patient name Jane")).toThrow(/clinical/);
    expect(() => cellBody("rust", "patient name Jane")).toThrow(/clinical/);
    expect(() => cellBody("tsx", "patient name Jane")).toThrow(/clinical/);
  });

  test("the python buffer runs and the look file stays css", async () => {
    const opened = await openNvimSession(
      { css: ".myyard-name { color: red; }" },
      { args: ["--embed", "--clean", "-n"], timeoutMs: 8000 },
    );
    try {
      const python = await showNvimBuffer({ kind: "python" });
      expect(python.view).toBe("python");
      expect(python.lines.some((line) => line.includes("print"))).toBe(true);
      const ran = await runNvimPython();
      expect(ran.output.some((line) => line.includes("hello"))).toBe(true);
      const look = await showNvimBuffer({ kind: "css" });
      expect(look.view).toBe("css");
      expect(look.lines.some((line) => line.includes("color: red"))).toBe(true);
      expect(look.output.some((line) => line.includes("hello"))).toBe(true);
    } finally {
      await closeNvimSession();
    }
  });

  test("the R buffer runs and the look file stays css", async () => {
    await openNvimSession(
      { css: ".myyard-name { color: red; }" },
      { args: ["--embed", "--clean", "-n"], timeoutMs: 8000 },
    );
    try {
      const cell = await showNvimBuffer({ kind: "r" });
      expect(cell.view).toBe("r");
      expect(cell.file.endsWith("myyard-cell.R")).toBe(true);
      expect(cell.lines.some((line) => line.includes("print"))).toBe(true);
      const ran = await runNvimPython({ kind: "r" });
      expect(ran.output.some((line) => line.includes("hello"))).toBe(true);
      const look = await showNvimBuffer({ kind: "css" });
      expect(look.view).toBe("css");
      expect(look.lines.some((line) => line.includes("color: red"))).toBe(true);
      expect(look.output.some((line) => line.includes("hello"))).toBe(true);
    } finally {
      await closeNvimSession();
    }
  }, 20000);

  test("the TeX buffer opens and compile says Tectonic is missing", async () => {
    await openNvimSession(
      { css: ".myyard-name { color: red; }" },
      { args: ["--embed", "--clean", "-n"], timeoutMs: 8000 },
    );
    try {
      const cell = await showNvimBuffer({ kind: "tex" });
      expect(cell.view).toBe("tex");
      expect(cell.file.endsWith("myyard-cell.tex")).toBe(true);
      expect(cell.lines.some((line) => line.includes("documentclass"))).toBe(true);
      await expect(runNvimPython({ kind: "tex" })).rejects.toThrow(
        /Tectonic is not on this machine/,
      );
    } finally {
      await closeNvimSession();
    }
  }, 20000);

  test("the Rust buffer compiles and the look file stays css", async () => {
    await openNvimSession(
      { css: ".myyard-name { color: red; }" },
      { args: ["--embed", "--clean", "-n"], timeoutMs: 8000 },
    );
    try {
      const cell = await showNvimBuffer({ kind: "rust" });
      expect(cell.view).toBe("rust");
      expect(cell.file.endsWith("myyard-cell.rs")).toBe(true);
      expect(cell.lines.some((line) => line.includes("println"))).toBe(true);
      const ran = await runNvimPython({ kind: "rust" });
      expect(ran.output.some((line) => line.includes("hello"))).toBe(true);
      const look = await showNvimBuffer({ kind: "css" });
      expect(look.view).toBe("css");
      expect(look.lines.some((line) => line.includes("color: red"))).toBe(true);
      expect(look.output.some((line) => line.includes("hello"))).toBe(true);
    } finally {
      await closeNvimSession();
    }
  }, 45000);

  test("the TypeScript buffer renders React and the look file stays css", async () => {
    await openNvimSession(
      { css: ".myyard-name { color: red; }" },
      { args: ["--embed", "--clean", "-n"], timeoutMs: 8000 },
    );
    try {
      const cell = await showNvimBuffer({ kind: "tsx" });
      expect(cell.view).toBe("tsx");
      expect(cell.file.endsWith("myyard-cell.tsx")).toBe(true);
      expect(cell.lines.some((line) => line.includes("Hello"))).toBe(true);
      const ran = await runNvimPython({ kind: "tsx" });
      expect(ran.output.some((line) => line.includes("hello"))).toBe(true);
      const look = await showNvimBuffer({ kind: "css" });
      expect(look.view).toBe("css");
      expect(look.lines.some((line) => line.includes("color: red"))).toBe(true);
      expect(look.output.some((line) => line.includes("hello"))).toBe(true);
    } finally {
      await closeNvimSession();
    }
  }, 20000);
});
