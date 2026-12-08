import type { McatTopic } from "./types";
import { MCAT_TOPICS } from "./curriculum";
import { isoOffset, parseISO } from "./store";
import type { McatStore } from "./types";

export interface PlanTask {
  id: string;
  type: "content" | "cars" | "flash" | "practice" | "review" | "exam";
  section: string | null;
  title: string;
  minutes: number;
  meta: string;
  url?: string;
}

export interface PlanDay {
  iso: string;
  rest: boolean;
  phase: { key: string; name: string; focus: string } | null;
  tasks: PlanTask[];
}

const PHASES = [
  { key: "foundation", name: "Phase 1 · Foundation", frac: 0.42, focus: "Content review across all sections. Start daily CARS + flashcards now." },
  { key: "application", name: "Phase 2 · Application", frac: 0.30, focus: "Shift to practice passages and weak-area repair." },
  { key: "testing", name: "Phase 3 · Testing", frac: 0.21, focus: "Full-lengths and deep review of every miss." },
  { key: "final", name: "Phase 4 · Final Prep", frac: 0.07, focus: "AAMC material, light review, taper." },
] as const;

function diffDays(aISO: string, bISO: string) {
  return Math.round((parseISO(bISO).getTime() - parseISO(aISO).getTime()) / 86400000);
}

function phaseFor(iso: string, start: string, test: string) {
  const total = Math.max(diffDays(start, test), 1);
  const elapsed = Math.max(0, diffDays(start, iso));
  let cursor = 0;
  for (let i = 0; i < PHASES.length; i++) {
    const len = i === PHASES.length - 1 ? total - cursor : Math.max(1, Math.round(total * PHASES[i].frac));
    if (elapsed < cursor + len || i === PHASES.length - 1) return PHASES[i];
    cursor += len;
  }
  return PHASES[PHASES.length - 1];
}

function isRestDay(iso: string, restDay: number) {
  if (restDay < 0) return false;
  return parseISO(iso).getDay() === restDay;
}

function topicQueue(): McatTopic[] {
  const by = { bb: [] as McatTopic[], cp: [] as McatTopic[], ps: [] as McatTopic[], cars: [] as McatTopic[] };
  for (const t of MCAT_TOPICS) if (!t.recurring) by[t.section].push(t);
  const order: (keyof typeof by)[] = ["bb", "cp", "ps", "cars"];
  const out: McatTopic[] = [];
  let added = true;
  while (added) {
    added = false;
    for (const k of order) { const v = by[k].shift(); if (v) { out.push(v); added = true; } }
  }
  return out;
}

export function planForDate(store: McatStore, iso: string): PlanDay {
  const { startDate, testDate, restDay } = store.settings;
  if (!testDate || !startDate) {
    return { iso, rest: false, phase: null, tasks: [{ id: "setup", type: "review", section: null, title: "Set your test date in Settings", minutes: 2, meta: "The planner generates daily targets from your timeline." }] };
  }
  if (iso > testDate) return { iso, rest: false, phase: null, tasks: [{ id: "done", type: "review", section: null, title: "Test day passed — log your score", minutes: 0, meta: "Record how it went in Journal." }] };
  if (isRestDay(iso, restDay)) {
    return { iso, rest: true, phase: phaseFor(iso, startDate, testDate), tasks: [
      { id: "rest-cars", type: "cars", section: "cars", title: "Optional: 1 light CARS passage", minutes: 15, meta: "Keep the reading habit alive (optional).", url: "https://jackwestin.com/resources/cars" },
      { id: "rest-flash", type: "flash", section: null, title: "Clear due flashcards", minutes: 15, meta: "Spaced repetition works best with no skipped days." },
    ] };
  }

  const phase = phaseFor(iso, startDate, testDate);
  const dayNum = Math.max(1, diffDays(startDate, iso) + 1);
  const queue = topicQueue();
  const pick = (n: number) => Array.from({ length: n }, (_, i) => queue[(dayNum * n + i) % queue.length]).filter(Boolean);
  const tasks: PlanTask[] = [
    { id: "cars", type: "cars", section: "cars", title: phase.key === "foundation" ? "CARS: 1–2 passages" : "CARS: 2–3 timed passages", minutes: 30, meta: "Review every miss and name why it happened.", url: "https://jackwestin.com/resources/cars" },
    { id: "flash", type: "flash", section: null, title: "Spaced-repetition flashcards", minutes: 20, meta: "Clear due cards, then learn a few new ones." },
  ];

  if (phase.key === "foundation") {
    for (const t of pick(2)) tasks.push({ id: `content-${t.id}`, type: "content", section: t.section, title: `${t.name}`, minutes: 60, meta: `${t.unit} — active recall, not just rereading.` });
  } else if (phase.key === "application") {
    const t = pick(1)[0];
    if (t) tasks.push({ id: `content-${t.id}`, type: "content", section: t.section, title: `Review: ${t.name}`, minutes: 45, meta: "Target weak areas first." });
    tasks.push({ id: "practice", type: "practice", section: null, title: "Practice passage set + discretes", minutes: 45, meta: "Do questions, then review explanations. Turn misses into cards." });
  } else if (phase.key === "testing") {
    const isFl = parseISO(iso).getDay() === 6;
    if (isFl) tasks.push({ id: "fl", type: "exam", section: null, title: "Full-length practice exam (timed)", minutes: 390, meta: "Simulate test day. Log score after.", url: "https://store.aamc.org/" });
    else {
      tasks.push({ id: "review-fl", type: "review", section: null, title: "Deep review of last full-length", minutes: 90, meta: "Redo misses; label error type (content/reasoning/timing)." });
      tasks.push({ id: "practice", type: "practice", section: null, title: "Targeted practice (weakest topics)", minutes: 45, meta: "Focus where your last exam hurt." });
    }
  } else {
    tasks.push({ id: "aamc", type: "review", section: null, title: "AAMC official material", minutes: 90, meta: "Highest-fidelity practice.", url: "https://store.aamc.org/" });
    tasks.push({ id: "weakfix", type: "review", section: null, title: "Targeted weak-area cleanup", minutes: 45, meta: "Consolidate; avoid cramming brand-new material." });
  }
  return { iso, rest: false, phase, tasks };
}

export function completionPct(store: McatStore, iso: string, tasks: PlanTask[]) {
  if (!tasks.length) return 0;
  const d = store.dayLog[iso];
  if (!d) return 0;
  const done = tasks.filter((t) => d.tasks[t.id]).length;
  return Math.round((done / tasks.length) * 100);
}
