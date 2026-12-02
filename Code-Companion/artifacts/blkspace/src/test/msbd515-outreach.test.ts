import { describe, expect, it } from "vitest";
import { listNotebooks, NOTEBOOK_STORE, saveNotebook } from "@/lib/homework-notebook";
import {
  MSBD515_HOMEWORK_HREF,
  MSBD515_NOTEBOOK_ID,
  empRecords,
  ensureMsbd515Notebook,
  msbd515Notebook,
} from "@/lib/clinyard/msbd515-outreach";

describe("MSBD 515 outreach desk", () => {
  it("keeps a short study notebook, not a filled exam", () => {
    const notebook = msbd515Notebook();
    expect(notebook.id).toBe(MSBD515_NOTEBOOK_ID);
    expect(notebook.cells.length).toBeGreaterThan(3);
    const text = notebook.cells.map((cell) => cell.source).join("\n");
    expect(text).toMatch(/HbA1c ≥ 9/);
    expect(text).toMatch(/MNAR/);
    expect(text).toMatch(/0\.015/);
    expect(text).toMatch(/patients.csv/);
    expect(text).toMatch(/visits.csv/);
    expect(empRecords().some((row) => row.last === "Davis")).toBe(true);
    expect(empRecords()).toHaveLength(10);
    expect(
      empRecords().find((row) => row.last === "Martinez")?.increased,
    ).toBeCloseTo(167475);
    expect(text).not.toMatch(/26%/);
    expect(
      notebook.cells.find((cell) => cell.id === "m515_combine")?.source.length,
    ).toBeLessThanOrEqual(8000);
    expect(MSBD515_HOMEWORK_HREF).toBe("/ide?program=msbd515");
  });

  it("replaces the old prompt-only desk with the combined cells", () => {
    localStorage.removeItem(NOTEBOOK_STORE);
    saveNotebook({
      id: MSBD515_NOTEBOOK_ID,
      title: "old",
      updatedAt: new Date().toISOString(),
      cells: [{ id: "m515_note", lang: "markdown", source: "old" }],
    });
    const next = ensureMsbd515Notebook();
    expect(next.cells.some((cell) => cell.id === "m515_combine")).toBe(true);
  });

  it("opens one outreach notebook in Homework", () => {
    localStorage.removeItem(NOTEBOOK_STORE);
    const first = ensureMsbd515Notebook();
    saveNotebook({ ...first, title: "edited" });
    const second = ensureMsbd515Notebook();
    expect(second.id).toBe(first.id);
    expect(second.title).toBe("edited");
    expect(
      listNotebooks().filter((row) => row.id === MSBD515_NOTEBOOK_ID),
    ).toHaveLength(1);
  });
});
