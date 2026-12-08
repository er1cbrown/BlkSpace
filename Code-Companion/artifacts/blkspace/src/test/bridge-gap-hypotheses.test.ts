import { describe, expect, it } from "vitest";
import {
  GAP_HYPOTHESES,
  GAPS_HREF,
  gapsNotebook,
  renderGapHypothesesTxt,
} from "@/lib/clinyard/bridge-gap-hypotheses";

describe("merged gap hypotheses", () => {
  it("holds Homegroup, sendme, A1c, and quantum in one list", () => {
    expect(GAP_HYPOTHESES.map((row) => row.id)).toEqual([
      "H1",
      "H2",
      "H3",
      "H4",
      "H5",
      "H6",
    ]);
    const text = renderGapHypothesesTxt();
    expect(text).toMatch(/yard-dav/);
    expect(text).toMatch(/sendme-iroh-transfer/);
    expect(text).toMatch(/amalgamation-feature-gap/);
    expect(text).toMatch(/uncontrolled_by_insurance/);
    expect(text).toMatch(/msbd515-quantum/);
    expect(GAP_HYPOTHESES.every((row) => row.source.includes("/"))).toBe(true);
    expect(GAPS_HREF).toBe("/ide?program=gaps");
    expect(gapsNotebook().cells[0]?.source).toMatch(/Merge/);
  });
});
