import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadYardPro, saveSharedPro } from "@/lib/yard-pro";

const hostedPost = vi.hoisted(() => vi.fn());
vi.mock("@/lib/hosted-api", () => ({ hostedPost }));

describe("yard resume", () => {
  beforeEach(() => {
    hostedPost.mockReset();
  });

  it("posts the resume fields for the signed-in handle", async () => {
    hostedPost.mockResolvedValue(Response.json({ ok: true, pro: { headline: "CS junior" } }));
    await saveSharedPro(
      "ada_yard",
      JSON.stringify({
        headline: "CS junior",
        openToWork: true,
        openToResearch: false,
        major: "Computer science",
        graduationYear: "2027",
        skills: ["TypeScript"],
        experience: "Summer lab",
        portfolioUrl: "https://portfolio.example.test/ada",
        gpa: "3.8",
        gpaVisibility: "private",
      }),
    );
    expect(hostedPost).toHaveBeenCalledWith("/api/yards/pro", {
      handle: "ada_yard",
      headline: "CS junior",
      openToWork: true,
      openToResearch: false,
      major: "Computer science",
      graduationYear: "2027",
      skills: ["TypeScript"],
      experience: "Summer lab",
      portfolioUrl: "https://portfolio.example.test/ada",
      gpa: "3.8",
      gpaVisibility: "private",
    });
  });

  it("shows the resume left by the other browser", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          ok: true,
          pro: {
            headline: "CS junior",
            major: "Computer science",
            gpaVisibility: "private",
            skills: ["TypeScript"],
          },
        }),
      ),
    );
    try {
      const pro = await loadYardPro("ada_yard");
      expect(pro).toMatchObject({ headline: "CS junior", major: "Computer science" });
      expect(pro?.gpa).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
