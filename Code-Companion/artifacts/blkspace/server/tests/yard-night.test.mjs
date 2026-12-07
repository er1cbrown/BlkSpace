import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { createApiHandler } from "../api.mjs";
import { createYardNight } from "../yard-night.mjs";

const ada = "ab".repeat(32);
const beau = "cd".repeat(32);
const cam = "ef".repeat(32);
const dee = "12".repeat(32);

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

describe("yard club night", () => {
  test("a full night waitlists the next guest and the pass stays free", () => {
    const night = createYardNight();
    const created = night.create(
      {
        communityId: "tsu",
        title: "Friday yard",
        startsAt: "2026-12-20T02:00:00.000Z",
        capacity: 1,
        ticketPriceWb: 40,
        handle: "ada_yard",
      },
      ada,
    );
    expect(created.event.ticketPriceWb).toBe(0);
    const id = created.event.id;
    const going = night.rsvp(
      { eventId: id, status: "going", handle: "beau_yard" },
      beau,
    );
    expect(going).toMatchObject({ status: "going", waitlisted: false });
    const again = night.rsvp(
      { eventId: id, status: "going", handle: "beau_yard" },
      beau,
    );
    expect(again.status).toBe("going");
    const interested = night.rsvp(
      { eventId: id, status: "interested", handle: "cam_yard" },
      cam,
    );
    expect(interested.status).toBe("interested");
    const wait = night.rsvp(
      { eventId: id, status: "going", handle: "dee_yard" },
      dee,
    );
    expect(wait).toMatchObject({ status: "waitlist", waitlisted: true });
    const listed = night.events("tsu", beau);
    expect(listed.events[0]).toMatchObject({
      goingCount: 1,
      waitlistCount: 1,
      userRsvp: "going",
      ticketPriceWb: 0,
    });
    expect(() =>
      night.create(
        {
          communityId: "tsu",
          title: "Other night",
          startsAt: "2026-12-21T02:00:00.000Z",
          handle: "ada_yard",
        },
        beau,
      ),
    ).toThrow(/another account/);
  });

  test("the night and the going count are still there after a restart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "yard-night-"));
    const file = path.join(dir, "night.json");
    const adaKey = generateSecretKey();
    const beauKey = generateSecretKey();
    try {
      const handler = createApiHandler({ YARD_NIGHT_FILE: file }, { development: true });
      const empty = await call(handler, "GET", "/api/yards/events?yard=tsu");
      expect(empty.status).toBe(200);
      expect(empty.body.events).toEqual([]);

      const adaBody = {
        communityId: "tsu",
        title: "Friday yard",
        description: "Meet at the student center.",
        location: "Student Center",
        startsAt: "2026-12-20T02:00:00.000Z",
        ticketPriceWb: 40,
        handle: "ada_yard",
      };
      const adaRaw = JSON.stringify(adaBody);
      const posted = await call(
        handler,
        "POST",
        "/api/yards/events",
        adaBody,
        proof("POST", "/api/yards/events", adaRaw, adaKey),
      );
      expect(posted.status).toBe(200);
      expect(posted.body.storage).toBe("yard");
      expect(posted.body.event.ticketPriceWb).toBe(0);
      const eventId = posted.body.event.id;

      const beauBody = { eventId, status: "going", handle: "beau_yard" };
      const beauRaw = JSON.stringify(beauBody);
      const rsvped = await call(
        handler,
        "POST",
        "/api/yards/rsvp",
        beauBody,
        proof("POST", "/api/yards/rsvp", beauRaw, beauKey),
      );
      expect(rsvped.status).toBe(200);
      expect(rsvped.body).toMatchObject({ status: "going", waitlisted: false });

      const again = await call(
        handler,
        "POST",
        "/api/yards/rsvp",
        beauBody,
        proof("POST", "/api/yards/rsvp", JSON.stringify(beauBody), beauKey),
      );
      expect(again.status).toBe(200);

      const lockedBody = {
        communityId: "tsu",
        title: "Stolen night",
        startsAt: "2026-12-21T02:00:00.000Z",
        handle: "ada_yard",
      };
      const locked = await call(
        handler,
        "POST",
        "/api/yards/events",
        lockedBody,
        proof("POST", "/api/yards/events", JSON.stringify(lockedBody), beauKey),
      );
      expect(locked.status).toBe(409);

      const beauView = await call(
        handler,
        "GET",
        "/api/yards/events?yard=tsu",
        null,
        proof("GET", "/api/yards/events?yard=tsu", "", beauKey),
      );
      expect(beauView.body.events).toHaveLength(1);
      expect(beauView.body.events[0]).toMatchObject({
        title: "Friday yard",
        goingCount: 1,
        userRsvp: "going",
        ticketPriceWb: 0,
      });

      const adaView = await call(
        handler,
        "GET",
        "/api/yards/events?yard=tsu",
        null,
        proof("GET", "/api/yards/events?yard=tsu", "", adaKey),
      );
      expect(adaView.body.events[0].goingCount).toBe(1);
      expect(adaView.body.events[0].userRsvp).toBe(null);

      const guests = await call(handler, "GET", `/api/yards/guests?eventId=${eventId}`);
      expect(guests.body.guests.map((row) => row.handle)).toEqual(["beau_yard"]);
      expect(guests.body.guests[0].paidWb).toBe(0);

      const restarted = createApiHandler({ YARD_NIGHT_FILE: file }, { development: true });
      const still = await call(restarted, "GET", "/api/yards/events?yard=tsu");
      expect(still.body.events).toMatchObject([
        { title: "Friday yard", goingCount: 1, ticketPriceWb: 0 },
      ]);

      const cancelBody = { eventId, handle: "beau_yard" };
      const cancelled = await call(
        restarted,
        "POST",
        "/api/yards/rsvp/cancel",
        cancelBody,
        proof("POST", "/api/yards/rsvp/cancel", JSON.stringify(cancelBody), beauKey),
      );
      expect(cancelled.status).toBe(200);
      const after = await call(restarted, "GET", "/api/yards/events?yard=tsu");
      expect(after.body.events[0].goingCount).toBe(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
