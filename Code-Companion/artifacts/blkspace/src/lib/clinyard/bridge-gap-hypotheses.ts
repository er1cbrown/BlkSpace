/**
 * One table: house file bridge, sendme vs DAV, internal-medicine
 * precision care vs quantum. Hypotheses we can test, not slogans.
 */
import {
  getNotebook,
  saveNotebook,
  type HomeworkNotebook,
} from "@/lib/homework-notebook";

export const GAPS_NOTEBOOK_ID = "nb_bridge_gaps";
export const GAPS_HREF = "/ide?program=gaps";

export type GapHypothesis = {
  id: string;
  gap: string;
  hypothesis: string;
  bridge: string;
  test: string;
  not: string;
};

export const GAP_HYPOTHESES: GapHypothesis[] = [
  {
    id: "H1",
    gap: "Win8 Homegroup does not join Win10",
    hypothesis:
      "If both PCs map BlkSpace /dav, they share one folder without Homegroup or Samba.",
    bridge: "http://HOST:24442/dav  and  \\\\HOST@24442\\DavWWWRoot\\dav",
    test: "Copy a file on Win8 DAV; it appears on Win10 DAV and /yard-share/.",
    not: "Control Panel Homegroup on Windows 10",
  },
  {
    id: "H2",
    gap: "Sendme is a ticket, not a drive letter",
    hypothesis:
      "Sendme moves one blob (iroh). DAV is the house library. Same yard-share pile can feed both.",
    bridge: "WeixNet Sendme card + /dav. Optional WEIXNET_OUTBOX=yard-share.",
    test: "sendme on PATH; ticket receive equals the DAV file bytes.",
    not: "sendme as a Homegroup replacement in Explorer",
  },
  {
    id: "H3",
    gap: "Internal medicine precision vs missing labs",
    hypothesis:
      "Uncontrolled diabetes (HbA1c ≥ 9) is worse in uninsured/Medicaid, and missing A1c is MNAR, so the true gap is larger than complete-case tables.",
    bridge: "MSBD 515 desk: /ide?program=msbd515  yard-share patients.csv + visits.csv",
    test: "Last real A1c by insurance + missingness by payer (already run on this host).",
    not: "A quantum computer choosing insulin",
  },
  {
    id: "H4",
    gap: "Quantum computing vs clinic precision medicine",
    hypothesis:
      "QPUs may help small-molecule simulation later. They do not close IM gaps (access, labs, outreach). Quantum-inspired GPU code is still classical.",
    bridge: "Keep quantum on the study desk. Keep clinic on A1c + insurance + MNAR.",
    test: "No QPU in the care path. Papers stay in research; MSBD numbers stay in the notebook.",
    not: "Quantum EHR / quantum diagnosis",
  },
  {
    id: "H5",
    gap: "Win8 libraries sit on Homegroup; BlkSpace sits on the host",
    hypothesis:
      "Copy Win8 Homegroup libraries into /dav (BlkSpace file sharing). Win10 reads the same share. Homegroup PIN stays Win8↔Win8.",
    bridge: "Built-in /dav PUT/PROPFIND. Samba is optional.",
    test: "PUT /dav/from-win8.txt then GET from the other PC.",
    not: "Mounting //WIN8/Users unless someone still wants cifs",
  },
];

export function renderGapHypothesesTxt(): string {
  return [
    "BlkSpace — merged bridge / gap / hypotheses",
    "",
    ...GAP_HYPOTHESES.flatMap((row) => [
      `${row.id}  GAP: ${row.gap}`,
      `    H: ${row.hypothesis}`,
      `    Bridge: ${row.bridge}`,
      `    Test: ${row.test}`,
      `    Not: ${row.not}`,
      "",
    ]),
  ].join("\n");
}

export function gapsNotebook(): HomeworkNotebook {
  return {
    id: GAPS_NOTEBOOK_ID,
    title: "Bridge gap hypotheses",
    updatedAt: new Date().toISOString(),
    cells: [
      {
        id: "gaps_md",
        lang: "markdown",
        source: [
          "# Merge: Homegroup bridge · sendme · precision IM · quantum",
          "",
          "Five testable hypotheses. Clinic numbers stay classical. Files move on /dav.",
          renderGapHypothesesTxt(),
        ].join("\n"),
      },
    ],
  };
}

export function ensureGapsNotebook(): HomeworkNotebook {
  const existing = getNotebook(GAPS_NOTEBOOK_ID);
  if (existing) return existing;
  return saveNotebook(gapsNotebook());
}
