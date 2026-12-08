import { describe, expect, it } from "vitest";
import {
  CLINYARD_SHARE,
  GITHUB_SHARE,
  MSBD515_SHELF,
  PAST_PROJECTS,
  filesByKind,
} from "@/lib/clinyard/project-shelf";

describe("ClinYard project shelf", () => {
  it("lists I/O assignment and clinic CSVs on the msbd515 share", () => {
    expect(CLINYARD_SHARE).toBe("/yard-share/clinyard/msbd515");
    const names = MSBD515_SHELF.map((row) => row.name);
    expect(names).toContain("emp.txt");
    expect(names).toContain("salary_increase.py");
    expect(names).toContain("patients.csv");
    expect(names).toContain("MSBD515_quantum_comparative_analysis.docx");
    expect(filesByKind("io")).toHaveLength(3);
  });

  it("lists GitHub and Desktop past projects on the yard", () => {
    expect(GITHUB_SHARE).toBe("/yard-share/clinyard/github");
    const names = PAST_PROJECTS.map((row) => row.name);
    expect(names.some((n) => n.includes("BiostatsPython"))).toBe(true);
    expect(names.some((n) => n.includes("brca-morph"))).toBe(true);
    expect(names.some((n) => n.includes("tsu-software"))).toBe(true);
    expect(names.some((n) => n.includes("py-biostats"))).toBe(true);
    expect(names.some((n) => n.includes("TCP"))).toBe(true);
    expect(names.some((n) => n.includes("WHOISYOU"))).toBe(true);
    expect(PAST_PROJECTS.length).toBeGreaterThan(10);
  });
});

