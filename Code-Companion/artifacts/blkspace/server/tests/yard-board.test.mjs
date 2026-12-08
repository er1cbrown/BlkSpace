import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { createApiHandler } from "../api.mjs";
import { createYardBoard } from "../yard-board.mjs";

const ada = "ab".repeat(32);
const beau = "cd".repeat(32);

function proof(method, urlPath, raw, key) {
  const event = finalizeEvent(
    {
      kind: 27235,
      created_at: Math.floor(Date.now() / 1000),
      content: "",
      tags: [
        ["u", `http://127.0.0.1:24442${urlPath}`],
        ["method", method],
        ["payload", createHash("sha256").update(raw).digest("hex")],
      ],
    },
    key,
  );
  return `Nostr ${Buffer.from(JSON.stringify(event)).toString("base64")}`;
}

function call(handler, method, urlPath, body, authorization) {
  const payload = body ? JSON.stringify(body) : "";
  const req = {
    method,
    url: urlPath,
    headers: {
      host: "127.0.0.1:24442",
      origin: "http://127.0.0.1:24442",
      "content-type": "application/json",
      ...(authorization ? { authorization } : {}),
    },
    async *[Symbol.asyncIterator]() {
      if (payload) yield Buffer.from(payload);
    },
  };
  return new Promise((resolve, reject) => {
    const res = {
      writeHead(status) {
        this.status = status;
      },
      setHeader() {},
      end(raw) {
        resolve({ status: this.status, body: raw ? JSON.parse(String(raw)) : null });
      },
    };
    Promise.resolve(handler(req, res)).catch(reject);
  });
}

describe("yard board", () => {
  test("a link pin stays on the board and a photo file stays out", () => {
    const board = createYardBoard();
    const saved = board.saveBoard(
      {
        id: "board_fits_1",
        yardId: "tsu",
        title: "Fits",
        authorHandle: "ada_yard",
      },
      ada,
    );
    expect(saved.board).toMatchObject({
      id: "board_fits_1",
      yardId: "tsu",
      title: "Fits",
      authorHandle: "ada_yard",
    });
    const pin = board.savePin(
      {
        id: "pin_jacket_1",
        yardId: "tsu",
        boardId: "board_fits_1",
        title: "Gold jacket",
        note: "Homecoming.",
        image: "https://media.example.test/jacket.jpg",
        authorHandle: "ada_yard",
      },
      ada,
    );
    expect(pin.pin.image).toBe("https://media.example.test/jacket.jpg");
    expect(pin.pin.hubItemId).toBe(null);
    const again = board.savePin(
      {
        id: "pin_jacket_1",
        yardId: "tsu",
        boardId: "board_fits_1",
        title: "Other title",
        image: "https://media.example.test/other.jpg",
        authorHandle: "ada_yard",
      },
      ada,
    );
    expect(again.pin.title).toBe("Gold jacket");
    expect(board.pins("tsu").pins).toHaveLength(1);
    expect(() =>
      board.savePin(
        {
          id: "pin_photo_1",
          yardId: "tsu",
          boardId: "board_fits_1",
          title: "Local photo",
          image: "data:image/png;base64,aaaa",
          authorHandle: "ada_yard",
        },
        ada,
      ),
    ).toThrow(/stays in this browser/);
    expect(() =>
      board.saveBoard(
        { id: "board_stolen_1", yardId: "tsu", title: "Stolen", authorHandle: "ada_yard" },
        beau,
      ),
    ).toThrow(/another account/);
    expect(board.boards("tsu").boards).toHaveLength(1);
  });

  test("the pin is still on the yard after a restart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-board-"));
    const file = path.join(dir, "board.json");
    const adaKey = generateSecretKey();
    const beauKey = generateSecretKey();
    try {
      const handler = createApiHandler({ YARD_BOARD_FILE: file }, { development: true });
      const emptyBoards = await call(handler, "GET", "/api/yards/boards?yard=tsu");
      const emptyPins = await call(handler, "GET", "/api/yards/pins?yard=tsu");
      expect(emptyBoards.body.boards).toEqual([]);
      expect(emptyPins.body.pins).toEqual([]);

      const boardBody = {
        id: "board_fits_1",
        yardId: "tsu",
        title: "Fits",
        authorHandle: "ada_yard",
        createdAt: "2026-12-07T00:00:00.000Z",
      };
      const posted = await call(
        handler,
        "POST",
        "/api/yards/boards",
        boardBody,
        proof("POST", "/api/yards/boards", JSON.stringify(boardBody), adaKey),
      );
      expect(posted.status).toBe(200);
      expect(posted.body.board.title).toBe("Fits");

      const pinBody = {
        id: "pin_jacket_1",
        yardId: "tsu",
        boardId: "board_fits_1",
        title: "Gold jacket",
        note: "Homecoming.",
        image: "https://media.example.test/jacket.jpg",
        authorHandle: "ada_yard",
        createdAt: "2026-12-07T00:01:00.000Z",
      };
      const pinned = await call(
        handler,
        "POST",
        "/api/yards/pins",
        pinBody,
        proof("POST", "/api/yards/pins", JSON.stringify(pinBody), adaKey),
      );
      expect(pinned.status).toBe(200);
      expect(pinned.body.pin).toMatchObject({
        title: "Gold jacket",
        image: "https://media.example.test/jacket.jpg",
      });

      const localPhoto = {
        id: "pin_photo_1",
        yardId: "tsu",
        boardId: "board_fits_1",
        title: "Local photo",
        image: "web_localphoto",
        authorHandle: "ada_yard",
      };
      const refused = await call(
        handler,
        "POST",
        "/api/yards/pins",
        localPhoto,
        proof("POST", "/api/yards/pins", JSON.stringify(localPhoto), adaKey),
      );
      expect(refused.status).toBe(400);

      const locked = {
        id: "board_beau_1",
        yardId: "tsu",
        title: "Stolen",
        authorHandle: "ada_yard",
      };
      const blocked = await call(
        handler,
        "POST",
        "/api/yards/boards",
        locked,
        proof("POST", "/api/yards/boards", JSON.stringify(locked), beauKey),
      );
      expect(blocked.status).toBe(409);

      const restarted = createApiHandler({ YARD_BOARD_FILE: file }, { development: true });
      const still = await call(restarted, "GET", "/api/yards/pins?yard=tsu");
      expect(still.body.pins).toMatchObject([
        {
          title: "Gold jacket",
          image: "https://media.example.test/jacket.jpg",
          authorHandle: "ada_yard",
        },
      ]);
      const boards = await call(restarted, "GET", "/api/yards/boards?yard=tsu");
      expect(boards.body.boards.map((row) => row.title)).toEqual(["Fits"]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
