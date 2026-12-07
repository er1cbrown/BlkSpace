import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createYardEvent,
  listYardEvents,
  rsvpYardEvent,
} from "@/lib/yard-events";

const hostedPost = vi.hoisted(() => vi.fn());
vi.mock("@/lib/hosted-api", () => ({ hostedPost }));

describe("yard club night", () => {
  beforeEach(() => {
    localStorage.clear();
    hostedPost.mockReset();
  });

  it("sends the handle with the night and the going", async () => {
    localStorage.setItem("blkspace_handle", "ada_yard");
    hostedPost.mockResolvedValueOnce(
      Response.json({
        ok: true,
        event: {
          id: 1,
          communityId: "tsu",
          title: "Friday yard",
          description: "",
          location: "Student Center",
          startsAt: "2026-12-20T02:00:00.000Z",
          createdBy: "ada_yard",
          createdByDisplayName: "ada_yard",
          rsvpCount: 0,
          goingCount: 0,
          ticketPriceWb: 0,
        },
      }),
    );
    await createYardEvent({
      communityId: "tsu",
      title: "Friday yard",
      description: "",
      location: "Student Center",
      startsAt: "2026-12-20T02:00:00.000Z",
      ticketPriceWb: 40,
    });
    expect(hostedPost).toHaveBeenCalledWith(
      "/api/yards/events",
      expect.objectContaining({
        communityId: "tsu",
        title: "Friday yard",
        handle: "ada_yard",
      }),
    );

    localStorage.setItem("blkspace_handle", "beau_yard");
    hostedPost.mockResolvedValueOnce(
      Response.json({
        ok: true,
        rsvped: true,
        status: "going",
        waitlisted: false,
      }),
    );
    await rsvpYardEvent(1, "going");
    expect(hostedPost).toHaveBeenLastCalledWith(
      "/api/yards/rsvp",
      expect.objectContaining({
        eventId: 1,
        status: "going",
        handle: "beau_yard",
      }),
    );
  });

  it("shows the other browser's night and going count", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          ok: true,
          events: [
            {
              id: 1,
              communityId: "tsu",
              title: "Friday yard",
              goingCount: 1,
              ticketPriceWb: 0,
              createdBy: "ada_yard",
            },
          ],
        }),
      ),
    );
    try {
      const events = await listYardEvents("tsu");
      expect(events).toMatchObject([
        { title: "Friday yard", goingCount: 1, ticketPriceWb: 0 },
      ]);
      expect(events.some((row) => String(row.title).includes("Tiger Service"))).toBe(
        false,
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
