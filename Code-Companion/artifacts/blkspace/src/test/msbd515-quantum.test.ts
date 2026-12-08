import { describe, expect, it } from "vitest";
import {
  KERNEL_MODELS,
  OUTREACH_RATES,
  bestCatchModel,
  outreachOrder,
  renderMsbd515ApaRun,
} from "@/lib/clinyard/msbd515-quantum";

describe("MSBD 515 Desktop/project use cases", () => {
  it("funds Uninsured then Medicaid from the APA bars", () => {
    const order = outreachOrder();
    expect(order[0]?.insurance).toBe("Uninsured");
    expect(order[0]?.pct).toBe(25.6);
    expect(order[1]?.insurance).toBe("Medicaid");
    expect(OUTREACH_RATES.find((r) => r.insurance === "Private")?.pct).toBe(9.9);
  });

  it("picks class-weighted RBF as best catch/alarm tradeoff", () => {
    const best = bestCatchModel();
    expect(best.name).toBe("Class-weighted RBF");
    expect(best.caught).toBe(14);
    expect(best.falseAlarms).toBe(10);
    expect(best.quantum).toBe(false);
  });

  it("keeps the equal-weight kernel as the zero-false-alarm screen", () => {
    const eq = KERNEL_MODELS.find((m) => m.name.startsWith("Equal"));
    expect(eq?.caught).toBe(7);
    expect(eq?.falseAlarms).toBe(0);
    expect(eq?.quantum).toBe(true);
  });

  it("writes APA numbers into the house run sheet", () => {
    const text = renderMsbd515ApaRun();
    expect(text).toMatch(/25\.6%/);
    expect(text).toMatch(/IQR fences 14\.8–48\.1/);
    expect(text).toMatch(/Same catch count 14\/16/);
    expect(text).toMatch(/comparative/);
  });
});
