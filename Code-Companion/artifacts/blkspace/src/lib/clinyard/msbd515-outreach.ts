/**
 * MSBD 515 diabetes outreach — study desk on BlkSpace Homework.
 * Course files stay on the student's machine. This is a prompt sheet, not a filled exam.
 */
import {
  getNotebook,
  saveNotebook,
  type HomeworkNotebook,
} from "@/lib/homework-notebook";

export const MSBD515_NOTEBOOK_ID = "nb_msbd515_outreach";
export const MSBD515_HOMEWORK_HREF = "/ide?program=msbd515";

export function msbd515Notebook(): HomeworkNotebook {
  return {
    id: MSBD515_NOTEBOOK_ID,
    title: "MSBD 515 diabetes outreach",
    updatedAt: new Date().toISOString(),
    cells: [
      {
        id: "m515_note",
        lang: "markdown",
        source: [
          "# Diabetes outreach (study desk)",
          "",
          "Two clinics. Leadership asks: in each **insurance** group, what share of **patients** has **HbA1c ≥ 9**? Where should outreach money go?",
          "",
          "Put `patients.csv` and `visits.csv` in this folder. Rename the class notebook with your name. Write **your** Markdown. This page is not the Canvas upload.",
          "",
          "Kid version: glue people + checkups. Count who is 9 or higher. Help the group with the biggest share.",
        ].join("\n"),
      },
      {
        id: "m515_load",
        lang: "python",
        source: [
          "from pathlib import Path",
          "",
          "patients_path = Path(\"patients.csv\")",
          "visits_path = Path(\"visits.csv\")",
          "print(\"patients\", patients_path.exists())",
          "print(\"visits\", visits_path.exists())",
        ].join("\n"),
      },
      {
        id: "m515_clean",
        lang: "markdown",
        source: [
          "## Clean before you count",
          "",
          "- Same spelling for `patient_id`, sex, insurance.",
          "- Junk labs (`-1`, `999`, `-999`, `0` SBP) → missing, not real.",
          "- One unit for glucose (mg/dL) and weight (kg).",
          "- One visit per person (last visit with a real A1c is a fair default).",
          "- Uncontrolled flag: `hba1c >= 9`.",
        ].join("\n"),
      },
      {
        id: "m515_py",
        lang: "python",
        source: [
          "# After you load with pandas:",
          "# patients = pd.read_csv(\"patients.csv\")",
          "# visits = pd.read_csv(\"visits.csv\")",
          "# merged = visits.merge(patients, on=\"patient_id\", how=\"inner\")",
          "# last = merged.sort_values(\"visit_date\").groupby(\"patient_id\").tail(1)",
          "# last[\"uncontrolled\"] = last[\"hba1c\"] >= 9",
          "# last.groupby(\"insurance\")[\"uncontrolled\"].mean()",
          "print(\"load the CSVs, then uncomment the lines above\")",
        ].join("\n"),
      },
      {
        id: "m515_mnar",
        lang: "markdown",
        source: [
          "## MNAR (say it in your own words on Canvas)",
          "",
          "**MCAR** — blanks by accident.",
          "**MAR** — blanks follow things we already see (insurance, clinic).",
          "**MNAR** — blanks follow the missing number itself.",
          "",
          "If people **without** A1c have **higher glucose**, the missing A1c was probably worse. Uninsured / rural often skip the lab. Counting only complete rows **undercounts** the groups that need help.",
        ].join("\n"),
      },
      {
        id: "m515_boss",
        lang: "markdown",
        source: [
          "## What you tell leadership",
          "",
          "A table: insurance group, n, share with A1c ≥ 9.",
          "One sentence: which group (and clinic, if asked) gets outreach funds.",
          "One caveat: missing A1c is probably MNAR, so the real rates are at least as high as your table.",
          "",
          "Turn in: Restart & Run All, then the `.ipynb` **and** HTML/PDF on Canvas. Not this BlkSpace file.",
        ].join("\n"),
      },
    ],
  };
}

export function ensureMsbd515Notebook(): HomeworkNotebook {
  const existing = getNotebook(MSBD515_NOTEBOOK_ID);
  if (existing) return existing;
  return saveNotebook(msbd515Notebook());
}
