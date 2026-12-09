import { describe, expect, test } from "bun:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  addressFrom,
  bridgeRows,
  browseNode,
  fetchNodeFile,
  fileName,
  listInboxFiles,
  nodeHash,
  nomadnetStatus,
  startNomadnetReceiver,
  stopNomadnetReceiver,
} from "../nomadnet.mjs";

const NODE = "645d252a091e6a4f1e948b5732b8f58c";

describe("nomadnet bridge", () => {
  test("reads JSON rows and ignores RNS log chatter", () => {
    const output = [
      "[2026-12-09 14:06:45] [Error]    identity missing",
      '{"event":"ready","address":"' + NODE + '"}',
      "not json",
    ].join("\n");
    expect(bridgeRows(output)).toHaveLength(1);
    expect(addressFrom(output)).toBe(NODE);
    expect(addressFrom("nothing here")).toBe("");
  });

  test("a node hash and a file name are checked before the bridge runs", () => {
    expect(nodeHash(NODE.toUpperCase())).toBe(NODE);
    expect(fileName("plan.md")).toBe("plan.md");
    expect(() => nodeHash("short")).toThrow(/32-character/);
    expect(() => fileName("../keys")).toThrow(/plain file name/);
  });

  test("status reports a missing bridge without losing the inbox", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "nomadnet-"));
    const inbox = path.join(root, "inbox");
    const { mkdir } = await import("node:fs/promises");
    await mkdir(inbox, { recursive: true });
    await writeFile(path.join(inbox, "plan.md"), "# plan\n");
    const status = await nomadnetStatus({
      root,
      inbox,
      receiver: null,
      bridge: async () => ({ ok: false, detail: "Python is not on this machine." }),
    });
    expect(status.available).toBe(false);
    expect(status.detail).toMatch(/Python/);
    expect(status.files.map((file) => file.name)).toEqual(["plan.md"]);
  });

  test("browse and fetch shape what the node returned", async () => {
    const calls = [];
    const bridge = async (args) => {
      calls.push(args);
      if (args[0] === "--list") return { ok: true, files: ["plan.md", "../nope", "notes.txt"] };
      return { ok: true, name: "notes.txt", bytes: 12, inbox: "/inbox" };
    };
    const found = await browseNode({ node: NODE }, { bridge });
    expect(found.files).toEqual(["plan.md", "notes.txt"]);
    const saved = await fetchNodeFile({ node: NODE, file: "notes.txt" }, { bridge });
    expect(saved).toMatchObject({ ok: true, name: "notes.txt", bytes: 12 });
    expect(calls[0]).toEqual(["--list", NODE]);
    expect(calls[1]).toEqual(["--fetch", NODE, "notes.txt"]);
  });

  test("a bad node never reaches the bridge", async () => {
    let ran = false;
    await expect(
      browseNode({ node: "nope" }, { bridge: async () => ((ran = true), { ok: true }) }),
    ).rejects.toThrow(/32-character/);
    expect(ran).toBe(false);
  });

  test("start hands out an address and stop clears it", async () => {
    const started = await startNomadnetReceiver({
      startBridge: async () => ({ child: { killed: false }, address: NODE }),
    });
    expect(started.address).toBe(NODE);
    const status = await nomadnetStatus({
      root: tmpdir(),
      inbox: path.join(tmpdir(), "does-not-exist-nomadnet"),
      receiver: { address: NODE },
      bridge: async () => ({ ok: true }),
    });
    expect(status.receiving).toBe(true);
    expect(status.address).toBe(NODE);
    expect(stopNomadnetReceiver().stopped).toBe(true);
  });

  test("listing an empty folder is empty, not an error", async () => {
    expect(await listInboxFiles(path.join(tmpdir(), "nomadnet-missing"))).toEqual([]);
  });
});
