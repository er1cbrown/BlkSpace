import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { createApiHandler } from "../api.mjs";
import { createYardLook } from "../yard-look.mjs";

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

describe("yard look", () => {
  test("a page stores the mood and banner and leaves the picture behind", () => {
    const look = createYardLook();
    const saved = look.save(
      {
        handle: "ada_yard",
        mood: "In the yard",
        about: "Come through.",
        bannerMode: "image",
        bannerGradientId: "night",
        bannerSolid: "#111827",
        accent: "#f97316",
        bannerImageDataUrl: "data:image/png;base64,aaaa",
      },
      ada,
    );
    expect(saved.look).toMatchObject({
      handle: "ada_yard",
      mood: "In the yard",
      about: "Come through.",
      bannerMode: "gradient",
      bannerGradientId: "night",
      bannerSolid: "#111827",
      accent: "#f97316",
    });
    expect(saved.look.bannerImageDataUrl).toBeUndefined();
    const again = look.save(
      {
        handle: "ada_yard",
        mood: "Still here",
        about: "Come through.",
        bannerMode: "solid",
        bannerSolid: "#0f172a",
        accent: "#22d3ee",
      },
      ada,
    );
    expect(again.look.mood).toBe("Still here");
    expect(again.look.bannerMode).toBe("solid");
    expect(look.get("ada_yard").look.mood).toBe("Still here");
    expect(() =>
      look.save({ handle: "ada_yard", mood: "Nope", about: "" }, beau),
    ).toThrow(/another account/);
    expect(() =>
      look.save({ handle: "ada_yard", mood: "patient name Ada", about: "" }, ada),
    ).toThrow(/clinical/);
  });

  test("the look is still on the yard after a restart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-look-"));
    const file = path.join(dir, "look.json");
    const adaKey = generateSecretKey();
    const beauKey = generateSecretKey();
    try {
      const handler = createApiHandler({ YARD_LOOK_FILE: file }, { development: true });
      const empty = await call(handler, "GET", "/api/yards/look?handle=ada_yard");
      expect(empty.status).toBe(200);
      expect(empty.body.look).toBe(null);

      const adaBody = {
        handle: "ada_yard",
        mood: "In the yard",
        about: "Come through.",
        bannerMode: "gradient",
        bannerGradientId: "rose",
        bannerSolid: "#881337",
        accent: "#fda4af",
        bannerImageDataUrl: "data:image/png;base64,aaaa",
      };
      const posted = await call(
        handler,
        "POST",
        "/api/yards/look",
        adaBody,
        proof("POST", "/api/yards/look", JSON.stringify(adaBody), adaKey),
      );
      expect(posted.status).toBe(200);
      expect(posted.body.look).toMatchObject({
        mood: "In the yard",
        bannerGradientId: "rose",
        accent: "#fda4af",
      });
      expect(posted.body.look.bannerImageDataUrl).toBeUndefined();

      const locked = await call(
        handler,
        "POST",
        "/api/yards/look",
        { ...adaBody, mood: "Stolen" },
        proof(
          "POST",
          "/api/yards/look",
          JSON.stringify({ ...adaBody, mood: "Stolen" }),
          beauKey,
        ),
      );
      expect(locked.status).toBe(409);

      const seen = await call(handler, "GET", "/api/yards/look?handle=ada_yard");
      expect(seen.body.look.mood).toBe("In the yard");

      const restarted = createApiHandler({ YARD_LOOK_FILE: file }, { development: true });
      const still = await call(restarted, "GET", "/api/yards/look?handle=ada_yard");
      expect(still.body.look).toMatchObject({
        handle: "ada_yard",
        mood: "In the yard",
        about: "Come through.",
        bannerGradientId: "rose",
        accent: "#fda4af",
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
