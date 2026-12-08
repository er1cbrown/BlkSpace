export type McatSectionId = "cp" | "cars" | "bb" | "ps";

export interface McatTopic {
  id: string;
  section: McatSectionId;
  name: string;
  unit: string;
  recurring?: boolean;
}

export interface McatLesson {
  id: string;
  section: McatSectionId;
  unit: string;
  title: string;
  objectives: string[];
  keyPoints: string[];
  resources: { title: string; url: string }[];
  drill: string;
}

export interface LessonProgress {
  done: boolean;
  notes?: string;
  completedAt?: string;
}

export interface McatResource {
  title: string;
  url: string;
  note?: string;
}

export interface McatCard {
  id: string;
  section: McatSectionId;
  topic: string;
  front: string;
  back: string;
}

export interface SrsState {
  ease: number;
  interval: number;
  reps: number;
  due: string;
  lastReviewed: string | null;
  lapses: number;
}

export type SrsGrade = 0 | 3 | 4 | 5;

export interface McatQuestion {
  id: string;
  section: McatSectionId;
  topic: string;
  subtopic?: string;
  difficulty?: string;
  passageId?: string | null;
  passage?: string;
  stem: string;
  options: string[];
  answer: number;
  explanation: string;
  source?: string;
}

export interface McatSettings {
  testDate: string;
  startDate: string;
  targetScore: number;
  restDay: number;
}

export interface DayLog {
  tasks: Record<string, boolean>;
  studied: boolean;
  minutes: number;
  note: string;
}

export interface JournalEntry {
  id: string;
  date: string;
  minutes: number;
  mood: number;
  text: string;
  confidence: Record<McatSectionId, number>;
}

export interface McatStore {
  settings: McatSettings;
  dayLog: Record<string, DayLog>;
  srs: Record<string, SrsState>;
  customCards: McatCard[];
  examScores: { date: string; name: string; total: number; cp: number; cars: number; bb: number; ps: number }[];
  journal: JournalEntry[];
  attempts: Record<string, { correct: boolean; at: string; confidence?: "sure" | "guess" }>;
  lessonProgress: Record<string, LessonProgress>;
}
