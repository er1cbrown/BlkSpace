import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test } from "bun:test";
import { solanaRpcUrl } from "../../src/lib/bkspc-config.ts";
import {
  probeRelay,
  publishToRelays,
  resetRelayProbeCache,
} from "../../src/lib/weixnet-relays.ts";
import {
  BI9_CHAIN_ID,
  BI9_RPC_URL,
  BKSPC_RPC_URL,
  resetWeixnetStatusCache,
  parseRnsStatus,
  LESSON_FILE_NAME,
  lessonFileBody,
  listOutboxFiles,
  receiveTicket,
  shareLessonCss,
  shareOutboxFile,
  ticketFromSendmeOutput,
  weixnetStatus,
} from "../weixnet.mjs";
import { MYYARD_LAZYVIM_STARTER_CSS } from "../../src/lib/myyard-lazyvim-lesson.ts";

function socketFactory(modes) {
  return (url) => {
    const mode = modes[url] || "silent";
    const socket = {
      onopen: null,
      onmessage: null,
      onerror: null,
      onclose: null,
      send(data) {
        const msg = JSON.parse(data);
        queueMicrotask(() => {
          if (mode === "down") {
            socket.onerror?.();
            return;
          }
          if (msg[0] === "REQ") {
            socket.onmessage?.({
              data: JSON.stringify(["EVENT", msg[1], { id: "abc" }]),
            });
          }
          if (msg[0] === "EVENT") {
            const accepted = mode === "ok";
            socket.onmessage?.({
              data: JSON.stringify([
                "OK",
                msg[1].id,
                accepted,
                accepted ? "" : "blocked",
              ]),
            });
          }
        });
      },
      close() {},
    };
    queueMicrotask(() => socket.onopen?.());
    return socket;
  };
}

describe("weixnet lanes", () => {
  test("published chain URLs stay the read sockets", () => {
    expect(BI9_RPC_URL).toBe("https://cloudflare-eth.com");
    expect(BI9_CHAIN_ID).toBe(1);
    expect(BKSPC_RPC_URL).toBe(solanaRpcUrl("devnet"));
  });

  test("a dead first relay does not hide one that answers", async () => {
    resetRelayProbeCache();
    const down = await probeRelay(
      "wss://relay.damus.io",
      1000,
      socketFactory({ "wss://relay.damus.io": "down" }),
    );
    expect(down.ok).toBe(false);
    const up = await probeRelay(
      "wss://nos.lol",
      1000,
      socketFactory({ "wss://nos.lol": "ok" }),
    );
    expect(up.ok).toBe(true);
  });

  test("an accepting relay returns before a silent one", async () => {
    const started = Date.now();
    const published = await publishToRelays(
      { id: "abc123" },
      {
        timeoutMs: 1500,
        relays: ["wss://silent.example", "wss://nos.lol"],
        factory(url) {
          if (url.includes("silent")) {
            return {
              onopen: null,
              onmessage: null,
              onerror: null,
              onclose: null,
              send() {},
              close() {},
            };
          }
          return socketFactory({ "wss://nos.lol": "ok" })(url);
        },
      },
    );
    expect(published.ok).toBe(true);
    expect(published.relayUrl).toBe("wss://nos.lol");
    expect(Date.now() - started).toBeLessThan(800);
  });

  test("publish keeps the relay that accepts the note", async () => {
    const published = await publishToRelays(
      { id: "abc123" },
      {
        timeoutMs: 1000,
        relays: ["wss://relay.damus.io", "wss://nos.lol"],
        factory: socketFactory({
          "wss://relay.damus.io": "down",
          "wss://nos.lol": "ok",
        }),
      },
    );
    expect(published.ok).toBe(true);
    expect(published.relayUrl).toBe("wss://nos.lol");
  });

  test("status reports read sockets and keeps cash-out closed", async () => {
    resetWeixnetStatusCache();
    const status = await weixnetStatus({
      force: true,
      now: () => Date.parse("2026-10-07T12:00:00.000Z"),
      probeRelays: async () => [
        { url: "wss://relay.damus.io", ok: false, ms: 10, error: "socket error" },
        { url: "wss://nos.lol", ok: true, ms: 20 },
      ],
      localRns: async () => ({ up: true, clients: 1, listen: "127.0.0.1:4242" }),
      fetchFn: async (url, init) => {
        if (String(url).includes("cloudflare-eth.com")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ result: "0x1" }),
          };
        }
        if (String(url).includes("solana")) {
          return { ok: true, status: 200, json: async () => ({ result: "ok" }) };
        }
        expect(init?.method).toBe("GET");
        return { ok: true, status: 200, json: async () => ({}) };
      },
    });
    expect(status.chainSocket).toBe("not-connected");
    expect(status.nostr.reachable).toBe(true);
    expect(status.bi9.reachable).toBe(true);
    expect(status.bi9.chainId).toBe(1);
    expect(status.bi9.trades).toBe(false);
    expect(status.bi9.cashOut).toBe(false);
    expect(status.bkspc.reachable).toBe(true);
    expect(status.bkspc.cashOut).toBe(false);
    expect(status.iroh.relayHttp).toBe(true);
    expect(status.iroh.localNode).toBe(false);
    expect(status.lane.social).toBe("nostr");
    expect(status.rns.localTcp).toBe(true);
    expect(status.rns.pythonSidecar).toBe(false);
    expect(status.rns.listen).toBe("127.0.0.1:4242");
  });

  test("a local reticulum status line is not treated as delivery", () => {
    const parsed = parseRnsStatus(`
 TCPServerInterface[TCP Server/127.0.0.1:4242]
    Status    : Up
    Clients   : 1
`);
    expect(parsed).toEqual({ up: true, clients: 1, listen: "127.0.0.1:4242" });
  });

  test("sendme output yields the ticket and a bad name is refused", async () => {
    expect(ticketFromSendmeOutput("to get this data, use\nsendme receive blobabc")).toBe(
      "blobabc",
    );
    await expect(shareOutboxFile({ file: "../note.txt" })).rejects.toThrow(
      /plain file name/,
    );
    await expect(receiveTicket({ ticket: "ticket with spaces" })).rejects.toThrow(
      /not a sendme ticket/,
    );
  });

  test("outbox list keeps plain files and skips hidden names", async () => {
    await mkdir("/tmp/weixnet-outbox", { recursive: true });
    await writeFile("/tmp/weixnet-outbox/note.txt", "yard\n");
    await writeFile("/tmp/weixnet-outbox/.hidden", "no\n");
    const listed = await listOutboxFiles({ outbox: "/tmp/weixnet-outbox" });
    const names = listed.files.map((file) => file.name);
    expect(names).toContain("note.txt");
    expect(names.some((name) => name.startsWith("."))).toBe(false);
    const note = listed.files.find((file) => file.name === "note.txt");
    expect(note.bytes).toBe(5);
  });

  test("sharing an outbox file returns the sendme ticket", async () => {
    await mkdir("/tmp/weixnet-outbox", { recursive: true });
    await writeFile("/tmp/weixnet-outbox/note.txt", "yard\n");
    const shared = await shareOutboxFile(
      { file: "note.txt" },
      {
        outbox: "/tmp/weixnet-outbox",
        timeoutMs: 1000,
        async run() {
          return { pid: 42, output: "sendme receive blobticketvalueok" };
        },
      },
    );
    expect(shared).toEqual({
      ok: true,
      lane: "sendme",
      file: "note.txt",
      ticket: "blobticketvalueok",
      pid: 42,
    });
  });

  test("a missing sendme binary tells the user the file cannot leave", async () => {
    const outbox = await mkdtemp(path.join(tmpdir(), "weixnet-missing-"));
    await writeFile(path.join(outbox, "note.txt"), "yard\n");
    await expect(
      shareOutboxFile(
        { file: "note.txt" },
        { outbox, sendmeBin: "sendme-not-on-this-machine", timeoutMs: 1000 },
      ),
    ).rejects.toThrow(/cannot leave/);
  });

  test("the lazyvim lesson leaves as look css and a sendme ticket", async () => {
    const outbox = await mkdtemp(path.join(tmpdir(), "weixnet-lesson-"));
    const shared = await shareLessonCss(
      { css: "" },
      {
        outbox,
        timeoutMs: 1000,
        async run(args) {
          expect(args).toContain(LESSON_FILE_NAME);
          return { pid: 7, output: "sendme receive lesson-ticket-value" };
        },
      },
    );
    const written = await readFile(path.join(outbox, LESSON_FILE_NAME), "utf8");
    expect(written).toBe(MYYARD_LAZYVIM_STARTER_CSS);
    expect(written).not.toMatch(/\.mp3|data:\s*audio|@import|url\s*\(\s*['"]?https?:/i);
    expect(shared).toEqual({
      ok: true,
      lane: "sendme",
      file: "myyard-look.css",
      ticket: "lesson-ticket-value",
      pid: 7,
      lookOnly: true,
      stripped: false,
    });
  });

  test("a remote import stays off the lesson ticket", async () => {
    const outbox = await mkdtemp(path.join(tmpdir(), "weixnet-lesson-strip-"));
    const shared = await shareLessonCss(
      { css: "@import url(https://evil.example/x.css); .myyard-name { color: red; }" },
      {
        outbox,
        timeoutMs: 1000,
        async run() {
          return { pid: 8, output: "sendme receive lesson-ticket-stripped" };
        },
      },
    );
    const written = await readFile(path.join(outbox, LESSON_FILE_NAME), "utf8");
    expect(written).not.toMatch(/https:\/\/evil|@import/i);
    expect(written).toMatch(/color:\s*red/);
    expect(shared.stripped).toBe(true);
    expect(shared.ticket).toBe("lesson-ticket-stripped");
  });

  test("clinical text and a song file do not become the lesson", async () => {
    const outbox = await mkdtemp(path.join(tmpdir(), "weixnet-lesson-refuse-"));
    await expect(
      shareLessonCss({ css: ".myyard-name { content: 'patient name Jane'; }" }, { outbox }),
    ).rejects.toThrow(/clinical/);
    await expect(
      shareLessonCss({ css: ".myyard-player { content: 'track.mp3'; }" }, { outbox }),
    ).rejects.toThrow(/Music stays on the Music tab/);
    expect(() => lessonFileBody("@import url(https://evil.example/a.css);")).toThrow(
      /cannot leave/,
    );
    await expect(readFile(path.join(outbox, LESSON_FILE_NAME), "utf8")).rejects.toThrow();
  });
});
