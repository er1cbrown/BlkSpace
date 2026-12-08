import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test } from "bun:test";
import {
  closeNvimSession,
  decodeMsgpack,
  encodeMsgpack,
  inputNvimSession,
  nvimLaunchEnv,
  openNvimSession,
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
    } finally {
      await closeNvimSession();
    }
  });
});
