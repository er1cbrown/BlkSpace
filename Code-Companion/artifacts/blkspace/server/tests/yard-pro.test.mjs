import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { createApiHandler } from "../api.mjs";
import { createYardPro } from "../yard-pro.mjs";

const ada = "ab".repeat(32);
const beau = "cd".repeat(32);

function resume(extra = {}) {
  return {
    handle: "ada_yard",
    headline: "CS junior",
    openToWork: true,
    major: "Computer science",
    graduationYear: "2027",
    skills: ["TypeScript", "typescript"],
    experience: "Summer lab",
    portfolioUrl: "https://portfolio.example.test/ada",
    gpa: "3.80",
    gpaVisibility: "private",
    ...extra,
  };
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

describe("yard resume", () => {
  test("a private GPA stays off the page and a second save replaces the headline", () => {
    const pro = createYardPro();
    const saved = pro.save(resume(), ada);
    expect(saved.pro).toMatchObject({
      headline: "CS junior",
      major: "Computer science",
      graduationYear: "2027",
      skills: ["TypeScript"],
      portfolioUrl: "https://portfolio.example.test/ada",
      gpaVisibility: "private",
      openToWork: true,
    });
    expect(saved.pro.gpa).toBeUndefined();
    expect(saved.pro.pubkey).toBeUndefined();
    const replaced = pro.save(resume({ headline: "Research assistant" }), ada);
    expect(replaced.pro.headline).toBe("Research assistant");
    expect(pro.get("ada_yard").pro.headline).toBe("Research assistant");
    const listed = pro.save(
      resume({ gpa: "3.8", gpaVisibility: "public", headline: "Public page" }),
      ada,
    );
    expect(listed.pro.gpa).toBe("3.8");
    expect(() => pro.save(resume({ portfolioUrl: "data:text/html,hi" }), ada)).toThrow(
      /https portfolio/,
    );
    expect(() => pro.save(resume(), beau)).toThrow(/another account/);
  });

  test("two browsers still read the resume after a restart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-pro-"));
    const file = path.join(dir, "pro.json");
    const adaKey = generateSecretKey();
    const beauKey = generateSecretKey();
    try {
      const handler = createApiHandler({ YARD_PRO_FILE: file }, { development: true });
      const body = resume({ gpaVisibility: "public", gpa: "3.9" });
      const raw = JSON.stringify(body);
      const saved = await call(
        handler,
        "POST",
        "/api/yards/pro",
        body,
        proof("POST", "/api/yards/pro", raw, adaKey),
      );
      expect(saved.status).toBe(200);
      expect(saved.body.pro).toMatchObject({
        headline: "CS junior",
        gpa: "3.9",
        portfolioUrl: "https://portfolio.example.test/ada",
      });
      expect(saved.body.pro.pubkey).toBeUndefined();

      const seen = await call(handler, "GET", "/api/yards/pro?handle=ada_yard");
      expect(seen.body.pro.headline).toBe("CS junior");

      const stolen = resume();
      const blocked = await call(
        handler,
        "POST",
        "/api/yards/pro",
        stolen,
        proof("POST", "/api/yards/pro", JSON.stringify(stolen), beauKey),
      );
      expect(blocked.status).toBe(409);

      const restarted = createApiHandler({ YARD_PRO_FILE: file }, { development: true });
      const kept = await call(restarted, "GET", "/api/yards/pro?handle=ada_yard");
      expect(kept.body.pro).toMatchObject({
        headline: "CS junior",
        major: "Computer science",
        gpa: "3.9",
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
