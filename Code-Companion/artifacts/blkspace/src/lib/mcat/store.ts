import type { McatStore, McatCard, SrsGrade, SrsState, McatSectionId, DayLog } from "./types";
import { SEED_CARDS } from "./curriculum";

const KEY = "bkspc_mcat_v1";

function todayISO() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

export function isoOffset(base: Date, days: number) {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

function parseISO(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function defaultStore(): McatStore {
  const t = todayISO();
  return {
    settings: { testDate: "", startDate: t, targetScore: 510, restDay: 0 },
    dayLog: {},
    srs: {},
    customCards: [],
    examScores: [],
    journal: [],
    attempts: {},
    lessonProgress: {},
  };
}

export function loadMcat(): McatStore {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultStore();
    const parsed = JSON.parse(raw) as Partial<McatStore>;
    return { ...defaultStore(), ...parsed, settings: { ...defaultStore().settings, ...(parsed.settings || {}) } };
  } catch {
    return defaultStore();
  }
}

export function saveMcat(s: McatStore) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

export function allCards(s: McatStore): McatCard[] {
  return [...SEED_CARDS, ...(s.customCards || [])];
}

export function ensureSrs(s: McatStore, cardId: string): SrsState {
  if (!s.srs[cardId]) {
    s.srs[cardId] = { ease: 2.5, interval: 0, reps: 0, due: todayISO(), lastReviewed: null, lapses: 0 };
  }
  return s.srs[cardId];
}

export function dueCards(s: McatStore, limitNew = 20): McatCard[] {
  const t = todayISO();
  const due: McatCard[] = [];
  const fresh: McatCard[] = [];
  for (const c of allCards(s)) {
    const m = s.srs[c.id];
    if (!m) fresh.push(c);
    else if (m.due <= t) due.push(c);
  }
  return [...due, ...fresh.slice(0, limitNew)];
}

export function reviewCard(s: McatStore, cardId: string, grade: SrsGrade): McatStore {
  const next = structuredClone(s);
  const m = ensureSrs(next, cardId);
  if (grade < 3) {
    m.reps = 0; m.interval = 1; m.lapses += 1;
  } else {
    m.reps += 1;
    if (m.reps === 1) m.interval = 1;
    else if (m.reps === 2) m.interval = 6;
    else m.interval = Math.round(m.interval * m.ease);
    m.ease = Math.max(1.3, m.ease + (0.1 - (5 - grade) * (0.08 + (5 - grade) * 0.02)));
  }
  m.lastReviewed = todayISO();
  m.due = isoOffset(new Date(), m.interval);
  saveMcat(next);
  return next;
}

export function srsStats(s: McatStore) {
  const cards = allCards(s);
  const t = todayISO();
  let learned = 0, dueNow = 0, mature = 0;
  for (const c of cards) {
    const m = s.srs[c.id];
    if (m) { learned++; if (m.due <= t) dueNow++; if (m.interval >= 21) mature++; }
  }
  const newCount = cards.length - learned;
  return { total: cards.length, learned, dueNow: dueNow + Math.min(newCount, 20), mature, newCount };
}

export function addCustomCard(s: McatStore, card: Omit<McatCard, "id">): McatStore {
  const next = structuredClone(s);
  next.customCards.push({ ...card, id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 7)}` });
  saveMcat(next);
  return next;
}

export function deleteCustomCard(s: McatStore, id: string): McatStore {
  const next = structuredClone(s);
  next.customCards = next.customCards.filter((c) => c.id !== id);
  delete next.srs[id];
  saveMcat(next);
  return next;
}

export function dayLog(s: McatStore, iso: string): DayLog {
  return s.dayLog[iso] || { tasks: {}, studied: false, minutes: 0, note: "" };
}

export function toggleTask(s: McatStore, iso: string, taskId: string): McatStore {
  const next = structuredClone(s);
  const d = next.dayLog[iso] || { tasks: {}, studied: false, minutes: 0, note: "" };
  d.tasks[taskId] = !d.tasks[taskId];
  d.studied = Object.values(d.tasks).some(Boolean);
  next.dayLog[iso] = d;
  saveMcat(next);
  return next;
}

export function recordAttempt(s: McatStore, qid: string, correct: boolean, confidence?: "sure" | "guess"): McatStore {
  const next = structuredClone(s);
  next.attempts[qid] = { correct, at: new Date().toISOString(), confidence };
  saveMcat(next);
  return next;
}

export function addJournal(s: McatStore, entry: Omit<McatStore["journal"][number], "id">): McatStore {
  const next = structuredClone(s);
  next.journal.unshift({ ...entry, id: `j-${Date.now()}` });
  saveMcat(next);
  return next;
}

export function toggleLesson(s: McatStore, lessonId: string): McatStore {
  const next = structuredClone(s);
  const cur = next.lessonProgress[lessonId] || { done: false };
  next.lessonProgress[lessonId] = { done: !cur.done, completedAt: !cur.done ? new Date().toISOString() : undefined };
  saveMcat(next);
  return next;
}

export function streak(s: McatStore): number {
  let count = 0;
  const d = new Date();
  for (let i = 0; i < 400; i++) {
    const iso = isoOffset(d, -i);
    const log = s.dayLog[iso];
    if (log?.studied) count++;
    else if (i === 0) continue;
    else break;
  }
  return count;
}

export function daysUntilTest(s: McatStore): number | null {
  if (!s.settings.testDate) return null;
  const ms = parseISO(s.settings.testDate).getTime() - parseISO(todayISO()).getTime();
  return Math.ceil(ms / 86400000);
}

export function sectionAccuracy(s: McatStore, section: McatSectionId, questions: { id: string; section: McatSectionId }[]) {
  const qs = questions.filter((q) => q.section === section);
  const attempted = qs.filter((q) => s.attempts[q.id]);
  const correct = attempted.filter((q) => s.attempts[q.id]?.correct).length;
  return { attempted: attempted.length, correct, total: qs.length, pct: attempted.length ? Math.round((correct / attempted.length) * 100) : 0 };
}

export { todayISO, parseISO };
