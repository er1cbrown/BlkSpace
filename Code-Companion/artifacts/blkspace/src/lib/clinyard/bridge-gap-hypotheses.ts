/**
 * Gap hypotheses copied from repo docs and code, not invented.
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
  source: string;
};

export const GAP_HYPOTHESES: GapHypothesis[] = [
  {
    id: "H1",
    gap: "Win10 has no Homegroup; Win8 still does",
    hypothesis:
      "Built-in WebDAV /dav is the house folder. Win8 and Win10 both map it. Homegroup PIN stays Win8↔Win8.",
    bridge: "server/yard-dav.mjs  GET/PUT/PROPFIND /dav  → yard-share/",
    test: "cloud.test.mjs BlkSpace WebDAV share; windows-share.md Add a network location",
    not: "Control Panel Homegroup on Windows 10 (homegroup-oss.md)",
    source: "docs/features/windows-share.md · docs/features/homegroup-oss.md · server/yard-dav.mjs",
  },
  {
    id: "H2",
    gap: "In-app sendme hole-punch is off on Yard",
    hypothesis:
      "Default Yard binary has no Iroh. File tickets are sendme CLI or Full iroh-net. That is not a mapped drive.",
    bridge: "docs/features/sendme-iroh-transfer.md; WeixNet SendmeLaneCard; weixnet.mjs sendme on PATH",
    test: "ieee-features-review.md §4.5 Live P2P hole-punch in-app = N; §6.5 non-claim",
    not: "cargo add sendme; Yard students evaluated as Full P2P",
    source: "docs/features/sendme-iroh-transfer.md · docs/ieee-features-review.md",
  },
  {
    id: "H3",
    gap: "Biggest amalgamation thesis risk: earn WB, no external convert",
    hypothesis:
      "Creators can earn WeixBucks but cannot cash out or sell subscriptions. Earn dashboard is the beta bridge; BlkCoin is Phase 4.",
    bridge: "amalgamation-feature-gap-and-mobile-roadmap.md §3 monetization table",
    test: "Wallet cash-out off; marketplace stub; no subscriptions",
    not: "Guaranteed token returns (ieee §4.4 O)",
    source: "docs/amalgamation-feature-gap-and-mobile-roadmap.md · docs/ieee-features-review.md",
  },
  {
    id: "H4",
    gap: "Stories mock + live not started",
    hypothesis:
      "StoryStrip is hardcoded handles. Live streaming is ⛔ Phase 5+. Hide or wire stories before beta so the amalgamation does not look broken.",
    bridge: "amalgamation §2.1 TikTok live ⛔; §2 stories 🟡; ieee §6.1 native live ingest non-claim",
    test: "StoryStrip still mock; no RTMP as student default",
    not: "TikTok-class native live on Yard MSI",
    source: "docs/amalgamation-feature-gap-and-mobile-roadmap.md",
  },
  {
    id: "H5",
    gap: "Clinic desk is MSBD 515 CSVs; quantum medicine is not in the tree",
    hypothesis:
      "patients.csv + visits.csv + msbd515-run.txt are the IM precision numbers (A1c ≥ 9 by insurance, MNAR). No project file implements a QPU care path.",
    bridge: "/ide?program=msbd515 · yard-share/patients.csv · yard-share/msbd515-run.txt",
    test: "msbd515-run.txt Uninsured 27% Medicaid 22%; grep quantum in docs/features = none",
    not: "Quantum EHR / QPU insulin choice as a BlkSpace feature",
    source: "yard-share/msbd515-run.txt · src/lib/clinyard/msbd515-outreach.ts",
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
      `    Source: ${row.source}`,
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
  const text = existing?.cells.map((cell) => cell.source).join("\n") ?? "";
  if (existing && text.includes("amalgamation-feature-gap")) return existing;
  return saveNotebook(gapsNotebook());
}
