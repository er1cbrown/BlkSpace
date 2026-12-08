import { useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { MCAT_SECTIONS, MCAT_TOPICS, SECTION_RESOURCES, SEED_QUESTIONS } from "@/lib/mcat/curriculum";
import { MCAT_COURSE } from "@/lib/mcat/course";
import { KHAN_MCAT_UNITS } from "@/lib/mcat/khan-syllabus";
import { planForDate, completionPct } from "@/lib/mcat/planner";
import {
  addCustomCard,
  addJournal,
  allCards,
  daysUntilTest,
  deleteCustomCard,
  dueCards,
  loadMcat,
  recordAttempt,
  reviewCard,
  saveMcat,
  sectionAccuracy,
  srsStats,
  streak,
  todayISO,
  toggleTask,
  toggleLesson,
} from "@/lib/mcat/store";
import type { McatSectionId, McatStore, SrsGrade } from "@/lib/mcat/types";
import { BookOpen, Brain, CalendarDays, CheckCircle2, Clock, Flame, GraduationCap, LineChart, Plus, RotateCcw, Target, Trash2 } from "lucide-react";

function useMcat() {
  const [store, setStore] = useState<McatStore>(() => loadMcat());
  const update = (fn: (s: McatStore) => McatStore) => setStore((s) => fn(s));
  const replace = (next: McatStore) => { saveMcat(next); setStore(next); };
  return { store, setStore, update, replace };
}

function Stat({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <Card className="border-border/60">
      <CardContent className="p-4">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="text-2xl font-bold mt-1">{value}</div>
        {sub ? <div className="text-[11px] text-muted-foreground mt-1">{sub}</div> : null}
      </CardContent>
    </Card>
  );
}

export default function McatPage() {
  const { store, update, replace } = useMcat();
  const today = todayISO();
  const plan = useMemo(() => planForDate(store, today), [store, today]);
  const stats = useMemo(() => srsStats(store), [store]);
  const due = useMemo(() => dueCards(store, 20), [store]);
  const streakCount = useMemo(() => streak(store), [store]);
  const daysLeft = daysUntilTest(store);
  const pct = completionPct(store, today, plan.tasks);
  const totalQuestions = SEED_QUESTIONS.length;
  const totalCards = allCards(store).length;

  return (
    <AppShell wide>
      <div className="space-y-5 max-w-6xl">
        <section className="rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/10 via-background to-background p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2">
              <Badge className="bg-primary/20 text-primary border-primary/30 gap-1"><GraduationCap className="w-3 h-3" />MCAT Study</Badge>
              <h1 className="font-serif text-2xl md:text-3xl font-bold tracking-tight">MCAT prep, inside your yard.</h1>
              <p className="text-sm text-muted-foreground max-w-2xl">
                Periodized daily plan, spaced-repetition flashcards, practice questions, and a study journal. Local-first on this device.
              </p>
            </div>
            <div className="flex gap-2 flex-wrap">
              <Badge variant="outline" className="gap-1"><Flame className="w-3 h-3 text-orange-400" />{streakCount} day streak</Badge>
              <Badge variant="outline" className="gap-1"><Clock className="w-3 h-3" />{daysLeft === null ? "Set test date" : daysLeft >= 0 ? `${daysLeft} days left` : "Test day passed"}</Badge>
            </div>
          </div>
        </section>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Today's plan" value={`${pct}%`} sub={`${plan.tasks.filter(t => store.dayLog[today]?.tasks[t.id]).length}/${plan.tasks.length} tasks`} />
          <Stat label="Cards due" value={stats.dueNow} sub={`${stats.learned} learned / ${totalCards} total`} />
          <Stat label="Target score" value={store.settings.targetScore} sub={store.settings.testDate ? `Test ${store.settings.testDate}` : "No test date set"} />
          <Stat label="Question bank" value={totalQuestions} sub={`${Object.keys(store.attempts).length} attempted · ${Object.values(store.attempts).filter(a => a.correct).length} correct`} />
        </div>

        <Tabs defaultValue="today" className="space-y-4">
          <TabsList className="flex flex-wrap h-auto gap-1">
            <TabsTrigger value="today">Today</TabsTrigger>
            <TabsTrigger value="course">Course</TabsTrigger>
            <TabsTrigger value="syllabus">Khan Syllabus</TabsTrigger>
            <TabsTrigger value="plan">Plan</TabsTrigger>
            <TabsTrigger value="flashcards">Flashcards</TabsTrigger>
            <TabsTrigger value="practice">Practice</TabsTrigger>
            <TabsTrigger value="progress">Progress</TabsTrigger>
          </TabsList>

          <TabsContent value="today"><TodayTab store={store} plan={plan} today={today} update={update} /></TabsContent>
          <TabsContent value="course"><CourseTab store={store} update={update} /></TabsContent>
          <TabsContent value="syllabus"><SyllabusTab store={store} update={update} /></TabsContent>
          <TabsContent value="plan"><PlanTab store={store} replace={replace} /></TabsContent>
          <TabsContent value="flashcards"><FlashcardsTab store={store} due={due} stats={stats} update={update} replace={replace} /></TabsContent>
          <TabsContent value="practice"><PracticeTab store={store} update={update} /></TabsContent>
          <TabsContent value="progress"><ProgressTab store={store} update={update} replace={replace} /></TabsContent>
        </Tabs>
      </div>
    </AppShell>
  );
}

function TodayTab({ store, plan, today, update }: { store: McatStore; plan: ReturnType<typeof planForDate>; today: string; update: (fn: (s: McatStore) => McatStore) => void }) {
  return (
    <div className="grid md:grid-cols-3 gap-4">
      <Card className="md:col-span-2">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-base flex items-center gap-2"><CalendarDays className="w-4 h-4 text-primary" />Today&apos;s targets</CardTitle>
            {plan.phase ? <Badge variant="secondary">{plan.phase.name}</Badge> : null}
          </div>
          {plan.phase ? <p className="text-xs text-muted-foreground">{plan.phase.focus}</p> : null}
        </CardHeader>
        <CardContent className="space-y-2">
          {plan.tasks.map((t) => {
            const done = !!store.dayLog[today]?.tasks[t.id];
            return (
              <button key={t.id} onClick={() => update((s) => toggleTask(s, today, t.id))} className={`w-full text-left rounded-lg border p-3 transition-colors ${done ? "bg-primary/10 border-primary/30" : "hover:bg-muted/40 border-border/60"}`}>
                <div className="flex items-start gap-3">
                  <CheckCircle2 className={`w-4 h-4 mt-0.5 ${done ? "text-primary" : "text-muted-foreground"}`} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-sm font-medium ${done ? "line-through text-muted-foreground" : ""}`}>{t.title}</span>
                      <Badge variant="outline" className="text-[10px]">{t.minutes} min</Badge>
                      {t.section ? <Badge variant="secondary" className="text-[10px] uppercase">{t.section}</Badge> : null}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">{t.meta}</p>
                    {t.url ? <a href={t.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-xs text-primary hover:underline mt-1 inline-block">Open resource</a> : null}
                  </div>
                </div>
              </button>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><Target className="w-4 h-4 text-primary" />Focus cues</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <p><span className="text-foreground font-medium">Daily non-negotiables:</span> CARS + flashcards. They compound.</p>
          <p><span className="text-foreground font-medium">Review misses:</span> when you miss a question, name the error (content, reasoning, timing) before moving on.</p>
          <p><span className="text-foreground font-medium">Busy day fallback:</span> do cards + 1 CARS passage. Don&apos;t zero the day.</p>
          <div className="pt-2 border-t space-y-2">
            <div className="text-xs font-medium text-foreground">Quick links</div>
            {SECTION_RESOURCES.cars.slice(0,2).map(r => <a key={r.url} href={r.url} target="_blank" rel="noreferrer" className="block text-xs text-primary hover:underline">{r.title}</a>)}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function PlanTab({ store, replace }: { store: McatStore; replace: (s: McatStore) => void }) {
  const [testDate, setTestDate] = useState(store.settings.testDate);
  const [startDate, setStartDate] = useState(store.settings.startDate);
  const [target, setTarget] = useState(String(store.settings.targetScore));
  const save = () => {
    replace({ ...store, settings: { ...store.settings, testDate, startDate, targetScore: Number(target) || 510 } });
  };
  return (
    <div className="grid md:grid-cols-2 gap-4">
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Timeline settings</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <label className="text-xs space-y-1 block"><span className="text-muted-foreground">Start date</span><Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></label>
          <label className="text-xs space-y-1 block"><span className="text-muted-foreground">Test date</span><Input type="date" value={testDate} onChange={(e) => setTestDate(e.target.value)} /></label>
          <label className="text-xs space-y-1 block"><span className="text-muted-foreground">Target score</span><Input type="number" min={472} max={528} value={target} onChange={(e) => setTarget(e.target.value)} /></label>
          <Button size="sm" onClick={save}>Save plan</Button>
          <p className="text-xs text-muted-foreground">Plan phases are generated from your start/test dates. Data stays on this device.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Phase roadmap</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          {[
            ["Phase 1 · Foundation", "Content review + daily CARS + flashcards."],
            ["Phase 2 · Application", "Practice passages/discretes, keep weak-content repair."],
            ["Phase 3 · Testing", "Full lengths + deep review of every miss."],
            ["Phase 4 · Final Prep", "AAMC material, light targeted review, taper."],
          ].map(([name, desc]) => (
            <div key={name} className="border-l-2 border-primary/30 pl-3">
              <div className="font-medium">{name}</div>
              <div className="text-xs text-muted-foreground">{desc}</div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card className="md:col-span-2">
        <CardHeader className="pb-2"><CardTitle className="text-base">Topic map (AAMC sections)</CardTitle></CardHeader>
        <CardContent className="grid md:grid-cols-2 gap-4">
          {MCAT_SECTIONS.map((sec) => {
            const topics = MCAT_TOPICS.filter((t) => t.section === sec.id && !t.recurring);
            return (
              <div key={sec.id} className="space-y-2">
                <div className="flex items-center gap-2">
                  <Badge variant="secondary">{sec.short}</Badge>
                  <span className="text-sm font-medium">{sec.name}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {topics.map((t) => <span key={t.id} className="text-[11px] px-2 py-1 rounded bg-muted text-muted-foreground">{t.name}</span>)}
                  {sec.id === "cars" ? <span className="text-[11px] px-2 py-1 rounded bg-muted text-muted-foreground">Daily passages (all phases)</span> : null}
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}

function FlashcardsTab({ store, due, stats, update, replace }: { store: McatStore; due: ReturnType<typeof dueCards>; stats: ReturnType<typeof srsStats>; update: (fn: (s: McatStore) => McatStore) => void; replace: (s: McatStore) => void }) {
  const [showBack, setShowBack] = useState(false);
  const [idx, setIdx] = useState(0);
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const [section, setSection] = useState<McatSectionId>("cp");
  const card = due[idx % Math.max(due.length, 1)];

  useEffect(() => { setShowBack(false); }, [idx, due.length]);

  const grade = (g: SrsGrade) => {
    if (!card) return;
    update((s) => reviewCard(s, card.id, g));
    setShowBack(false);
    setIdx((i) => i + 1);
  };

  const add = () => {
    if (!front.trim() || !back.trim()) return;
    replace(addCustomCard(store, { section, topic: "Custom", front: front.trim(), back: back.trim() }));
    setFront(""); setBack("");
  };

  const deck = allCards(store);

  return (
    <div className="grid md:grid-cols-3 gap-4">
      <Card className="md:col-span-2">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-base flex items-center gap-2"><Brain className="w-4 h-4 text-primary" />Spaced repetition</CardTitle>
            <div className="text-xs text-muted-foreground">{stats.dueNow} due · {stats.mature} mature</div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {!card ? (
            <div className="rounded-xl border border-dashed p-8 text-center text-muted-foreground">
              <p className="font-medium text-foreground">No cards due right now.</p>
              <p className="text-sm mt-1">Come back later or add your own cards.</p>
            </div>
          ) : (
            <>
              <div className="rounded-xl border bg-muted/20 p-5 min-h-[180px] flex flex-col justify-between">
                <div className="flex items-center gap-2 mb-3">
                  <Badge variant="secondary" className="uppercase">{card.section}</Badge>
                  <span className="text-xs text-muted-foreground">{card.topic}</span>
                </div>
                <div>
                  <div className="text-base font-medium leading-relaxed">{card.front}</div>
                  {showBack ? <div className="mt-4 pt-4 border-t text-sm text-muted-foreground leading-relaxed">{card.back}</div> : null}
                </div>
              </div>
              {!showBack ? (
                <Button onClick={() => setShowBack(true)} className="w-full">Show answer</Button>
              ) : (
                <div className="grid grid-cols-4 gap-2">
                  <Button variant="outline" onClick={() => grade(0)}>Again</Button>
                  <Button variant="outline" onClick={() => grade(3)}>Hard</Button>
                  <Button variant="secondary" onClick={() => grade(4)}>Good</Button>
                  <Button onClick={() => grade(5)}>Easy</Button>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Add a card</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <select className="w-full h-9 rounded-md border bg-background px-3 text-sm" value={section} onChange={(e) => setSection(e.target.value as McatSectionId)}>
            {MCAT_SECTIONS.map((s) => <option key={s.id} value={s.id}>{s.short} — {s.name}</option>)}
          </select>
          <Textarea value={front} onChange={(e) => setFront(e.target.value)} placeholder="Front (question/prompt)" className="min-h-[70px]" />
          <Textarea value={back} onChange={(e) => setBack(e.target.value)} placeholder="Back (answer)" className="min-h-[70px]" />
          <Button size="sm" onClick={add} className="gap-1"><Plus className="w-3 h-3" />Add card</Button>
          <div className="pt-2 border-t space-y-2 max-h-48 overflow-auto">
            {deck.filter(c => c.id.startsWith("u-")).slice(0, 8).map((c) => (
              <div key={c.id} className="flex items-start justify-between gap-2 text-xs">
                <span className="text-muted-foreground line-clamp-2">{c.front}</span>
                <button onClick={() => replace(deleteCustomCard(store, c.id))} className="text-muted-foreground hover:text-destructive shrink-0"><Trash2 className="w-3 h-3" /></button>
              </div>
            ))}
            {deck.filter(c => c.id.startsWith("u-")).length === 0 ? <p className="text-xs text-muted-foreground">Your custom cards appear here.</p> : null}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function PracticeTab({ store, update }: { store: McatStore; update: (fn: (s: McatStore) => McatStore) => void }) {
  const [section, setSection] = useState<McatSectionId | "all">("all");
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [onlyMissed, setOnlyMissed] = useState(false);
  const questions = useMemo(() => {
    let qs = SEED_QUESTIONS.filter((q) => section === "all" || q.section === section);
    if (onlyMissed) qs = qs.filter((q) => store.attempts[q.id] && !store.attempts[q.id].correct);
    return qs;
  }, [section, onlyMissed, store.attempts]);
  const q = questions[idx % Math.max(questions.length, 1)];

  useEffect(() => { setIdx(0); setPicked(null); setRevealed(false); }, [section]);
  useEffect(() => { setPicked(null); setRevealed(false); }, [idx]);

  const submit = (confidence: "sure" | "guess") => {
    if (picked === null || !q) return;
    update((s) => recordAttempt(s, q.id, picked === q.answer, confidence));
    setRevealed(true);
  };

  return (
    <div className="grid md:grid-cols-3 gap-4">
      <Card className="md:col-span-2">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <CardTitle className="text-base flex items-center gap-2"><BookOpen className="w-4 h-4 text-primary" />Practice questions</CardTitle>
            <div className="flex gap-2 flex-wrap">
              <select className="h-8 rounded-md border bg-background px-2 text-xs" value={section} onChange={(e) => setSection(e.target.value as McatSectionId | "all")}>
                <option value="all">All sections</option>
                {MCAT_SECTIONS.map((s) => <option key={s.id} value={s.id}>{s.short}</option>)}
              </select>
              <Button size="sm" variant={onlyMissed?"secondary":"outline"} onClick={() => { setOnlyMissed(v=>!v); setIdx(0); }}>Missed</Button>
              <Button size="sm" variant="outline" onClick={() => setIdx((i) => i + 1)}>Next</Button>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{questions.length} question{questions.length===1?"":"s"} in this view · built-in starter bank (import your own bank next).</p>
        </CardHeader>
        <CardContent className="space-y-4">
          {!q ? <p className="text-sm text-muted-foreground">No questions in this section yet.</p> : (
            <>
              <div className="flex items-center gap-2 flex-wrap">
                <Badge variant="secondary" className="uppercase">{q.section}</Badge>
                <span className="text-xs text-muted-foreground">{q.topic}</span>
                {q.difficulty ? <Badge variant="outline" className="text-[10px]">{q.difficulty}</Badge> : null}
                {q.source ? <span className="text-[10px] text-muted-foreground">Source: {q.source}</span> : null}
              </div>
              {q.passage ? <div className="rounded-lg bg-muted/30 border p-3 text-sm text-muted-foreground leading-relaxed">{q.passage}</div> : null}
              <p className="font-medium leading-relaxed">{q.stem}</p>
              <div className="space-y-2">
                {q.options.map((opt, i) => {
                  const chosen = picked === i;
                  const correct = revealed && i === q.answer;
                  const wrong = revealed && chosen && i !== q.answer;
                  return (
                    <button key={i} disabled={revealed} onClick={() => setPicked(i)} className={`w-full text-left rounded-lg border px-3 py-2 text-sm transition-colors ${correct ? "border-emerald-500/50 bg-emerald-500/10" : wrong ? "border-red-500/50 bg-red-500/10" : chosen ? "border-primary/50 bg-primary/10" : "hover:bg-muted/40 border-border/60"}`}>
                      <span className="text-muted-foreground mr-2">{String.fromCharCode(65 + i)}.</span>{opt}
                    </button>
                  );
                })}
              </div>
              {!revealed ? (
                <div className="flex gap-2">
                  <Button size="sm" disabled={picked === null} onClick={() => submit("sure")}>Submit (sure)</Button>
                  <Button size="sm" variant="secondary" disabled={picked === null} onClick={() => submit("guess")}>Submit (guessed)</Button>
                </div>
              ) : (
                <div className={`rounded-lg border p-3 text-sm ${picked === q.answer ? "border-emerald-500/30 bg-emerald-500/5" : "border-amber-500/30 bg-amber-500/5"}`}>
                  <div className="font-medium mb-1">{picked === q.answer ? "Correct" : `Not quite — answer is ${String.fromCharCode(65 + q.answer)}`}</div>
                  <div className="text-muted-foreground leading-relaxed">{q.explanation}</div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">How to use this</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <p>Open-source bank: {SEED_QUESTIONS.length} questions across C/P, CARS, B/B, P/S (includes MIT-licensed MCAT-Prep by stlevy53 + MCATprep cards). Use: attempt → reveal → name why.</p>
          <p><span className="text-foreground font-medium">Tag confidence.</span> “Correct but guessed” is a weakness, not a win.</p>
          <p><span className="text-foreground font-medium">Sources shown per question.</span> Add more open banks by dropping JSON into <code>src/lib/mcat/open-bank.json</code>.</p>
          <div className="pt-2 border-t">
            <div className="text-xs font-medium text-foreground mb-2">Resources</div>
            {SECTION_RESOURCES[section === "all" ? "cp" : section].map((r) => (
              <a key={r.url} href={r.url} target="_blank" rel="noreferrer" className="block text-xs text-primary hover:underline mb-1">{r.title}</a>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function ProgressTab({ store, update, replace }: { store: McatStore; update: (fn: (s: McatStore) => McatStore) => void; replace: (s: McatStore) => void }) {
  const [minutes, setMinutes] = useState("60");
  const [mood, setMood] = useState("3");
  const [note, setNote] = useState("");

  const add = () => {
    if (!note.trim() && !minutes) return;
    const conf = { cp: 3, cars: 3, bb: 3, ps: 3 } as Record<McatSectionId, number>;
    replace(addJournal(store, { date: todayISO(), minutes: Number(minutes) || 0, mood: Number(mood) || 3, text: note.trim(), confidence: conf }));
    setNote("");
  };

  return (
    <div className="grid md:grid-cols-2 gap-4">
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><LineChart className="w-4 h-4 text-primary" />Section snapshot</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {MCAT_SECTIONS.map((sec) => {
            const a = sectionAccuracy(store, sec.id, SEED_QUESTIONS);
            const topics = MCAT_TOPICS.filter((t) => t.section === sec.id && !t.recurring).length;
            return (
              <div key={sec.id} className="space-y-1.5">
                <div className="flex items-center justify-between text-sm">
                  <span><span className="font-medium">{sec.short}</span> <span className="text-muted-foreground">· {sec.name}</span></span>
                  <span className="text-xs text-muted-foreground">{a.attempted ? `${a.pct}% (${a.correct}/${a.attempted})` : `${topics} topics`}</span>
                </div>
                <Progress value={a.attempted ? a.pct : 0} />
              </div>
            );
          })}
          <p className="text-xs text-muted-foreground pt-2 border-t">Accuracy reflects built-in practice attempts on this device. Add more questions over time for a real signal.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Study journal</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs space-y-1 block"><span className="text-muted-foreground">Minutes studied</span><Input type="number" value={minutes} onChange={(e) => setMinutes(e.target.value)} /></label>
            <label className="text-xs space-y-1 block"><span className="text-muted-foreground">Mood (1-5)</span><Input type="number" min={1} max={5} value={mood} onChange={(e) => setMood(e.target.value)} /></label>
          </div>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did you learn? What missed? What's next?" className="min-h-[90px]" />
          <div className="flex gap-2">
            <Button size="sm" onClick={add}>Save entry</Button>
            <Button size="sm" variant="outline" onClick={() => { if (confirm("Reset local MCAT data on this device?")) { localStorage.removeItem("bkspc_mcat_v1"); location.reload(); } }} className="gap-1"><RotateCcw className="w-3 h-3" />Reset local data</Button>
          </div>
          <div className="space-y-2 max-h-56 overflow-auto pt-2 border-t">
            {store.journal.length === 0 ? <p className="text-xs text-muted-foreground">No journal entries yet.</p> : store.journal.slice(0, 8).map((j) => (
              <div key={j.id} className="text-xs border rounded-md p-2">
                <div className="flex justify-between text-muted-foreground"><span>{j.date}</span><span>{j.minutes} min · mood {j.mood}/5</span></div>
                {j.text ? <p className="mt-1 text-foreground/90">{j.text}</p> : null}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card className="md:col-span-2">
        <CardHeader className="pb-2"><CardTitle className="text-base">Resource vault</CardTitle></CardHeader>
        <CardContent className="grid md:grid-cols-2 gap-4">
          {MCAT_SECTIONS.map((sec) => (
            <div key={sec.id} className="space-y-2">
              <div className="flex items-center gap-2"><Badge variant="secondary">{sec.short}</Badge><span className="text-sm font-medium">{sec.name}</span></div>
              <div className="space-y-1">
                {SECTION_RESOURCES[sec.id].map((r) => (
                  <a key={r.url} href={r.url} target="_blank" rel="noreferrer" className="block text-xs text-primary hover:underline">
                    {r.title}{r.note ? <span className="text-muted-foreground"> — {r.note}</span> : null}
                  </a>
                ))}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function CourseTab({ store, update }: { store: McatStore; update: (fn: (s: McatStore) => McatStore) => void }) {
  const [section, setSection] = useState<McatSectionId>("cp");
  const lessons = MCAT_COURSE.filter((l) => l.section === section);
  const [activeId, setActiveId] = useState<string>(MCAT_COURSE.find((l)=>l.section==="cp")?.id || MCAT_COURSE[0].id);
  const active = lessons.find((l) => l.id === activeId) || lessons[0];
  const doneCount = lessons.filter((l) => store.lessonProgress[l.id]?.done).length;
  const totalDone = MCAT_COURSE.filter((l) => store.lessonProgress[l.id]?.done).length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {MCAT_SECTIONS.map((s) => {
          const ls = MCAT_COURSE.filter((l) => l.section === s.id);
          const done = ls.filter((l) => store.lessonProgress[l.id]?.done).length;
          return (
            <button key={s.id} onClick={() => { setSection(s.id); const first = MCAT_COURSE.find(l=>l.section===s.id); if (first) setActiveId(first.id); }} className={`text-left rounded-lg border p-3 ${section===s.id?"border-primary/40 bg-primary/10":"border-border/60 hover:bg-muted/40"}`}>
              <div className="text-xs text-muted-foreground">{s.short}</div>
              <div className="font-medium text-sm mt-1">{done}/{ls.length} lessons</div>
              <Progress value={ls.length? (done/ls.length)*100:0} className="mt-2 h-1.5" />
            </button>
          );
        })}
      </div>

      <div className="grid md:grid-cols-3 gap-4">
        <Card className="md:col-span-1">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Course map</CardTitle>
            <p className="text-xs text-muted-foreground">{doneCount}/{lessons.length} in this section · {totalDone}/{MCAT_COURSE.length} total</p>
          </CardHeader>
          <CardContent className="space-y-1 max-h-[560px] overflow-auto">
            {lessons.map((l, i) => {
              const done = !!store.lessonProgress[l.id]?.done;
              return (
                <button key={l.id} onClick={() => setActiveId(l.id)} className={`w-full text-left rounded-md px-2 py-2 text-sm flex gap-2 ${active.id===l.id?"bg-primary/10 text-foreground":"hover:bg-muted/40 text-muted-foreground"}`}>
                  <span className={`mt-0.5 ${done?"text-primary":"text-muted-foreground"}`}>{done ? "✓" : `${i+1}.`}</span>
                  <span className="min-w-0">
                    <div className="text-[11px] uppercase tracking-wide opacity-70">{l.unit}</div>
                    <div className={`leading-snug ${active.id===l.id?"text-foreground":"text-foreground/90"}`}>{l.title}</div>
                  </span>
                </button>
              );
            })}
          </CardContent>
        </Card>

        <Card className="md:col-span-2">
          <CardHeader className="pb-2">
            <div className="flex items-start justify-between gap-3">
              <div>
                <Badge variant="secondary" className="uppercase mb-2">{active.section}</Badge>
                <CardTitle className="text-lg">{active.title}</CardTitle>
                <p className="text-xs text-muted-foreground mt-1">{active.unit}</p>
              </div>
              <Button size="sm" variant={store.lessonProgress[active.id]?.done ? "secondary" : "default"} onClick={() => update(s=>toggleLesson(s, active.id))}>
                {store.lessonProgress[active.id]?.done ? "Completed" : "Mark complete"}
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <div className="text-sm font-medium mb-2">Objectives</div>
              <ul className="list-disc pl-5 space-y-1 text-sm text-muted-foreground">
                {active.objectives.map((o) => <li key={o}>{o}</li>)}
              </ul>
            </div>
            <div>
              <div className="text-sm font-medium mb-2">Core concepts</div>
              <ul className="space-y-2 text-sm text-muted-foreground">
                {active.keyPoints.map((k) => <li key={k} className="rounded-md bg-muted/30 border border-border/50 px-3 py-2">{k}</li>)}
              </ul>
            </div>
            <div>
              <div className="text-sm font-medium mb-2">Study resources (free)</div>
              <div className="flex flex-wrap gap-2">
                {active.resources.map((r) => <a key={r.url} href={r.url} target="_blank" rel="noreferrer" className="text-xs px-2 py-1 rounded border border-primary/30 text-primary hover:bg-primary/10">{r.title}</a>)}
              </div>
            </div>
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
              <div className="text-sm font-medium">Active recall drill</div>
              <p className="text-sm text-muted-foreground mt-1">{active.drill}</p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function SyllabusTab({ store, update }: { store: McatStore; update: (fn: (s: McatStore) => McatStore) => void }) {
  const [filter, setFilter] = useState<McatSectionId | "all">("all");
  const units = KHAN_MCAT_UNITS.filter((u) => filter === "all" || u.section === filter);
  const total = KHAN_MCAT_UNITS.reduce((n, u) => n + u.lessons.length, 0);
  const done = KHAN_MCAT_UNITS.reduce((n, u) => n + u.lessons.filter((_, i) => store.lessonProgress[`khan-${u.id}-${i}`]?.done).length, 0);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <CardTitle className="text-base">Khan Academy MCAT syllabus (mapped)</CardTitle>
              <p className="text-xs text-muted-foreground mt-1">Full unit/lesson map based on the Khan Academy MCAT course structure. {done}/{total} lessons checked off.</p>
            </div>
            <div className="flex gap-2 flex-wrap">
              <select className="h-8 rounded-md border bg-background px-2 text-xs" value={filter} onChange={(e) => setFilter(e.target.value as McatSectionId | "all")}>
                <option value="all">All sections</option>
                {MCAT_SECTIONS.map((s) => <option key={s.id} value={s.id}>{s.short}</option>)}
              </select>
              <a href="https://www.khanacademy.org/test-prep/mcat" target="_blank" rel="noreferrer" className="text-xs px-2 py-1.5 rounded border border-primary/30 text-primary hover:bg-primary/10">Open Khan Academy</a>
            </div>
          </div>
        </CardHeader>
      </Card>

      <div className="grid md:grid-cols-2 gap-4">
        {units.map((u) => {
          const uDone = u.lessons.filter((_, i) => store.lessonProgress[`khan-${u.id}-${i}`]?.done).length;
          return (
            <Card key={u.id}>
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Badge variant="secondary" className="uppercase mb-2">{u.section}</Badge>
                    <CardTitle className="text-sm leading-snug">{u.title}</CardTitle>
                    <p className="text-xs text-muted-foreground mt-1">{uDone}/{u.lessons.length} complete</p>
                  </div>
                  <a href={u.url} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline shrink-0">Khan unit</a>
                </div>
                <Progress value={u.lessons.length ? (uDone / u.lessons.length) * 100 : 0} className="h-1.5 mt-2" />
              </CardHeader>
              <CardContent className="space-y-1">
                {u.lessons.map((lesson, i) => {
                  const id = `khan-${u.id}-${i}`;
                  const checked = !!store.lessonProgress[id]?.done;
                  return (
                    <button key={id} onClick={() => update((s) => toggleLesson(s, id))} className="w-full text-left flex gap-2 text-sm py-1.5 px-1 rounded hover:bg-muted/40">
                      <span className={`mt-0.5 ${checked ? "text-primary" : "text-muted-foreground"}`}>{checked ? "✓" : "•"}</span>
                      <span className={checked ? "text-muted-foreground line-through" : "text-foreground/90"}>{lesson}</span>
                    </button>
                  );
                })}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
