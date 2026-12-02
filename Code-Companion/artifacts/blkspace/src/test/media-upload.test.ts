import { describe, expect, it } from "vitest";
import {
  MEDIA_ACCEPT_VIDEO,
  MAX_VIDEOS_PER_POST,
  mediaKindFromFile,
  isAllowedUpload,
} from "@/lib/media-upload";

describe("twitter-style video attach", () => {
  it("treats mp4/mov/webm as video", () => {
    expect(mediaKindFromFile({ name: "clip.mp4", type: "video/mp4" })).toBe(
      "video",
    );
    expect(mediaKindFromFile({ name: "clip.MOV", type: "" })).toBe("video");
    expect(mediaKindFromFile({ name: "x.webm", type: "video/webm" })).toBe(
      "video",
    );
  });

  it("one video per wall post (X-style)", () => {
    expect(MAX_VIDEOS_PER_POST).toBe(1);
    expect(MEDIA_ACCEPT_VIDEO).toMatch(/video\/mp4/);
  });

  it("rejects SVG images for shared posts", () => {
    const file = new File(["<svg />"], "unsafe.svg", {
      type: "image/svg+xml",
    });
    expect(isAllowedUpload(file).ok).toBe(false);
  });

  it("rejects a MIME type that does not match the extension", () => {
    const file = new File(["not an image"], "clip.mp4", {
      type: "image/jpeg",
    });
    expect(isAllowedUpload(file).ok).toBe(false);
  });

  it("accepts a phone mov that Windows labels as mp4", () => {
    const file = new File(["qt"], "IMG_6755.MOV", { type: "video/mp4" });
    expect(isAllowedUpload(file).ok).toBe(true);
    expect(mediaKindFromFile(file)).toBe("video");
  });

  it("allows a 400 MB clip and 3gp / nameless video", () => {
    const big = new File(["x"], "big.mp4", { type: "video/mp4" });
    Object.defineProperty(big, "size", { value: 400 * 1024 * 1024 });
    expect(isAllowedUpload(big).ok).toBe(true);
    const three = new File(["x"], "clip.3gp", { type: "video/3gpp" });
    expect(isAllowedUpload(three).ok).toBe(true);
    expect(mediaKindFromFile(three)).toBe("video");
    const nameless = new File(["x"], "clip", { type: "video/mp4" });
    expect(isAllowedUpload(nameless).ok).toBe(true);
  });

  it("rejects video over 2GB", () => {
    const file = new File(["x"], "big.mp4", { type: "video/mp4" });
    Object.defineProperty(file, "size", { value: 2 * 1024 * 1024 * 1024 + 1 });
    const check = isAllowedUpload(file);
    expect(check.ok).toBe(false);
  });
});
