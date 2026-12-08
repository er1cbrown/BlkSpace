import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { destOf, noteBody, sendRoomNote } from "../room-link.mjs";

const HASH = "645d252a091e6a4f1e948b5732b8f58c";

describe("room link", () => {
  test("a note and a destination hash are checked before any send", () => {
    expect(noteBody("hello room")).toBe("hello room\n");
    expect(destOf(HASH)).toBe(HASH);
    expect(() => noteBody("patient name Jane")).toThrow(/clinical/);
    expect(() => destOf("not-a-hash")).toThrow(/destination hash/);
  });

  test("a ready listener records a receipt and leaves the hash out of keys", async () => {
    const { mkdir } = await import("node:fs/promises");
    const root = await mkdtemp(path.join(tmpdir(), "room-link-"));
    const configDir = path.join(root, "yard-a");
    const outDir = path.join(root, "room-notes");
    await mkdir(configDir, { recursive: true });
    await writeFile(path.join(configDir, "config"), "enable_transport = no\n");
    const sent = await sendRoomNote(
      { text: "hello room", dest: HASH },
      {
        commandOnPath: () => true,
        configDir,
        outDir,
        run: async ({ file, dest }) => {
          const body = await readFile(file, "utf8");
          expect(body).toBe("hello room\n");
          expect(dest).toBe(HASH);
          return { code: 0 };
        },
      },
    );
    expect(sent).toEqual({ ok: true, dest: HASH, bytes: Buffer.byteLength("hello room\n") });
    const receipts = await readFile(path.join(outDir, "receipts.jsonl"), "utf8");
    expect(receipts).toContain(HASH);
    expect(receipts).not.toContain("hello room");
    await expect(
      sendRoomNote(
        { text: "hello room", dest: HASH },
        {
          commandOnPath: () => true,
          configDir: path.join(root, "keys"),
          outDir,
          run: async () => ({ code: 0 }),
        },
      ),
    ).rejects.toThrow(/keys/);
  });

  test("a missing daemon keeps the note here", async () => {
    await expect(
      sendRoomNote({ text: "hello room", dest: HASH }, { commandOnPath: () => false }),
    ).rejects.toThrow(/stays here/);
  });
});
