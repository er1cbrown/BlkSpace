import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  destFromOutput,
  lanAddresses,
  linkStatus,
  listTop,
  resetLinkDesk,
  startRnsNode,
  startSendmeWatch,
  stopRnsNode,
  stopSendmeWatch,
} from "../link-desk.mjs";

const DEST = "645d252a091e6a4f1e948b5732b8f58c";

function fakeChild(pid, onData) {
  const handlers = { data: [], close: [] };
  const child = {
    pid,
    gone: false,
    killed: false,
    stdout: {
      on(event, fn) {
        if (event === "data") handlers.data.push(fn);
      },
    },
    stderr: { on() {} },
    on(event, fn) {
      if (event === "close") handlers.close.push(fn);
    },
    kill() {
      child.killed = true;
      child.gone = true;
    },
  };
  queueMicrotask(() => {
    if (onData) for (const fn of handlers.data) fn(onData);
  });
  return child;
}

describe("link desk", () => {
  test("the destination is the last bracketed hash", () => {
    const text = ["noise <aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa>", `Listening <${DEST}>`].join("\n");
    expect(destFromOutput(text)).toBe(DEST);
    expect(destFromOutput("no hash here")).toBe("");
  });

  test("link-local addresses stay off the card", () => {
    const rows = lanAddresses({
      WiFi: [{ family: "IPv4", internal: false, address: "10.0.0.229" }],
      Auto: [{ family: "IPv4", internal: false, address: "169.254.1.1" }],
      Loop: [{ family: "IPv4", internal: true, address: "127.0.0.1" }],
    });
    expect(rows).toEqual([{ address: "10.0.0.229", name: "WiFi" }]);
  });

  test("a missing reticulum binary never spawns", async () => {
    resetLinkDesk();
    let ran = false;
    await expect(
      startRnsNode({
        python: [""],
        spawn: () => {
          ran = true;
        },
      }),
    ).rejects.toThrow(/not on this machine/);
    expect(ran).toBe(false);
  });

  test("boot waits for the port, then reads the destination", async () => {
    resetLinkDesk();
    const root = await mkdtemp(path.join(tmpdir(), "link-desk-"));
    const inbox = path.join(root, "inbox");
    await mkdir(inbox, { recursive: true });
    await writeFile(path.join(root, "config"), "share_instance = yes\n");
    await writeFile(path.join(inbox, "hello-rns.txt"), "hello\n");
    const spawned = [];
    const opened = await startRnsNode({
      python: ["py", "-3.12"],
      configDir: root,
      rnsInbox: inbox,
      port: 4242,
      readyMs: 1000,
      destMs: 1000,
      portOpen: async () => spawned.length > 0,
      spawn: (bin, args) => {
        spawned.push([bin, args]);
        if (args.includes("RNS.Utilities.rncp")) {
          return fakeChild(7, `rncp listening on <${DEST}>\n`);
        }
        return fakeChild(5, "");
      },
    });
    expect(opened).toMatchObject({ ok: true, already: false, dest: DEST, listening: true });
    expect(spawned[0][1]).toContain("RNS.Utilities.rnsd");
    expect(spawned[1][1]).toContain("-l");
    const status = await linkStatus({
      rnsInbox: inbox,
      sendmeDir: root,
      portOpen: async () => true,
      interfaces: {},
    });
    expect(status.rns.dest).toBe(DEST);
    expect(status.rns.files.map((file) => file.name)).toEqual(["hello-rns.txt"]);
    const killed = [];
    expect(stopRnsNode({ kill: (pid) => killed.push(pid) }).stopped).toBe(true);
    expect(killed).toEqual([7, 5]);
    expect(stopRnsNode().stopped).toBe(false);
  });

  test("sendme opens the clipboard watcher and lists received files", async () => {
    resetLinkDesk();
    const dir = await mkdtemp(path.join(tmpdir(), "sendme-desk-"));
    const script = path.join(dir, "watch-sendme.ps1");
    await writeFile(script, "# watch\n");
    await writeFile(path.join(dir, "sendme-receive.log"), "[01:00:00] receiver ready\n");
    await writeFile(path.join(dir, "hello.txt"), "hello from blkspc sendme\n");
    await writeFile(path.join(dir, "handled-tickets.txt"), "blobabc\n");
    const spawned = [];
    const opened = await startSendmeWatch({
      sendmeDir: dir,
      script,
      readyMs: 0,
      spawn: (bin, args) => {
        spawned.push([bin, args]);
        return fakeChild(11);
      },
    });
    expect(opened).toMatchObject({ ok: true, already: false, inbox: dir });
    expect(spawned[0][1]).toContain(script);
    const again = await startSendmeWatch({ sendmeDir: dir, script });
    expect(again.already).toBe(true);
    const status = await linkStatus({
      rnsInbox: dir,
      sendmeDir: dir,
      portOpen: async () => false,
      interfaces: {},
    });
    expect(status.sendme.running).toBe(true);
    expect(status.sendme.log).toEqual(["[01:00:00] receiver ready"]);
    expect(status.sendme.files.map((file) => file.name)).toEqual(["hello.txt"]);
    expect(stopSendmeWatch({ kill: () => {} }).stopped).toBe(true);
  });

  test("an empty folder lists nothing", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "empty-desk-"));
    expect(await listTop(dir)).toEqual([]);
    expect(await listTop(path.join(dir, "missing"))).toEqual([]);
  });
});
