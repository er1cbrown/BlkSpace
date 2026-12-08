/**
 * Homework notebook for H1BAC morphology use cases.
 */
import {
  getNotebook,
  saveNotebook,
  type HomeworkNotebook,
} from "@/lib/homework-notebook";
import {
  H1BAC_HOMEWORK_HREF,
  H1BAC_NOTEBOOK,
  H1BAC_PY,
  H1BAC_REPO,
  renderH1bacRunTxt,
} from "@/lib/clinyard/h1bac-stats";

export const H1BAC_NOTEBOOK_ID = "nb_h1bac_morph";
export { H1BAC_HOMEWORK_HREF };

export function h1bacNotebook(): HomeworkNotebook {
  return {
    id: H1BAC_NOTEBOOK_ID,
    title: "H1BAC morphology desk",
    updatedAt: new Date().toISOString(),
    cells: [
      {
        id: "h1bac_md",
        lang: "markdown",
        source: [
          "# H1BAC — WDBC morphology (classical)",
          "",
          `[brca-morph](${H1BAC_REPO}) · [MSBD510 notebook](${H1BAC_NOTEBOOK})`,
          "",
          "**H1** larger `radius_mean` in malignant nuclei (size screen).",
          "**H2** `radius_mean` vs `texture_mean` — weak r; texture is not size.",
          "**H3** higher `concave_points_mean` (contour screen).",
          "",
          "Combined use: H1 ∧ H3 → study morphology concern. Not a diagnosis. Not a QPU.",
          "",
          "Put `wdbc.csv` from the GitHub repo in yard-share, then Run.",
        ].join("\n"),
      },
      {
        id: "h1bac_py",
        lang: "python",
        source: H1BAC_PY,
      },
      {
        id: "h1bac_run",
        lang: "markdown",
        source: ["## Saved house numbers", "", "```", renderH1bacRunTxt(), "```"].join(
          "\n",
        ),
      },
    ],
  };
}

export function ensureH1bacNotebook(): HomeworkNotebook {
  const existing = getNotebook(H1BAC_NOTEBOOK_ID);
  const text = existing?.cells.map((cell) => cell.source).join("\n") ?? "";
  if (existing && text.includes("concave_points_mean") && text.includes("H1BAC")) {
    return existing;
  }
  return saveNotebook(h1bacNotebook());
}
