/**
 * Combined class desk: emp.txt + yard-share patients.csv / visits.csv.
 * Canvas write-up stays with the student.
 */
import {
  getNotebook,
  saveNotebook,
  type HomeworkNotebook,
} from "@/lib/homework-notebook";

export const MSBD515_NOTEBOOK_ID = "nb_msbd515_outreach";
export const MSBD515_HOMEWORK_HREF = "/ide?program=msbd515";

/** Assignment emp.txt sample (four words: first last city salary). */
export const EMP_LINES = [
  "Alice Smith New-York 75000",
  "Bob Johnson Chicago 120000",
  "Charlie Williams Los-Angeles 95000",
  "Diana Brown Houston 180000",
  "Ethan Jones Phoenix 62000",
  "Fiona Garcia Philadelphia 145000",
  "George Miller San-Diego 88000",
  "Hannah Davis Dallas 210000",
  "Ian Rodriguez Austin 115000",
  "Jessica Martinez San-Jose 165000",
] as const;

export type EmpRow = {
  first: string;
  last: string;
  city: string;
  salary: number;
  increased: number;
};

export function parseEmpLine(line: string, rate = 0.015): EmpRow | null {
  const parts = line.trim().split(/\s+/);
  if (parts.length !== 4) return null;
  const salary = Number(parts[3]);
  if (!Number.isFinite(salary)) return null;
  return {
    first: parts[0]!,
    last: parts[1]!,
    city: parts[2]!,
    salary,
    increased: salary + salary * rate,
  };
}

export function empRecords(rate = 0.015): EmpRow[] {
  return EMP_LINES.map((line) => parseEmpLine(line, rate)).filter(
    (row): row is EmpRow => row !== null,
  );
}

export function empFileBody(): string {
  return EMP_LINES.join("\n") + "\n";
}

export function increasedFileBody(rate = 0.015): string {
  return (
    empRecords(rate)
      .map(
        (row) =>
          `${row.first} ${row.last} ${row.city} ${row.increased.toFixed(2)}`,
      )
      .join("\n") + "\n"
  );
}

const COMBINE_PY = `
from collections import defaultdict
from pathlib import Path
import csv

JUNK = {-1, 999, -999, 9999}

def num(raw):
    text = str(raw or "").strip()
    if not text:
        return None
    try:
        value = float(text)
    except ValueError:
        return None
    if value in JUNK:
        return None
    return value

def table(path):
    with path.open(newline="", encoding="utf-8") as handle:
        return list(csv.DictReader(handle))

root = Path(".")
emp_path = root / "emp.txt"
print("emp.txt", emp_path.exists(), "lines", sum(1 for _ in emp_path.open()) if emp_path.exists() else 0)

patients = table(root / "patients.csv")
visits = table(root / "visits.csv")
print("patients", len(patients), "visits", len(visits))

people = {}
for row in patients:
    pid = (row.get("patient_id") or "").strip()
    if pid:
        people[pid] = row

by_id = defaultdict(list)
for row in visits:
    by_id[(row.get("patient_id") or "").strip()].append(row)

counts = defaultdict(lambda: {"n": 0, "high": 0, "missing": 0})
for pid, person in people.items():
    ins = (person.get("insurance") or "unknown").strip().title() or "Unknown"
    ordered = sorted(by_id[pid], key=lambda row: row.get("visit_date") or "")
    last = None
    for row in ordered:
        if num(row.get("hba1c")) is not None:
            last = row
    if last is None:
        counts[ins]["missing"] += 1
        continue
    a1c = num(last.get("hba1c"))
    counts[ins]["n"] += 1
    counts[ins]["high"] += int(a1c >= 9)

print("last real A1c, share >= 9 (complete cases)")
for name in sorted(counts):
    n = counts[name]["n"]
    high = counts[name]["high"]
    miss = counts[name]["missing"]
    share = high / n if n else 0
    print(f"{name}: {high}/{n} = {share:.0%}  missing A1c {miss}")
`.trim();

export function msbd515Notebook(): HomeworkNotebook {
  return {
    id: MSBD515_NOTEBOOK_ID,
    title: "Class desk: salaries + diabetes",
    updatedAt: new Date().toISOString(),
    cells: [
      {
        id: "m515_note",
        lang: "markdown",
        source: [
          "# Combined class desk",
          "",
          "**Files I/O:** raise every salary in emp.txt by 1.5%, write increased.txt.",
          "**MSBD 515:** glue people + checkups. Share with **HbA1c ≥ 9** by insurance. Help that group.",
          "",
          "`emp.txt`, `patients.csv`, and `visits.csv` live in yard-share. Homework Run uses that folder. Canvas still wants your own notebook.",
        ].join("\n"),
      },
      {
        id: "m515_emp",
        lang: "markdown",
        source: [
          "## Part A — emp.txt",
          "",
          "Four words per line: first last city salary.",
          "Ask for the path until the file opens (try/except loop).",
          "new salary = old + old × 0.015.",
        ].join("\n"),
      },
      {
        id: "m515_clean",
        lang: "markdown",
        source: [
          "## Part B — combine patients + visits",
          "",
          "Join `patients.csv` + `visits.csv` on `patient_id`. Last visit with a real A1c. Junk (`-999`, `999`) is missing.",
        ].join("\n"),
      },
      {
        id: "m515_combine",
        lang: "python",
        source: COMBINE_PY,
      },
      {
        id: "m515_mnar",
        lang: "markdown",
        source: [
          "## MNAR",
          "",
          "Blanks follow the missing number. If no A1c and glucose is high, the missing A1c was probably worse. Counting only complete rows undercounts Uninsured.",
        ].join("\n"),
      },
      {
        id: "m515_boss",
        lang: "markdown",
        source: [
          "## Canvas",
          "",
          "Restart & Run All on **your** notebook. Upload `.ipynb` + HTML/PDF.",
          "Use this desk to see glue + 1.5% raise. Write the why in your own words.",
        ].join("\n"),
      },
    ],
  };
}

export function ensureMsbd515Notebook(): HomeworkNotebook {
  const existing = getNotebook(MSBD515_NOTEBOOK_ID);
  const text = existing?.cells.map((cell) => cell.source).join("\n") ?? "";
  if (existing && text.includes("patients.csv") && text.includes("visits.csv")) {
    return existing;
  }
  return saveNotebook(msbd515Notebook());
}
