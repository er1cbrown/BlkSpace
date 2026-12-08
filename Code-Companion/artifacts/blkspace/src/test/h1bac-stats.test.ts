import { describe, expect, it } from "vitest";
import {
  H1_RADIUS_CUT,
  STUDY_CASES,
  flagMorph,
  mean,
  pearson,
  welchT,
} from "@/lib/clinyard/h1bac-stats";

describe("H1BAC morphology use cases", () => {
  it("flags H1∧H3 concern on the malignant-mean case", () => {
    const flag = flagMorph(STUDY_CASES[1]!);
    expect(flag.h1_size).toBe(true);
    expect(flag.h3_contour).toBe(true);
    expect(flag.concern).toBe(true);
  });

  it("leaves the benign-mean case under both cuts", () => {
    const flag = flagMorph(STUDY_CASES[0]!);
    expect(flag.concern).toBe(false);
    expect(flag.h1_size).toBe(false);
    expect(STUDY_CASES[0]!.radius_mean).toBeLessThan(H1_RADIUS_CUT);
  });

  it("does not use texture in the flag (H2)", () => {
    const a = flagMorph({
      id: "t",
      radius_mean: 17,
      texture_mean: 10,
      concave_points_mean: 0.09,
    });
    const b = flagMorph({
      id: "t2",
      radius_mean: 17,
      texture_mean: 40,
      concave_points_mean: 0.09,
    });
    expect(a.concern).toBe(b.concern);
  });

  it("welch t is large when groups separate", () => {
    const a = [17, 18, 19, 16, 20];
    const b = [12, 11, 13, 12, 12];
    expect(welchT(a, b)).toBeGreaterThan(5);
    expect(mean(a)).toBeGreaterThan(mean(b));
  });

  it("pearson is near 0 for uncorrelated noise-like pairs", () => {
    const xs = [1, 2, 3, 4, 5];
    const ys = [2, 1, 2, 1, 2];
    expect(Math.abs(pearson(xs, ys))).toBeLessThan(0.3);
  });
});
