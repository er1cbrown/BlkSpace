import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { createApiHandler } from "../api.mjs";
import { createYardMail } from "../yard-mail.mjs";
import { DM_PREFIX } from "../../src/lib/dm-seal.ts";

const ada = "ab".repeat(32);
const beau = "cd".repeat(32);
const cara = "ef".repeat(32);

function jwk(mark) {
  return { kty: "EC", crv: "P-256", x: mark.repeat(16), y: `${mark}y`.repeat(8) };
}

function sealed(words) {
  const envelope = {
    v: 1,
    iv: "iviviviviviv",
    ct: Buffer.from(words).toString("base64url"),
    fromPub: jwk("a"),
    toPub: jwk("b"),
  };
  return DM_PREFIX + Buffer.from(JSON.stringify(envelope)).toString("base64url");
}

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

describe("yard private notes", () => {
  test("a sealed note stays between the two handles", () => {
    const note = sealed("See you in the yard.");
    const mail = createYardMail();
    mail.saveKey({ handle: "ada_yard", publicJwk: jwk("a") }, ada);
    mail.saveKey({ handle: "beau_yard", publicJwk: jwk("b") }, beau);
    expect(mail.key(ada, "tsu", "beau_yard").publicJwk.x).toBe(jwk("b").x);
    const sent = mail.send(
      { yardId: "tsu", handle: "ada_yard", toHandle: "beau_yard", body: note },
      ada,
    );
    expect(sent.message.body.startsWith(DM_PREFIX)).toBe(true);
    expect(sent.message.body).not.toContain("See you in the yard.");
    expect(mail.messages(beau, "tsu", "ada_yard").messages[0].body).toBe(note);
    expect(mail.messages(cara, "tsu", "ada_yard").messages).toEqual([]);
    expect(mail.messages(beau, "tsu", "").threads[0].lastBody).toBe("Encrypted message");
    expect(() =>
      mail.send({ yardId: "tsu", handle: "ada_yard", toHandle: "ada_yard", body: "hi" }, ada),
    ).toThrow(/someone else/);
    expect(() =>
      mail.send(
        { yardId: "tsu", handle: "ada_yard", toHandle: "beau_yard", body: "patient name Ada" },
        ada,
      ),
    ).toThrow(/clinical/);
    expect(() => mail.send({ yardId: "tsu", handle: "ada_yard", toHandle: "beau_yard", body: note }, beau)).toThrow(
      /another account/,
    );
  });

  test("two signed browsers still have the note after a restart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-mail-"));
    const file = path.join(dir, "mail.json");
    const adaKey = generateSecretKey();
    const beauKey = generateSecretKey();
    const caraKey = generateSecretKey();
    const note = sealed("See you in the yard.");
    try {
      const handler = createApiHandler({ YARD_MAIL_FILE: file }, { development: true });
      const adaKeyBody = { handle: "ada_yard", publicJwk: jwk("a") };
      const adaKeyRaw = JSON.stringify(adaKeyBody);
      const published = await call(
        handler,
        "POST",
        "/api/yards/messages/key",
        adaKeyBody,
        proof("POST", "/api/yards/messages/key", adaKeyRaw, adaKey),
      );
      expect(published.status).toBe(200);
      expect(published.body.storage).toBe("yard");
      const beauKeyBody = { handle: "beau_yard", publicJwk: jwk("b") };
      const beauKeyRaw = JSON.stringify(beauKeyBody);
      await call(
        handler,
        "POST",
        "/api/yards/messages/key",
        beauKeyBody,
        proof("POST", "/api/yards/messages/key", beauKeyRaw, beauKey),
      );

      const lookup = "/api/yards/messages/key?yard=tsu&handle=beau_yard";
      const found = await call(handler, "GET", lookup, undefined, proof("GET", lookup, "", adaKey));
      expect(found.body.publicJwk.y).toBe(jwk("b").y);

      const body = {
        yardId: "tsu",
        handle: "ada_yard",
        toHandle: "beau_yard",
        body: note,
      };
      const raw = JSON.stringify(body);
      const sent = await call(
        handler,
        "POST",
        "/api/yards/messages",
        body,
        proof("POST", "/api/yards/messages", raw, adaKey),
      );
      expect(sent.status).toBe(200);
      expect(sent.body.message.body).not.toContain("See you in the yard.");

      const restarted = createApiHandler({ YARD_MAIL_FILE: file }, { development: true });
      const readPath = "/api/yards/messages?yard=tsu&peer=ada_yard";
      const seen = await call(
        restarted,
        "GET",
        readPath,
        undefined,
        proof("GET", readPath, "", beauKey),
      );
      expect(seen.body.messages).toHaveLength(1);
      expect(seen.body.messages[0].body).toBe(note);
      expect(seen.body.messages[0].fromHandle).toBe("ada_yard");

      const hidden = "/api/yards/messages?yard=tsu&peer=ada_yard";
      const outsider = await call(
        restarted,
        "GET",
        hidden,
        undefined,
        proof("GET", hidden, "", caraKey),
      );
      expect(outsider.body.messages).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
