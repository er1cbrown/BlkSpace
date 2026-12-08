/**
 * Current and past projects on ClinYard / yard-share.
 */

export const CLINYARD_SHARE = "/yard-share/clinyard/msbd515";
export const GITHUB_SHARE = "/yard-share/clinyard/github";
export const DESKTOP_SHARE = "/yard-share/clinyard/desktop";

export type ShelfFile = {
  name: string;
  href: string;
  kind: "io" | "clinic" | "quantum" | "writeup" | "figure";
};

export const MSBD515_SHELF: ShelfFile[] = [
  { name: "emp.txt", href: `${CLINYARD_SHARE}/emp.txt`, kind: "io" },
  { name: "increased.txt", href: `${CLINYARD_SHARE}/increased.txt`, kind: "io" },
  {
    name: "salary_increase.py",
    href: `${CLINYARD_SHARE}/salary_increase.py`,
    kind: "io",
  },
  { name: "patients.csv", href: `${CLINYARD_SHARE}/patients.csv`, kind: "clinic" },
  { name: "visits.csv", href: `${CLINYARD_SHARE}/visits.csv`, kind: "clinic" },
  {
    name: "merged_medical_records.csv",
    href: `${CLINYARD_SHARE}/merged_medical_records.csv`,
    kind: "clinic",
  },
  {
    name: "uncontrolled_by_insurance.png",
    href: `${CLINYARD_SHARE}/uncontrolled_by_insurance.png`,
    kind: "figure",
  },
  {
    name: "bmi_histogram.png",
    href: `${CLINYARD_SHARE}/bmi_histogram.png`,
    kind: "figure",
  },
  {
    name: "hba1c_combined.png",
    href: `${CLINYARD_SHARE}/hba1c_combined.png`,
    kind: "figure",
  },
  {
    name: "MSBD515_quantum_comparative_analysis.docx",
    href: `${CLINYARD_SHARE}/MSBD515_quantum_comparative_analysis.docx`,
    kind: "quantum",
  },
  {
    name: "MSBD515_quantum_test.ipynb",
    href: `${CLINYARD_SHARE}/MSBD515_quantum_test.ipynb`,
    kind: "quantum",
  },
  {
    name: "Final_Project_MSBD515_EricBrown.ipynb",
    href: `${CLINYARD_SHARE}/Final_Project_MSBD515_EricBrown.ipynb`,
    kind: "writeup",
  },
];

export type PastProject = {
  name: string;
  href: string;
  github?: string;
  note: string;
};

export const PAST_PROJECTS: PastProject[] = [
  {
    name: "MSBD 515 + I/O",
    href: `${CLINYARD_SHARE}/`,
    note: "emp.txt, patients/visits, APA charts, quantum kernel vs RBF",
  },
  {
    name: "BiostatsPython",
    href: `${GITHUB_SHARE}/BiostatsPython/`,
    github: "https://github.com/er1cbrown/BiostatsPython",
    note: "Eye CNN Acc 93.8, PDB_Final_Exam, APTOS/EyePACS DR",
  },
  {
    name: "brca-morph (H1BAC)",
    href: `${GITHUB_SHARE}/brca-morph/`,
    github: "https://github.com/er1cbrown/brca-morph",
    note: "WDBC H1 radius, H2 texture, H3 concave points",
  },
  {
    name: "visscipy",
    href: `${GITHUB_SHARE}/visscipy/`,
    github: "https://github.com/er1cbrown/visscipy",
    note: "SciPy / vision homework",
  },
  {
    name: "foundationsProgramming-",
    href: `${GITHUB_SHARE}/foundationsProgramming-/`,
    github: "https://github.com/er1cbrown/foundationsProgramming-",
    note: "Foundations of programming",
  },
  {
    name: "tsu-software-engineering-react",
    href: `${GITHUB_SHARE}/tsu-software-engineering-react/`,
    github: "https://github.com/er1cbrown/tsu-software-engineering-react",
    note: "TSU SE front end",
  },
  {
    name: "tsu-software-engineering-backend",
    href: `${GITHUB_SHARE}/tsu-software-engineering-backend/`,
    github: "https://github.com/er1cbrown/tsu-software-engineering-backend",
    note: "TSU SE back end",
  },
  {
    name: "bible-bridge",
    href: `${GITHUB_SHARE}/bible-bridge/`,
    github: "https://github.com/er1cbrown/bible-bridge",
    note: "Bible bridge",
  },
  {
    name: "rsword-chirho",
    href: `${GITHUB_SHARE}/rsword-chirho/`,
    github: "https://github.com/er1cbrown/rsword-chirho",
    note: "Rust SWORD (chirho)",
  },
  {
    name: "lazyvim",
    href: `${GITHUB_SHARE}/lazyvim/`,
    github: "https://github.com/er1cbrown/lazyvim",
    note: "LazyVim Python/R/TeX stack",
  },
  {
    name: "anime (OSS files, no video)",
    href: `${GITHUB_SHARE}/anime/`,
    github: "https://github.com/er1cbrown/anime",
    note: "Open-source files from the anime folder",
  },
  {
    name: "playlist-extractor",
    href: `${GITHUB_SHARE}/playlist-extractor/`,
    github: "https://github.com/er1cbrown/playlist-extractor",
    note: "Playlist extractor (empty GitHub clone)",
  },
  {
    name: "Desktop biostatsHW",
    href: `${DESKTOP_SHARE}/biostatsHW/`,
    note: "hemoglobin analysis",
  },
  {
    name: "Desktop hw (MSBD520 in-class)",
    href: `${DESKTOP_SHARE}/hw/`,
    note: "MSBD520-Lecture13-InClass5",
  },
  {
    name: "CS Cprogramming / Employee / sockets",
    href: `${DESKTOP_SHARE}/cs/`,
    note: "Cprogramming, Employee, clientServer, DataCON, typeverse",
  },
  {
    name: "py-biostats",
    href: `${DESKTOP_SHARE}/py-biostats/`,
    note: "MSBD520 HW1, lectures, thinkstats2, final_project (no .venv)",
  },
  {
    name: "TCP client / server / UDP",
    href: `${DESKTOP_SHARE}/cs/TCPClient/`,
    note: "TCPClient, Server, clientServer, UDPServer.py",
  },
  {
    name: "WHOISYOU (OcularDiseases, gaze3d)",
    href: `${DESKTOP_SHARE}/whoisyou/`,
    note: "Desktop/WHOISYOU ocular + gaze",
  },
  {
    name: "DR EDA decks",
    href: `${DESKTOP_SHARE}/dr-eda/`,
    note: "DR_EDA pptx/md + APTOS EyePACS notebook",
  },
  {
    name: "rea",
    href: `${DESKTOP_SHARE}/rea/`,
    note: "Desktop/rea",
  },
  {
    name: "reMarkable2 / rightAI / nflverse",
    href: `${DESKTOP_SHARE}/cs/`,
    note: "Remaining CS Projects dirs (no venv)",
  },
  {
    name: "playlist-extractor (local)",
    href: "/yard-share/clinyard/local/playlist-extractor/",
    github: "https://github.com/er1cbrown/playlist-extractor",
    note: "dj-pipeline copy, no venv",
  },
  {
    name: "jupyter-bridge",
    href: "/yard-share/clinyard/local/jupyter-bridge/",
    note: "src/jupyter-bridge",
  },
];

export const REMOTE_SHELF = PAST_PROJECTS.filter((row) => row.github).map(
  (row) => ({ name: row.name, href: row.github! }),
);

export function filesByKind(kind: ShelfFile["kind"]): ShelfFile[] {
  return MSBD515_SHELF.filter((row) => row.kind === kind);
}
