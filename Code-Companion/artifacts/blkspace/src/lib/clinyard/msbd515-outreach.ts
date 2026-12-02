/**
 * Combined class desk: Files I/O salaries + MSBD 515 glue patients+visits.
 * Toy rows only. Course CSVs and Canvas write-up stay with the student.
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
import csv
import io
from collections import defaultdict

EMP = """${EMP_LINES.join("\n")}
"""

def raise_salaries(text, rate=0.015):
    out = []
    for line in text.strip().splitlines():
        first, last, city, pay = line.split()
        new_pay = float(pay) + float(pay) * rate
        out.append(f"{first} {last} {city} {new_pay:.2f}")
    return out

print("increased.txt")
for row in raise_salaries(EMP):
    print(row)

PATIENTS = """patient_id,insurance,clinic
p1,Uninsured,North
p2,Medicaid,South
p3,Medicare,North
p4,Private,South
p5,Uninsured,South
p6,Medicaid,North
"""

VISITS = """patient_id,visit_date,hba1c,glucose
p1,2026-01-02,10.2,240
p1,2026-06-01,9.4,210
p2,2026-03-01,9.1,190
p3,2026-02-01,7.2,130
p4,2026-04-01,6.8,110
p5,2026-05-01,,280
p6,2026-01-15,8.0,160
p6,2026-07-01,9.0,175
"""

def rows(text):
    return list(csv.DictReader(io.StringIO(text)))

people = {row["patient_id"]: row for row in rows(PATIENTS)}
by_id = defaultdict(list)
for visit in rows(VISITS):
    by_id[visit["patient_id"]].append(visit)

print("combined last visit with a real A1c")
counts = defaultdict(lambda: {"n": 0, "high": 0})
for pid, person in people.items():
    visits = sorted(by_id[pid], key=lambda v: v["visit_date"])
    last = None
    for visit in visits:
        if visit["hba1c"].strip():
            last = visit
    if last is None:
        print(pid, person["insurance"], "no A1c (glucose", visits[-1]["glucose"] + ")")
        continue
    a1c = float(last["hba1c"])
    high = a1c >= 9
    counts[person["insurance"]]["n"] += 1
    counts[person["insurance"]]["high"] += int(high)
    print(pid, person["insurance"], "A1c", a1c, "uncontrolled" if high else "ok")

print("share A1c >= 9 (complete cases, toy data)")
for name in sorted(counts):
    n = counts[name]["n"]
    high = counts[name]["high"]
    share = high / n if n else 0
    print(f"{name}: {high}/{n} = {share:.0%}")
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
          "`emp.txt` on this desk is the **real assignment sample** (10 people). Diabetes glue still uses tiny demo visits until you drop Canvas `patients.csv` / `visits.csv` in the folder.",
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
          "Join on `patient_id`. Last visit with a real A1c. Junk (`-999`) is missing.",
          "p5 has glucose but no A1c — that is the MNAR hint (sicker, no lab).",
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
  if (existing && text.includes("Hannah Davis")) return existing;
  return saveNotebook(msbd515Notebook());
}
