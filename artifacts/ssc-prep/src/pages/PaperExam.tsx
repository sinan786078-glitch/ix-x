import { useState, useEffect, useRef, useCallback } from "react";
import { useRoute, Link, useLocation } from "wouter";
import {
  ChevronLeft, Clock, Send, RotateCcw, CheckCircle2, AlertCircle, Loader2,
  BookOpen, FileText, Timer, Trophy, ChevronDown, ChevronUp, Flag,
  Camera, PenLine, Grid3X3, X, CheckCheck
} from "lucide-react";
import { ALL_BOARD_PAPERS } from "../data/allPapers";
import { PREDICTED_PAPERS_2026, type Paper } from "../data/predictedPapers";
import { storage } from "../lib/storage";
import { getCurrentUser } from "../lib/auth";
import { doc, collection, addDoc, serverTimestamp, getDocs, query, orderBy } from "firebase/firestore";
import { db } from "../lib/firebase";

const ALL_PAPERS: Paper[] = [
  ...ALL_BOARD_PAPERS.map(p => ({ ...p, type: "board" as const, isPredicted: false as const } as Paper)),
  ...PREDICTED_PAPERS_2026,
];

const EXAM_STATE_KEY = (id: string) => `ssc_exam_state_v2_${id}`;
const EXAM_ATTEMPTS_KEY = (id: string) => `ssc_exam_attempts_v2_${id}`;

const OCR_SUBJECTS = ["algebra", "geometry", "mathematics", "maths", "math", "science", "physics", "chemistry"];

function isOCRSubject(subject: string): boolean {
  return OCR_SUBJECTS.some(s => subject.toLowerCase().includes(s));
}

interface ParsedQuestion {
  key: string;
  label: string;
  text: string;
  fullText: string;
  instruction: string;
  section: string;
  marks: number;
  parent?: string;
  parentText?: string;
  isSubQ: boolean;
  hasSubQuestions?: boolean; // true = context-only header, no answer box
  suggestOCR: boolean;
  type: "mcq" | "short" | "long" | "essay" | "numerical";
}

interface ExamState {
  paperId: string;
  answers: Record<string, string>;
  modes: Record<string, "text" | "ocr">;
  marked: string[];
  timePerQ: Record<string, number>;
  elapsedSeconds: number;
  startedAt: string;
  currentKey: string;
}

interface ExamAttempt {
  paperId: string;
  answers: Record<string, string>;
  timePerQ: Record<string, number>;
  elapsedSeconds: number;
  startedAt: string;
  submittedAt: string;
  aiReport: string;
  pendingEvaluation?: boolean;
  questionCount: number;
  answeredCount: number;
}

function fmtTime(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function parseDurationSeconds(duration: string): number {
  if (duration.includes("3")) return 3 * 3600;
  if (duration.includes("2.5") || duration.includes("2½")) return 2.5 * 3600;
  return 2 * 3600;
}

function speedLabel(actual: number, expected: number): { label: string; color: string; icon: string } {
  const ratio = actual / expected;
  if (ratio < 0.5) return { label: "🚀 Very Fast", color: "#10B981", icon: "🚀" };
  if (ratio < 0.9) return { label: "✓ Efficient", color: "#6366F1", icon: "✓" };
  if (ratio < 1.4) return { label: "⚠ Slightly Slow", color: "#F59E0B", icon: "⚠" };
  return { label: "❌ Very Slow", color: "#EF4444", icon: "❌" };
}

function detectQuestionType(text: string, subject: string): "mcq" | "short" | "long" | "essay" | "numerical" {
  const t = text.toLowerCase();
  const s = subject.toLowerCase();
  if (/choose|select|tick|correct option|multiple choice/i.test(t)) return "mcq";
  if (/calculate|find|solve|evaluate|compute|prove|derive|simplify/i.test(t)) return "numerical";
  if (/essay|write.*detail|explain.*detail|discuss.*length/i.test(t)) return "essay";
  if (s.includes("algebra") || s.includes("geometry") || s.includes("math")) return "numerical";
  if (/write.*note|explain|describe|distinguish|compare|define/i.test(t)) return "long";
  return "short";
}

function parsePaperQuestions(fullText: string, subject: string): ParsedQuestion[] {
  const lines = fullText.split("\n");
  const questions: ParsedQuestion[] = [];
  const ocrSuggest = isOCRSubject(subject);

  let currentSection = "";
  let currentParent: string | null = null;
  let currentParentLabel = "";
  let currentParentText = "";
  let currentInstruction = "";
  let pendingLines: string[] = [];
  let qNum = 0;

  const sectionRegex = /^[\s]*(SECTION\s+[A-Z]|Section\s+[A-Z]|PART\s+[A-Z]|Part\s+[A-Z]|Q\.?\s*[A-Z]\s*:)/i;
  const mainQRegex   = /^[\s]*(?:Q\.?\s*|Question\s+|Ques\s*\.?\s*)?(\d+)[.)]\s*(.*)/i;
  const subQRegex    = /^[\s]*\(([a-e]|i{1,3}v?|vi{1,3}|iv|ix|x{1,3})\)[.):]?\s*(.*)/i;
  const instrRegex   = /^[\s]*(Answer|Solve|Read|Write|Do|Fill|Match|Choose|Select|Give|State|Explain|Find|Calculate|Describe)/i;
  const marksRegex   = /\[(\d+)\s*(?:marks?)?\]|\((\d+)\s*(?:marks?)?\)\s*$/i;

  function extractMarks(text: string): number {
    const m = marksRegex.exec(text);
    if (m) return parseInt(m[1] ?? m[2] ?? "2");
    return 2;
  }

  function flushPending(): string {
    const result = pendingLines.join(" ").trim().slice(0, 300);
    pendingLines = [];
    return result;
  }

  for (let i = 0; i < lines.length; i++) {
    const raw  = lines[i];
    const line = raw.trim();
    if (!line) { pendingLines = []; continue; }

    const secMatch = sectionRegex.exec(line);
    if (secMatch) {
      currentSection = line.replace(/[*_]/g, "").trim();
      pendingLines = [];
      continue;
    }

    const mainMatch = mainQRegex.exec(line);
    if (mainMatch) {
      const num = parseInt(mainMatch[1]);
      if (num < 1 || num > 60) { pendingLines.push(line); continue; }
      if (qNum > 0 && num !== qNum + 1 && num !== qNum) { pendingLines.push(line); continue; }

      qNum = num;
      currentParent = String(num);
      currentParentLabel = `Q${num}`;
      currentParentText = mainMatch[2]?.trim() ?? "";
      currentInstruction = instrRegex.exec(currentParentText) ? currentParentText : "";
      pendingLines = [];

      const qMarks = extractMarks(currentParentText);
      const qType  = detectQuestionType(currentParentText, subject);

      questions.push({
        key:         currentParent,
        label:       currentParentLabel,
        text:        currentParentText.slice(0, 200),
        fullText:    currentParentText,
        instruction: currentInstruction,
        section:     currentSection,
        marks:       qMarks,
        isSubQ:      false,
        suggestOCR:  ocrSuggest,
        type:        qType,
      });
      continue;
    }

    const subMatch = subQRegex.exec(line);
    if (subMatch && currentParent) {
      const letter  = subMatch[1].toLowerCase();
      const key     = `${currentParent}${letter}`;
      const subText = subMatch[2]?.trim() ?? "";
      const instruction = currentInstruction || currentParentText;

      questions.push({
        key,
        label:       `${currentParentLabel}(${letter})`,
        text:        subText.slice(0, 200),
        fullText:    subText,
        instruction,
        section:     currentSection,
        marks:       extractMarks(subText) || extractMarks(currentParentText),
        parent:      currentParent,
        parentText:  currentParentText,
        isSubQ:      true,
        suggestOCR:  ocrSuggest,
        type:        detectQuestionType(subText || currentParentText, subject),
      });
      pendingLines = [];
      continue;
    }

    if (instrRegex.exec(line) && currentParent && !currentInstruction) {
      currentInstruction = line;
    }

    pendingLines.push(line);
    flushPending();
  }

  if (questions.length < 5) {
    const fallbackCount = Math.max(
      Math.min(
        Math.max(
          (fullText.match(/^\s*Q\.?\s*\d+[.)]/gim) ?? []).length,
          (fullText.match(/^\s*\d+\.\s/gim) ?? []).length
        ) || 30,
        40
      ),
      10
    );
    return Array.from({ length: fallbackCount }, (_, i) => ({
      key:         String(i + 1),
      label:       `Q${i + 1}`,
      text:        "",
      fullText:    "",
      instruction: "",
      section:     "",
      marks:       Math.round(80 / fallbackCount),
      isSubQ:      false,
      suggestOCR:  ocrSuggest,
      type:        "short" as const,
    }));
  }

  // Deduplicate
  const seen = new Set<string>();
  const deduped = questions.filter(q => {
    if (seen.has(q.key)) return false;
    seen.add(q.key);
    return true;
  });

  // Mark parent questions that have sub-questions — they become context-only headers
  const parentKeysWithSubs = new Set(deduped.filter(q => q.isSubQ).map(q => q.parent!));
  return deduped.map(q =>
    !q.isSubQ && parentKeysWithSubs.has(q.key) ? { ...q, hasSubQuestions: true } : q
  );
}

async function runOCR(imageFile: File): Promise<string> {
  try {
    const Tesseract = await import("tesseract.js");
    const result = await Tesseract.recognize(imageFile, "eng", {
      logger: () => {},
    });
    return result.data.text.trim();
  } catch {
    throw new Error("OCR failed. Please try typing your answer instead.");
  }
}

export default function PaperExam() {
  const [, params] = useRoute("/paper/:id/exam");
  const [, setLoc] = useLocation();
  const paperId = params?.id ?? "";
  const paper = ALL_PAPERS.find(p => p.id === paperId);

  const [questions, setQuestions] = useState<ParsedQuestion[]>([]);
  const [tab, setTab] = useState<"paper" | "answers">("paper");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [modes, setModes] = useState<Record<string, "text" | "ocr">>({});
  const [marked, setMarked] = useState<Set<string>>(new Set());
  const [timePerQ, setTimePerQ] = useState<Record<string, number>>({});
  const [elapsed, setElapsed] = useState(0);
  const [running, setRunning] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [aiReport, setAiReport] = useState<string | null>(null);
  const [pendingEval, setPendingEval] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState<ExamAttempt[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<string>("");
  const [confirmed, setConfirmed] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [ocrLoading, setOcrLoading] = useState<Record<string, boolean>>({});

  const activeKeyRef = useRef<string | null>(null);
  const qStartRef = useRef<number>(Date.now());
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoSaveRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const user = getCurrentUser();

  const durationSecs = paper ? parseDurationSeconds(paper.duration) : 7200;
  const remaining = Math.max(0, durationSecs - elapsed);
  const pct = Math.max(0, (remaining / durationSecs) * 100);
  const isOverTime = elapsed > durationSecs;
  const leafQuestions = questions.filter(q => !q.hasSubQuestions);
  const answeredCount = leafQuestions.filter(q => answers[q.key]?.trim()).length;
  const totalQ = leafQuestions.length;

  useEffect(() => {
    if (!paper) return;
    const parsed = parsePaperQuestions(paper.fullText, paper.subject);
    setQuestions(parsed);
  }, [paper]);

  useEffect(() => {
    if (!paperId || questions.length === 0) return;
    const saved = localStorage.getItem(EXAM_STATE_KEY(paperId));
    if (saved) {
      try {
        const s: ExamState = JSON.parse(saved);
        setAnswers(s.answers ?? {});
        setModes(s.modes ?? {});
        setMarked(new Set(s.marked ?? []));
        setTimePerQ(s.timePerQ ?? {});
        setElapsed(s.elapsedSeconds ?? 0);
        setStartedAt(s.startedAt ?? new Date().toISOString());
        setActiveKey(s.currentKey ?? null);
        setConfirmed(true);
      } catch {}
    }
    const hist = localStorage.getItem(EXAM_ATTEMPTS_KEY(paperId));
    if (hist) {
      try { setAttempts(JSON.parse(hist)); } catch {}
    }
  }, [paperId, questions.length]);

  useEffect(() => {
    if (running) {
      timerRef.current = setInterval(() => setElapsed(e => e + 1), 1000);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [running]);

  const saveState = useCallback(() => {
    if (!paperId || submitted) return;
    const state: ExamState = {
      paperId, answers, modes, marked: Array.from(marked),
      timePerQ, elapsedSeconds: elapsed, startedAt,
      currentKey: activeKey ?? "",
    };
    localStorage.setItem(EXAM_STATE_KEY(paperId), JSON.stringify(state));
  }, [paperId, answers, modes, marked, timePerQ, elapsed, startedAt, activeKey, submitted]);

  useEffect(() => {
    if (!running) return;
    autoSaveRef.current = setInterval(saveState, 15000);
    return () => { if (autoSaveRef.current) clearInterval(autoSaveRef.current); };
  }, [running, saveState]);

  useEffect(() => { saveState(); }, [answers, elapsed]);

  function startExam() {
    const now = new Date().toISOString();
    setStartedAt(now);
    setRunning(true);
    setConfirmed(true);
    setTab("answers");
  }

  function handleQFocus(key: string) {
    if (activeKeyRef.current && activeKeyRef.current !== key) {
      const spent = Math.floor((Date.now() - qStartRef.current) / 1000);
      setTimePerQ(prev => ({ ...prev, [activeKeyRef.current!]: (prev[activeKeyRef.current!] ?? 0) + spent }));
    }
    activeKeyRef.current = key;
    qStartRef.current = Date.now();
    setActiveKey(key);
  }

  function handleQBlur() {
    if (activeKeyRef.current) {
      const spent = Math.floor((Date.now() - qStartRef.current) / 1000);
      setTimePerQ(prev => ({ ...prev, [activeKeyRef.current!]: (prev[activeKeyRef.current!] ?? 0) + spent }));
      activeKeyRef.current = null;
    }
    setActiveKey(null);
  }

  function toggleMark(key: string) {
    setMarked(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function setMode(key: string, mode: "text" | "ocr") {
    setModes(prev => ({ ...prev, [key]: mode }));
  }

  async function handleImageUpload(key: string, file: File) {
    setOcrLoading(prev => ({ ...prev, [key]: true }));
    try {
      const text = await runOCR(file);
      setAnswers(prev => ({ ...prev, [key]: text }));
    } catch (err) {
      alert(err instanceof Error ? err.message : "OCR failed");
    } finally {
      setOcrLoading(prev => ({ ...prev, [key]: false }));
    }
  }

  function getQStatus(key: string): "answered" | "marked" | "unanswered" {
    if (answers[key]?.trim()) return "answered";
    if (marked.has(key)) return "marked";
    return "unanswered";
  }

  function scrollToQuestion(key: string) {
    setShowPalette(false);
    const el = document.getElementById(`q-${key}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function doSubmit() {
    if (!paper) return;
    setShowConfirm(false);
    setRunning(false);
    saveState();

    if (activeKeyRef.current) {
      const spent = Math.floor((Date.now() - qStartRef.current) / 1000);
      const k = activeKeyRef.current;
      setTimePerQ(prev => ({ ...prev, [k]: (prev[k] ?? 0) + spent }));
      activeKeyRef.current = null;
    }

    setSubmitted(true);
    setAiLoading(true);
    setAiError(null);

    const paperText = paper.fullText.slice(0, 4000);
    const expectedPerQ = Math.round(durationSecs / Math.max(totalQ, 1));

    const answersText = questions
      .filter(q => answers[q.key]?.trim())
      .map(q => `${q.label}: ${answers[q.key]}`)
      .join("\n\n");

    const timingText = Object.entries(timePerQ)
      .map(([k, t]) => {
        const qLabel = questions.find(q => q.key === k)?.label ?? `Q${k}`;
        const sp = speedLabel(t, expectedPerQ);
        return `${qLabel}: ${fmtTime(t)} (${sp.label})`;
      })
      .join("\n");

    const prompt = `EXAMINER EVALUATION REQUEST

Subject: ${paper.subject}
Year: ${paper.year}
Total Marks: ${paper.totalMarks}
Duration: ${paper.duration}
Time Taken by Student: ${fmtTime(elapsed)}
Questions Answered: ${answeredCount} / ${totalQ}

QUESTION PAPER (excerpt):
${paperText}

STUDENT'S ANSWERS:
${answersText || "No answers submitted"}

TIME PER QUESTION:
${timingText || "Not tracked"}

As a strict Maharashtra SSC Board examiner, evaluate EACH answered question:
• Marks awarded out of expected marks
• What was correct
• What was missing or wrong
• Ideal answer pointer

Then provide:
═══════════════════════
TOTAL SCORE: XX / ${paper.totalMarks}
PERCENTAGE: XX%
GRADE: (A1 ≥91%, A2 81–90%, B1 71–80%, B2 61–70%, C1 51–60%, C2 41–50%, D 35–40%, E <35%)
RESULT: Pass / Fail

STRENGTHS:
• [what the student did well]

AREAS FOR IMPROVEMENT:
• [what needs work]

TIME MANAGEMENT ANALYSIS:
[Compare actual time per question vs expected ${fmtTime(expectedPerQ)}/question. Flag 🚀 Fast / ⚠ Slow / ❌ Very Slow sections.]

WEAK CHAPTERS TO REVISE:
• [specific chapters from the Maharashtra SSC syllabus]

STUDY PLAN:
• [3–5 specific, actionable steps based on performance]

READINESS SCORE: X / 10
═══════════════════════`;

    try {
      const res = await fetch("/api/gemini", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [{ role: "user", content: prompt }],
          subject: paper.subject,
          context: `Full board exam evaluation for ${paper.subject} ${paper.year}.`,
          mode: "examiner",
        }),
      });

      const data = await res.json() as { reply?: string; message?: string; pendingEvaluation?: boolean };
      const isPending = data.pendingEvaluation === true;
      const report = data.reply ?? data.message ?? "AI evaluation not available.";

      setAiReport(report);
      setPendingEval(isPending);

      const attempt: ExamAttempt = {
        paperId, answers, timePerQ, elapsedSeconds: elapsed,
        startedAt, submittedAt: new Date().toISOString(),
        aiReport: report, pendingEvaluation: isPending,
        questionCount: totalQ, answeredCount,
      };
      const newAttempts = [attempt, ...attempts].slice(0, 10);
      setAttempts(newAttempts);
      localStorage.setItem(EXAM_ATTEMPTS_KEY(paperId), JSON.stringify(newAttempts));
      localStorage.removeItem(EXAM_STATE_KEY(paperId));

      if (user) {
        try {
          await addDoc(collection(doc(db, "paperAttempts", user.uid), "attempts"), {
            paperId, subject: paper.subject, year: paper.year,
            totalMarks: paper.totalMarks, elapsedSeconds: elapsed,
            answeredCount, questionCount: totalQ,
            startedAt, submittedAt: serverTimestamp(),
            aiReport: report, pendingEvaluation: isPending,
            timePerQ,
          });
        } catch {}
      }
    } catch {
      setAiError("Could not connect to AI Examiner. Check your internet connection.");
    } finally {
      setAiLoading(false);
    }
  }

  function handleRestart() {
    localStorage.removeItem(EXAM_STATE_KEY(paperId));
    setAnswers({}); setModes({}); setMarked(new Set()); setTimePerQ({});
    setElapsed(0); setSubmitted(false); setAiReport(null);
    setPendingEval(false); setAiError(null); setRunning(false);
    setConfirmed(false); setTab("paper");
    activeKeyRef.current = null;
  }

  if (!paper) return (
    <div className="p-8 text-center" style={{ color: "var(--text-muted)" }}>
      <p>Paper not found.</p>
      <Link href="/papers" className="text-sm mt-2 inline-block" style={{ color: "var(--accent)" }}>← Back</Link>
    </div>
  );

  const timeColor = remaining < 300 ? "#EF4444" : pct < 25 ? "#F59E0B" : "var(--accent)";
  const markedCount = marked.size;

  return (
    <div className="min-h-screen flex flex-col" style={{ background: "var(--bg)" }}>
      <style>{`
        .exam-answer:focus { border-color: var(--accent) !important; outline: none; }
        @keyframes ex-spin { to { transform: rotate(360deg); } }
        @keyframes pulse-slow { 0%,100%{opacity:1} 50%{opacity:0.5} }
        .exam-answer { transition: border-color 0.15s; }
      `}</style>

      {/* ── Header ── */}
      <div className="sticky top-0 z-30 px-4 pt-10 pb-3" style={{ background: "var(--bg)", borderBottom: "1px solid var(--border)" }}>
        <div className="flex items-center justify-between mb-2">
          <Link href={`/paper/${paperId}`}>
            <div className="flex items-center gap-1.5" style={{ color: "var(--text-muted)" }}>
              <ChevronLeft className="w-4 h-4" /><span className="text-sm">Paper</span>
            </div>
          </Link>

          <div className="flex items-center gap-2">
            {confirmed && (
              <>
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full" style={{ background: isOverTime ? "#EF444422" : "var(--surface)", border: `1px solid ${timeColor}33` }}>
                  <Clock className="w-3.5 h-3.5" style={{ color: timeColor }} />
                  <span className="text-sm font-mono font-bold" style={{ color: timeColor }}>
                    {isOverTime ? "+" : ""}{fmtTime(isOverTime ? elapsed - durationSecs : remaining)}
                  </span>
                </div>
                {!submitted && (
                  <button onClick={() => setShowPalette(v => !v)} className="flex items-center gap-1 px-2 py-1.5 rounded-xl text-xs font-semibold" style={{ background: "var(--surface)", color: "var(--text-muted)", border: "1px solid var(--border)" }}>
                    <Grid3X3 className="w-3.5 h-3.5" />
                    <span>{answeredCount}/{totalQ}</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        <div className="mb-2">
          <div className="flex items-center gap-2">
            <h1 className="text-base font-bold" style={{ color: "var(--text)" }}>{paper.subject}</h1>
            <span className="text-[10px] px-2 py-0.5 rounded font-bold" style={{ background: "#6366F122", color: "#6366F1" }}>
              {paper.isPredicted ? "⭐ PREDICTED" : "📋 BOARD"} {paper.year}
            </span>
          </div>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>⏱ {paper.duration} · {paper.totalMarks} marks · Full Paper Exam</p>
        </div>

        {confirmed && !submitted && (
          <div className="flex gap-1">
            {(["paper", "answers"] as const).map(t => (
              <button key={t} onClick={() => setTab(t)} className="flex-1 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5" style={{ background: tab === t ? "var(--accent)" : "var(--surface)", color: tab === t ? "var(--accent-fg)" : "var(--text-muted)", border: "1px solid var(--border)" }}>
                {t === "paper" ? <><BookOpen className="w-3 h-3" /> Paper</> : <><FileText className="w-3 h-3" /> Answers</>}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ── Question Palette Drawer ── */}
      {showPalette && confirmed && !submitted && (
        <div className="fixed inset-0 z-40 flex flex-col justify-end" style={{ background: "rgba(0,0,0,0.5)" }} onClick={() => setShowPalette(false)}>
          <div className="rounded-t-3xl p-5" style={{ background: "var(--bg)", maxHeight: "60vh", overflowY: "auto" }} onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <p className="text-sm font-bold" style={{ color: "var(--text)" }}>Question Palette</p>
              <button onClick={() => setShowPalette(false)}><X className="w-4 h-4" style={{ color: "var(--text-muted)" }} /></button>
            </div>
            <div className="flex gap-3 mb-4 flex-wrap">
              {[
                { color: "#10B981", bg: "#10B98122", label: "Answered" },
                { color: "#F59E0B", bg: "#F59E0B22", label: "Marked" },
                { color: "var(--text-muted)", bg: "var(--surface)", label: "Not answered" },
              ].map(item => (
                <div key={item.label} className="flex items-center gap-1.5">
                  <div className="w-3 h-3 rounded-sm" style={{ background: item.bg, border: `1px solid ${item.color}` }} />
                  <span className="text-[10px]" style={{ color: "var(--text-muted)" }}>{item.label}</span>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              {leafQuestions.map(q => {
                const status = getQStatus(q.key);
                const isActive = activeKey === q.key;
                const colors = {
                  answered: { bg: "#10B98122", border: "#10B98188", text: "#10B981" },
                  marked:   { bg: "#F59E0B22", border: "#F59E0B88", text: "#F59E0B" },
                  unanswered: { bg: "var(--surface)", border: "var(--border)", text: "var(--text-muted)" },
                };
                const c = isActive ? { bg: "#6366F122", border: "#6366F188", text: "#6366F1" } : colors[status];
                return (
                  <button key={q.key} onClick={() => { setTab("answers"); scrollToQuestion(q.key); }} className="w-10 h-8 rounded-lg text-xs font-bold" style={{ background: c.bg, border: `1px solid ${c.border}`, color: c.text }}>
                    {q.label.replace("Q", "").slice(0, 4)}
                  </button>
                );
              })}
            </div>
            {markedCount > 0 && (
              <p className="text-xs mt-4" style={{ color: "#F59E0B" }}>⚑ {markedCount} question{markedCount > 1 ? "s" : ""} marked for review</p>
            )}
          </div>
        </div>
      )}

      {/* ── Submit Confirmation Modal ── */}
      {showConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-6" style={{ background: "rgba(0,0,0,0.6)" }}>
          <div className="w-full max-w-sm rounded-3xl p-6" style={{ background: "var(--bg)", border: "1px solid var(--border)" }}>
            <div className="text-4xl text-center mb-4">📋</div>
            <h3 className="text-base font-bold text-center mb-2" style={{ color: "var(--text)" }}>Submit Exam?</h3>
            <div className="rounded-2xl p-4 mb-4" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
              <div className="flex justify-between text-xs mb-2">
                <span style={{ color: "var(--text-muted)" }}>Answered</span>
                <span className="font-bold" style={{ color: "#10B981" }}>{answeredCount} / {totalQ}</span>
              </div>
              <div className="flex justify-between text-xs mb-2">
                <span style={{ color: "var(--text-muted)" }}>Marked for review</span>
                <span className="font-bold" style={{ color: "#F59E0B" }}>{markedCount}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span style={{ color: "var(--text-muted)" }}>Not answered</span>
                <span className="font-bold" style={{ color: "#EF4444" }}>{totalQ - answeredCount}</span>
              </div>
            </div>
            {totalQ - answeredCount > 0 && (
              <p className="text-xs text-center mb-4" style={{ color: "#F59E0B" }}>
                ⚠️ {totalQ - answeredCount} question{totalQ - answeredCount > 1 ? "s" : ""} unanswered. You can go back and answer them.
              </p>
            )}
            <div className="flex gap-3">
              <button onClick={() => setShowConfirm(false)} className="flex-1 py-3 rounded-2xl text-sm font-semibold" style={{ background: "var(--surface)", color: "var(--text-muted)", border: "1px solid var(--border)" }}>
                Go Back
              </button>
              <button onClick={doSubmit} className="flex-1 py-3 rounded-2xl text-sm font-bold" style={{ background: "#6366F1", color: "#fff" }}>
                Submit Now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Content ── */}
      <div className="flex-1 overflow-auto">

        {/* ── Start Screen ── */}
        {!confirmed && (
          <div className="px-4 py-8 flex flex-col items-center gap-6 text-center max-w-sm mx-auto">
            <div className="text-6xl">📋</div>
            <div>
              <h2 className="text-xl font-bold mb-2" style={{ color: "var(--text)" }}>Full Paper Exam</h2>
              <p className="text-sm leading-relaxed" style={{ color: "var(--text-muted)" }}>
                {paper.subject} · {paper.year} · {paper.duration} · {paper.totalMarks} marks
              </p>
            </div>
            <div className="w-full rounded-2xl p-4 text-left" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
              <p className="text-xs font-bold mb-3" style={{ color: "var(--accent)" }}>What to expect:</p>
              {[
                "⏱ Live countdown timer — real exam conditions",
                "📝 Dynamic answer sheet from actual paper",
                "📷 OCR image upload for maths/diagrams",
                "⚑ Mark questions for review",
                "🗂 Question palette — jump to any question",
                "💾 Auto-saves every 15 seconds",
                "🤖 AI Examiner marks your paper after submission",
                "📊 Time management + improvement analysis",
                "📈 All attempts stored in history",
              ].map(item => (
                <p key={item} className="text-xs mb-1.5" style={{ color: "var(--text-muted)" }}>{item}</p>
              ))}
            </div>
            {attempts.length > 0 && (
              <div className="w-full rounded-2xl p-3" style={{ background: "#F59E0B11", border: "1px solid #F59E0B33" }}>
                <p className="text-xs" style={{ color: "#F59E0B" }}>
                  ⚠️ You have {attempts.length} previous attempt{attempts.length > 1 ? "s" : ""} for this paper.
                </p>
              </div>
            )}
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              {totalQ > 0 ? `${totalQ} questions detected from paper` : "Loading questions…"}
            </p>
            <button onClick={startExam} className="w-full py-4 rounded-2xl text-base font-bold flex items-center justify-center gap-2" style={{ background: "var(--accent)", color: "var(--accent-fg)" }}>
              <Timer className="w-5 h-5" /> Start Exam
            </button>
            <button onClick={() => setLoc(`/paper/${paperId}`)} className="text-sm" style={{ color: "var(--text-muted)" }}>
              ← Back to paper
            </button>
          </div>
        )}

        {/* ── Paper Text Tab ── */}
        {confirmed && !submitted && tab === "paper" && (
          <div className="px-4 py-4">
            <div className="rounded-2xl p-4" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
              <pre className="text-xs leading-relaxed whitespace-pre-wrap" style={{ color: "var(--text)", fontFamily: "'Inter', sans-serif", lineHeight: "1.7", direction: paper.rtl ? "rtl" : "ltr" }}>
                {paper.fullText}
              </pre>
            </div>
            <button onClick={() => setTab("answers")} className="w-full mt-4 py-3 rounded-2xl text-sm font-semibold flex items-center justify-center gap-2" style={{ background: "var(--accent)", color: "var(--accent-fg)" }}>
              <FileText className="w-4 h-4" /> Go to Answer Sheet
            </button>
          </div>
        )}

        {/* ── Answer Sheet Tab ── */}
        {confirmed && !submitted && tab === "answers" && (
          <div className="px-4 py-4">
            <div className="flex items-center justify-between mb-3">
              <p className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                Answer Sheet — {totalQ} questions
              </p>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>{answeredCount} answered · {markedCount} marked</p>
            </div>

            <div className="flex flex-col gap-4">
              {questions.map((q, idx) => {
                const sectionChanged = q.section && (idx === 0 || questions[idx - 1].section !== q.section);

                // ── PARENT CONTEXT HEADER (has sub-questions — no answer box) ──
                if (q.hasSubQuestions) {
                  return (
                    <div key={q.key} id={`q-${q.key}`} style={{ scrollMarginTop: "160px" }}>
                      {sectionChanged && (
                        <div className="mb-2 px-2 py-1.5 rounded-lg" style={{ background: "#6366F115", border: "1px solid #6366F130" }}>
                          <p className="text-[11px] font-bold tracking-widest uppercase" style={{ color: "#6366F1" }}>📑 {q.section}</p>
                        </div>
                      )}
                      <div className="rounded-2xl p-3" style={{ background: "#6366F108", border: "1px solid #6366F130" }}>
                        <div className="flex items-center gap-2 mb-2">
                          <span className="text-sm font-bold" style={{ color: "#6366F1" }}>{q.label}</span>
                          {q.marks > 0 && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-md font-bold" style={{ background: "#F59E0B22", color: "#F59E0B", border: "1px solid #F59E0B44" }}>
                              {q.marks} mark{q.marks !== 1 ? "s" : ""}
                            </span>
                          )}
                          <span className="text-[9px] px-1.5 py-0.5 rounded-md uppercase tracking-wide font-semibold" style={{ background: "#6366F122", color: "#6366F1", border: "1px solid #6366F133" }}>
                            {q.text ? "multi-part" : q.type}
                          </span>
                        </div>
                        {q.text && (
                          <p className="text-xs leading-relaxed font-medium mb-1" style={{ color: "var(--text)" }}>{q.text}</p>
                        )}
                        {q.instruction && q.instruction !== q.text && (
                          <p className="text-[11px] leading-relaxed" style={{ color: "var(--text-muted)" }}>📌 {q.instruction}</p>
                        )}
                        <p className="text-[10px] mt-2 font-semibold uppercase tracking-wide" style={{ color: "#6366F1" }}>↓ Answer each part below</p>
                      </div>
                    </div>
                  );
                }

                // ── LEAF QUESTION (sub-question or standalone — gets answer box) ──
                const isActive = activeKey === q.key;
                const hasAnswer = !!(answers[q.key]?.trim());
                const isMarked = marked.has(q.key);
                const tSpent = timePerQ[q.key] ?? 0;
                const mode = modes[q.key] ?? "text";
                const isOcrLoading = ocrLoading[q.key];
                const borderColor = isActive ? "#6366F188" : hasAnswer ? "#10B98133" : isMarked ? "#F59E0B44" : "var(--border)";
                const bgColor = isActive ? "#6366F108" : isMarked && !hasAnswer ? "#F59E0B08" : "var(--surface)";

                // Find the next leaf question for navigation
                const nextLeaf = questions.slice(idx + 1).find(nq => !nq.hasSubQuestions);

                return (
                  <div key={q.key} id={`q-${q.key}`} className="rounded-2xl p-3" style={{ background: bgColor, border: `1px solid ${borderColor}`, transition: "all 0.15s", scrollMarginTop: "160px" }}>
                    {/* Section header — only if section changes and parent didn't already show it */}
                    {sectionChanged && !q.isSubQ && (
                      <div className="mb-3 -mx-1 px-2 py-1.5 rounded-lg" style={{ background: "#6366F115", border: "1px solid #6366F130" }}>
                        <p className="text-[11px] font-bold tracking-widest uppercase" style={{ color: "#6366F1" }}>📑 {q.section}</p>
                      </div>
                    )}

                    {/* Parent context — shown for sub-questions (their parent is a header above) */}
                    {q.isSubQ && q.parentText && (
                      <div className="mb-2 p-2 rounded-lg" style={{ background: "var(--bg)", border: "1px solid var(--border)" }}>
                        <p className="text-[10px] font-semibold uppercase tracking-wide mb-0.5" style={{ color: "var(--text-muted)" }}>📋 Context</p>
                        <p className="text-[11px] leading-relaxed" style={{ color: "var(--text)" }}>{q.parentText}</p>
                      </div>
                    )}

                    {/* Question header */}
                    <div className="flex items-start justify-between mb-2 gap-2">
                      <div className="flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap mb-1">
                          <span className="text-sm font-bold" style={{ color: isActive ? "#6366F1" : hasAnswer ? "#10B981" : isMarked ? "#F59E0B" : "var(--text)" }}>
                            {q.label}
                          </span>
                          {q.marks > 0 && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-md font-bold" style={{ background: "#F59E0B22", color: "#F59E0B", border: "1px solid #F59E0B44" }}>
                              {q.marks} mark{q.marks !== 1 ? "s" : ""}
                            </span>
                          )}
                          <span className="text-[9px] px-1.5 py-0.5 rounded-md uppercase tracking-wide" style={{ background: "var(--surface)", color: "var(--text-muted)", border: "1px solid var(--border)" }}>
                            {q.type}
                          </span>
                          {isMarked && <span className="text-[10px] font-semibold" style={{ color: "#F59E0B" }}>⚑ Review</span>}
                        </div>
                        {q.text && (
                          <p className="text-xs leading-relaxed font-medium" style={{ color: "var(--text)" }}>{q.text}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0 ml-2">
                        {tSpent > 0 && <span className="text-[10px]" style={{ color: "var(--text-muted)" }}><Timer style={{ width: 9, height: 9, display: "inline", marginRight: 2 }} />{fmtTime(tSpent)}</span>}
                        {hasAnswer && <CheckCircle2 className="w-3.5 h-3.5" style={{ color: "#10B981" }} />}
                        <button onClick={() => toggleMark(q.key)} className="p-1 rounded-lg" style={{ background: isMarked ? "#F59E0B22" : "transparent" }} title="Mark for review">
                          <Flag className="w-3.5 h-3.5" style={{ color: isMarked ? "#F59E0B" : "var(--text-muted)" }} />
                        </button>
                      </div>
                    </div>

                    {/* Mode toggle — OCR only for applicable subjects */}
                    <div className="flex gap-1.5 mb-2">
                      <button onClick={() => setMode(q.key, "text")} className="flex-1 py-1.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5" style={{ background: mode === "text" ? "#6366F122" : "var(--bg)", color: mode === "text" ? "#6366F1" : "var(--text-muted)", border: `1px solid ${mode === "text" ? "#6366F155" : "var(--border)"}` }}>
                        <PenLine className="w-3 h-3" /> ✍ Type Answer
                      </button>
                      {q.suggestOCR && (
                        <button onClick={() => setMode(q.key, "ocr")} className="flex-1 py-1.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5" style={{ background: mode === "ocr" ? "#10B98122" : "var(--bg)", color: mode === "ocr" ? "#10B981" : "var(--text-muted)", border: `1px solid ${mode === "ocr" ? "#10B98155" : "var(--border)"}` }}>
                          <Camera className="w-3 h-3" /> 📷 Upload Image
                        </button>
                      )}
                    </div>

                    {/* OCR upload zone */}
                    {mode === "ocr" && q.suggestOCR && (
                      <div className="mb-2">
                        <label className="flex flex-col items-center gap-2 py-4 rounded-xl cursor-pointer" style={{ border: "2px dashed var(--border)", background: "var(--bg)" }}>
                          {isOcrLoading ? (
                            <>
                              <Loader2 className="w-5 h-5" style={{ color: "#10B981", animation: "ex-spin 1s linear infinite" }} />
                              <span className="text-xs" style={{ color: "var(--text-muted)" }}>Reading image with OCR…</span>
                            </>
                          ) : (
                            <>
                              <Camera className="w-5 h-5" style={{ color: "var(--text-muted)" }} />
                              <span className="text-xs" style={{ color: "var(--text-muted)" }}>Tap to upload handwritten answer</span>
                              <span className="text-[10px]" style={{ color: "var(--text-muted)" }}>Supports maths, diagrams, graphs</span>
                            </>
                          )}
                          <input type="file" accept="image/*" capture="environment" className="hidden" onChange={e => { if (e.target.files?.[0]) handleImageUpload(q.key, e.target.files[0]); }} />
                        </label>
                        {hasAnswer && <p className="text-[10px] mt-1 px-1" style={{ color: "#10B981" }}>✓ OCR text extracted — review below</p>}
                      </div>
                    )}

                    {/* Answer textarea */}
                    <textarea
                      className="exam-answer w-full resize-none text-sm"
                      value={answers[q.key] ?? ""}
                      onChange={e => setAnswers(prev => ({ ...prev, [q.key]: e.target.value }))}
                      onFocus={() => handleQFocus(q.key)}
                      onBlur={handleQBlur}
                      placeholder={mode === "ocr" ? "OCR text will appear here — you can also edit it…" : `Answer for ${q.label}…`}
                      rows={q.type === "essay" ? 8 : q.type === "long" ? 5 : 3}
                      style={{ background: "var(--bg)", border: "1px solid var(--border)", borderRadius: 10, padding: "8px 10px", color: "var(--text)", fontSize: 13, fontFamily: "inherit", lineHeight: 1.5, outline: "none", width: "100%" }}
                    />

                    {/* Next question navigation */}
                    {nextLeaf && (
                      <button onClick={() => scrollToQuestion(nextLeaf.key)} className="w-full mt-2 py-1.5 rounded-xl text-xs" style={{ color: "var(--text-muted)", border: "1px solid var(--border)", background: "transparent" }}>
                        Next → {nextLeaf.label}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-6 flex flex-col gap-3">
              <button onClick={() => setShowConfirm(true)} className="w-full py-4 rounded-2xl text-base font-bold flex items-center justify-center gap-2" style={{ background: "#6366F1", color: "#fff" }}>
                <Send className="w-4 h-4" /> Submit for AI Evaluation
              </button>
              <button onClick={handleRestart} className="w-full py-3 rounded-2xl text-sm flex items-center justify-center gap-2" style={{ background: "var(--surface)", color: "var(--text-muted)", border: "1px solid var(--border)" }}>
                <RotateCcw className="w-3.5 h-3.5" /> Restart Exam
              </button>
            </div>
          </div>
        )}

        {/* ── Results / AI Report ── */}
        {submitted && (
          <div className="px-4 py-4 flex flex-col gap-4">

            {/* Summary bar */}
            <div className="rounded-2xl p-4 flex items-center gap-4" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
              <div className="text-4xl">📊</div>
              <div>
                <p className="text-sm font-bold" style={{ color: "var(--text)" }}>Exam Submitted</p>
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>{fmtTime(elapsed)} · {answeredCount}/{totalQ} answered · {paper.totalMarks} marks</p>
              </div>
            </div>

            {/* AI Loading */}
            {aiLoading && (
              <div className="rounded-2xl p-6 text-center" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
                <div className="text-4xl mb-3" style={{ animation: "pulse-slow 2s ease-in-out infinite" }}>🐢</div>
                <p className="text-sm font-semibold" style={{ color: "var(--text)" }}>AI Examiner is evaluating your paper…</p>
                <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>This may take 15–45 seconds</p>
              </div>
            )}

            {/* AI Error */}
            {aiError && !aiLoading && (
              <div className="rounded-2xl p-4 flex items-start gap-3" style={{ background: "#EF444411", border: "1px solid #EF444433" }}>
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" style={{ color: "#EF4444" }} />
                <p className="text-sm" style={{ color: "#EF4444" }}>{aiError}</p>
              </div>
            )}

            {/* Pending Evaluation */}
            {pendingEval && aiReport && !aiLoading && (
              <div className="rounded-2xl p-5 text-center" style={{ background: "#F59E0B11", border: "1px solid #F59E0B33" }}>
                <div className="text-4xl mb-3">🐢</div>
                <p className="text-sm font-bold mb-1" style={{ color: "#F59E0B" }}>Tortoise AI is resting</p>
                <p className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
                  Your answers are saved safely. AI evaluation will retry automatically when the service recovers.
                </p>
              </div>
            )}

            {/* AI Report */}
            {aiReport && !aiLoading && !pendingEval && (
              <div className="rounded-2xl p-4" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
                <div className="flex items-center gap-2 mb-3">
                  <Trophy className="w-4 h-4" style={{ color: "#F59E0B" }} />
                  <p className="text-sm font-bold" style={{ color: "var(--text)" }}>AI Examiner Report</p>
                </div>
                <pre className="text-xs leading-relaxed whitespace-pre-wrap" style={{ color: "var(--text)", fontFamily: "inherit", lineHeight: "1.7" }}>
                  {aiReport}
                </pre>
              </div>
            )}

            {/* Time Analysis */}
            {Object.keys(timePerQ).length > 0 && (
              <div className="rounded-2xl p-4" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
                <p className="text-sm font-bold mb-3" style={{ color: "var(--text)" }}>⏱ Time Management</p>
                <div className="flex flex-col gap-2">
                  {Object.entries(timePerQ)
                    .sort((a, b) => Number(b[1]) - Number(a[1]))
                    .slice(0, 15)
                    .map(([k, t]) => {
                      const expectedPerQ = Math.round(durationSecs / Math.max(totalQ, 1));
                      const sp = speedLabel(t, expectedPerQ);
                      const qLabel = questions.find(q => q.key === k)?.label ?? `Q${k}`;
                      return (
                        <div key={k} className="flex items-center gap-3">
                          <span className="text-xs font-bold w-12 flex-shrink-0" style={{ color: "var(--text-muted)" }}>{qLabel}</span>
                          <div className="flex-1 h-1.5 rounded-full" style={{ background: "var(--border)" }}>
                            <div style={{ width: `${Math.min(100, (t / Math.max(expectedPerQ * 2, 1)) * 100)}%`, height: "100%", background: sp.color, borderRadius: "999px" }} />
                          </div>
                          <span className="text-xs w-14 text-right flex-shrink-0" style={{ color: "var(--text-muted)" }}>{fmtTime(t)}</span>
                          <span className="text-[10px] flex-shrink-0">{sp.icon}</span>
                        </div>
                      );
                    })}
                </div>
                <p className="text-xs mt-3" style={{ color: "var(--text-muted)" }}>
                  Expected per question: {fmtTime(Math.round(durationSecs / Math.max(totalQ, 1)))} · Total: {fmtTime(elapsed)}
                </p>
              </div>
            )}

            <button onClick={handleRestart} className="w-full py-3 rounded-2xl text-sm font-semibold flex items-center justify-center gap-2" style={{ background: "var(--surface)", color: "var(--text-muted)", border: "1px solid var(--border)" }}>
              <RotateCcw className="w-3.5 h-3.5" /> Retake Exam (New Attempt)
            </button>

            {/* Attempt History */}
            {attempts.length > 0 && (
              <div className="rounded-2xl overflow-hidden" style={{ border: "1px solid var(--border)" }}>
                <button onClick={() => setShowHistory(v => !v)} className="w-full flex items-center justify-between p-4" style={{ background: "var(--surface)", border: "none", cursor: "pointer" }}>
                  <p className="text-sm font-bold" style={{ color: "var(--text)" }}>📈 Attempt History ({attempts.length})</p>
                  {showHistory ? <ChevronUp className="w-4 h-4" style={{ color: "var(--text-muted)" }} /> : <ChevronDown className="w-4 h-4" style={{ color: "var(--text-muted)" }} />}
                </button>
                {showHistory && attempts.map((att, i) => (
                  <div key={i} style={{ padding: "12px 16px", borderTop: "1px solid var(--border)", background: "var(--bg)" }}>
                    <div className="flex items-center justify-between mb-1">
                      <p className="text-xs font-bold" style={{ color: "var(--text)" }}>Attempt #{attempts.length - i}</p>
                      <div className="flex items-center gap-2">
                        {att.pendingEvaluation && <span className="text-[10px] px-1.5 py-0.5 rounded" style={{ background: "#F59E0B22", color: "#F59E0B" }}>PENDING</span>}
                        <p className="text-[10px]" style={{ color: "var(--text-muted)" }}>{new Date(att.submittedAt).toLocaleDateString()}</p>
                      </div>
                    </div>
                    <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                      {fmtTime(att.elapsedSeconds)} · {att.answeredCount}/{att.questionCount} answered
                    </p>
                    {att.aiReport && !att.pendingEvaluation && (
                      <p className="text-[10px] mt-1 line-clamp-2" style={{ color: "var(--text-muted)" }}>
                        {att.aiReport.slice(0, 120)}…
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
