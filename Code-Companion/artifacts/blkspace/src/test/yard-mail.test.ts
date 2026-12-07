import { webcrypto } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { listThreadMessages, prepareDmKey, sendSecureDm } from "@/lib/secure-dm";

const hostedPost = vi.hoisted(() => vi.fn());
vi.mock("@/lib/hosted-api", () => ({ hostedPost }));

beforeAll(() => {
  if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
  }
});

describe("private yard note", () => {
  beforeEach(() => {
    localStorage.clear();
    hostedPost.mockReset();
    hostedPost.mockResolvedValue(
      Response.json({
        ok: true,
        message: {
          id: "dm_1",
          threadId: "ada::beau",
          fromHandle: "ada",
          toHandle: "beau",
          body: "stored",
          phiAck: true,
          ethicalAck: true,
          createdAt: "2026-12-06T00:00:00.000Z",
        },
      }),
    );
  });

  it("publishes this handle with the message key", async () => {
    localStorage.setItem("blkspace_handle", "ada");
    await prepareDmKey();
    expect(hostedPost).toHaveBeenCalledWith(
      "/api/yards/messages/key",
      expect.objectContaining({
        handle: "ada",
        publicJwk: expect.objectContaining({ kty: "EC", crv: "P-256" }),
      }),
    );
  });

  it("sends the handle with the private note", async () => {
    localStorage.setItem("blkspace_handle", "ada");
    localStorage.setItem("blkspace_ethics_ack_v1", JSON.stringify({ ok: true }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 503 })),
    );
    try {
      await sendSecureDm({
        toHandle: "beau",
        body: "See you in the yard.",
        phiAck: true,
        ethicalAck: true,
      });
    } finally {
      vi.unstubAllGlobals();
    }
    expect(hostedPost).toHaveBeenCalledWith(
      "/api/yards/messages",
      expect.objectContaining({
        handle: "ada",
        toHandle: "beau",
        yardId: "tsu",
        body: "See you in the yard.",
      }),
    );
  });

  it("shows a note left by the other browser", async () => {
    localStorage.setItem("blkspace_handle", "beau");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).includes("peer=")) {
          return Response.json({
            ok: true,
            messages: [
              {
                id: "dm_4",
                threadId: "tsu:ada:beau",
                fromHandle: "ada",
                toHandle: "beau",
                body: "See you in the yard.",
                phiAck: true,
                ethicalAck: true,
                createdAt: "2026-12-06T00:00:00.000Z",
              },
            ],
          });
        }
        return Response.json({ ok: true, threads: [] });
      }),
    );
    try {
      await expect(listThreadMessages("ada", "tsu")).resolves.toMatchObject([
        { fromHandle: "ada", body: "See you in the yard." },
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
