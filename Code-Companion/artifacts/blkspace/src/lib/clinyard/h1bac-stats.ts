/**
 * H1BAC use cases from er1cbrown/brca-morph (MSBD 510 WDBC).
 * Classical morphology stats. Not a QPU path.
 */

export const H1BAC_REPO = "https://github.com/er1cbrown/brca-morph";
export const H1BAC_NOTEBOOK =
  "https://github.com/er1cbrown/brca-morph/blob/main/MSBD510_Breast_Cancer.ipynb";
export const H1BAC_HOMEWORK_HREF = "/ide?program=h1bac";

/** WDBC complete cases from brca-morph/wdbc.csv (569 rows). */
export const WDBC_GROUPS = {
  malignant: { n: 212 },
  benign: { n: 357 },
  radius_mean: {
    mMean: 17.46283,
    bMean: 12.14652,
    mSd: 3.20397,
    bSd: 1.78051,
    t: 22.2088,
  },
  texture_mean: {
    mMean: 21.60491,
    bMean: 17.91476,
    mSd: 3.77947,
    bSd: 3.99512,
    t: 11.0221,
  },
  concave_points_mean: {
    mMean: 0.08799,
    bMean: 0.02572,
    mSd: 0.03437,
    bSd: 0.01591,
    t: 24.8448,
  },
  radius_texture_r: {
    all: 0.32378,
    malignant: 0.10652,
    benign: -0.03715,
  },
} as const;

/** Midpoint of H1 / H3 group means — study flags, not a diagnosis. */
export const H1_RADIUS_CUT = 14.8;
export const H3_CONCAVE_CUT = 0.0569;

export type MorphCase = {
  id: string;
  radius_mean: number;
  texture_mean: number;
  concave_points_mean: number;
};

export type MorphFlag = {
  h1_size: boolean;
  h3_contour: boolean;
  concern: boolean;
  note: string;
};

export const STUDY_CASES: MorphCase[] = [
  { id: "A", radius_mean: 12.15, texture_mean: 17.9, concave_points_mean: 0.026 },
  { id: "B", radius_mean: 17.46, texture_mean: 21.6, concave_points_mean: 0.088 },
  { id: "C", radius_mean: 20.57, texture_mean: 17.77, concave_points_mean: 0.07 },
  { id: "D", radius_mean: 13.54, texture_mean: 14.36, concave_points_mean: 0.048 },
];

export function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

export function sampleSd(xs: number[]): number {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}

export function welchT(a: number[], b: number[]): number {
  const na = a.length;
  const nb = b.length;
  const ma = mean(a);
  const mb = mean(b);
  const va = sampleSd(a) ** 2;
  const vb = sampleSd(b) ** 2;
  return (ma - mb) / Math.sqrt(va / na + vb / nb);
}

export function pearson(xs: number[], ys: number[]): number {
  const mx = mean(xs);
  const my = mean(ys);
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < xs.length; i++) {
    const a = xs[i]! - mx;
    const b = ys[i]! - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  return num / Math.sqrt(dx * dy);
}

/** H1 + H3 study flags. Texture (H2) is not a size proxy. */
export function flagMorph(row: MorphCase): MorphFlag {
  const h1_size = row.radius_mean > H1_RADIUS_CUT;
  const h3_contour = row.concave_points_mean > H3_CONCAVE_CUT;
  const concern = h1_size && h3_contour;
  const note = concern
    ? "Study: large radius and irregular contour (H1∧H3). Not a diagnosis."
    : h1_size
      ? "Study: radius above H1 midpoint. Contour not over H3 cut."
      : h3_contour
        ? "Study: contour over H3 cut. Radius not over H1 cut."
        : "Study: both H1 radius and H3 contour under midpoints.";
  return { h1_size, h3_contour, concern, note };
}

export function renderH1bacRunTxt(): string {
  const g = WDBC_GROUPS;
  return [
    "BlkSpace H1BAC — brca-morph WDBC use cases (classical)",
    H1BAC_REPO,
    "569 FNA nuclei. M=212 B=357. scipy-style Welch / Pearson.",
    "",
    "H1 radius_mean  malignant larger than benign?",
    `  M ${g.radius_mean.mMean.toFixed(3)} (sd ${g.radius_mean.mSd.toFixed(3)})  B ${g.radius_mean.bMean.toFixed(3)} (sd ${g.radius_mean.bSd.toFixed(3)})  t=${g.radius_mean.t.toFixed(2)}`,
    `  Use: size screen. Cut at midpoint ${H1_RADIUS_CUT}.`,
    "",
    "H2 radius_mean vs texture_mean  linear r?",
    `  r all=${g.radius_texture_r.all.toFixed(3)}  r M=${g.radius_texture_r.malignant.toFixed(3)}  r B=${g.radius_texture_r.benign.toFixed(3)}`,
    "  Use: texture is not a size proxy. Do not swap H2 for H1.",
    "",
    "H3 concave_points_mean  malignant more irregular?",
    `  M ${g.concave_points_mean.mMean.toFixed(4)}  B ${g.concave_points_mean.bMean.toFixed(4)}  t=${g.concave_points_mean.t.toFixed(2)}`,
    `  Use: contour screen. Cut at midpoint ${H3_CONCAVE_CUT}.`,
    "",
    "Combined study rule: H1 size AND H3 contour → morphology concern card.",
    "Not a QPU job. Not RCSB PDB. Not a clinical device.",
    "",
  ].join("\n");
}

export const H1BAC_PY = `
from pathlib import Path
import csv, math, statistics

root = Path(".")
path = root / "wdbc.csv"
if not path.exists():
    path = root / "wdbc-slim.csv"
print("csv", path.exists(), path)

def rows():
    with path.open(newline="", encoding="utf-8") as handle:
        return list(csv.DictReader(handle))

def col(name):
    data = rows()
    key = name if name in data[0] else name.replace(" ", "_")
    M, B = [], []
    for row in data:
        d = (row.get("diagnosis") or "").upper()
        v = float(row[key])
        (M if d.startswith("M") else B).append(v)
    return M, B

def welch(a, b):
    na, nb = len(a), len(b)
    ma, mb = statistics.mean(a), statistics.mean(b)
    sa, sb = statistics.stdev(a), statistics.stdev(b)
    t = (ma - mb) / math.sqrt(sa**2 / na + sb**2 / nb)
    print(f"nM={na} nB={nb} meanM={ma:.4f} meanB={mb:.4f} t={t:.2f}")

print("H1 radius_mean")
welch(*col("radius_mean"))
print("H3 concave_points_mean")
welch(*col("concave_points_mean"))
print("H2: texture is not a size proxy — see h1bac-run.txt r by diagnosis")
`.trim();
