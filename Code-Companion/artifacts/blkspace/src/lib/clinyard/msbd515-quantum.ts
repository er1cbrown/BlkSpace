/**
 * Use cases from ~/Desktop/project MSBD 515 (Eric Brown).
 * Rates from the APA figures. Kernel scores from the comparative docx.
 */

export const MSBD515_PROJECT = "/Users/ebrown63/Desktop/project";
export const MSBD515_QUANTUM_HREF = "/ide?program=msbd515";

/** Most recent visit with HbA1c. Figure: uncontrolled_by_insurance.png */
export const OUTREACH_RATES = [
  { insurance: "Private", pct: 9.9, n: 101 },
  { insurance: "Medicare", pct: 10.6, n: 179 },
  { insurance: "Medicaid", pct: 20.0, n: 65 },
  { insurance: "Uninsured", pct: 25.6, n: 39 },
] as const;

export const A1C_CUT = 9;
export const BMI_IQR_LOW = 14.8;
export const BMI_IQR_HIGH = 48.1;
export const BMI_N = 1028;
export const A1C_VISIT_N = 878;

export type QuantumModelRow = {
  name: string;
  accuracy: number;
  balanced: number;
  recall: number;
  caught: number;
  falseAlarms: number;
  kappa: number;
  quantum: boolean;
};

/** Same 119-patient / 16-uncontrolled split. Comparative analysis Table 1. */
export const KERNEL_MODELS: QuantumModelRow[] = [
  {
    name: "Equal-weight kernel",
    accuracy: 0.924,
    balanced: 0.719,
    recall: 0.438,
    caught: 7,
    falseAlarms: 0,
    kappa: 0.574,
    quantum: true,
  },
  {
    name: "Class-weighted kernel",
    accuracy: 0.882,
    balanced: 0.879,
    recall: 0.875,
    caught: 14,
    falseAlarms: 12,
    kappa: 0.6,
    quantum: true,
  },
  {
    name: "Trained qubit angles",
    accuracy: 0.849,
    balanced: 0.807,
    recall: 0.75,
    caught: 12,
    falseAlarms: 14,
    kappa: 0.486,
    quantum: true,
  },
  {
    name: "Class-weighted RBF",
    accuracy: 0.899,
    balanced: 0.889,
    recall: 0.875,
    caught: 14,
    falseAlarms: 10,
    kappa: 0.642,
    quantum: false,
  },
  {
    name: "Always controlled",
    accuracy: 0.866,
    balanced: 0.5,
    recall: 0,
    caught: 0,
    falseAlarms: 0,
    kappa: 0,
    quantum: false,
  },
];

export function outreachOrder(): typeof OUTREACH_RATES {
  return [...OUTREACH_RATES].sort((a, b) => b.pct - a.pct);
}

export function bestCatchModel(): QuantumModelRow {
  return KERNEL_MODELS.reduce((best, row) => {
    if (row.caught > best.caught) return row;
    if (row.caught === best.caught && row.falseAlarms < best.falseAlarms) {
      return row;
    }
    return best;
  });
}

export function renderMsbd515ApaRun(): string {
  const order = outreachOrder();
  const best = bestCatchModel();
  return [
    "MSBD 515 Desktop/project — APA figures + quantum comparison",
    "",
    `BMI visits n=${BMI_N}  IQR fences ${BMI_IQR_LOW}–${BMI_IQR_HIGH}`,
    `HbA1c visits n=${A1C_VISIT_N}  uncontrolled cutoff ${A1C_CUT}%`,
    "",
    "Use case 1 — outreach funds (most recent A1c, complete cases)",
    ...OUTREACH_RATES.map(
      (row) => `  ${row.insurance}: ${row.pct}%  (n=${row.n})`,
    ),
    `  Help first: ${order[0]!.insurance} then ${order[1]!.insurance}.`,
    "",
    "Use case 2 — BMI quality: drop or flag outside IQR fences (chart 1).",
    "Use case 3 — A1c histogram: screen at 9% (charts 2–3).",
    "",
    "Use case 4 — comparative analysis: 2-qubit kernel vs class-weighted RBF.",
    "  Same split, same two columns (glucose + BMI). Same catch count 14/16.",
    "  Equal-weight kernel: 7/16 caught, 0 false alarms (cautious screen).",
    "  Class-weighted kernel: 14/16, 12 false alarms.",
    `  RBF: 14/16, 10 FA, κ=${best.kappa}. Similar accuracy is the proof the comparison is usable.`,
    "  Rates pick the insurance group. The kernel/RBF pair scores people in the glucose–BMI plane.",
    "  Not a QPU care path. Not a claim that quantum is better.",
    "",
    "Sources: uncontrolled_by_insurance.png, bmi_histogram.png,",
    "  MSBD515_quantum_comparative_analysis.docx, MSBD515_quantum_findings.docx",
    "",
  ].join("\n");
}
