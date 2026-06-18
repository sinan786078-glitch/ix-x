import { useState, useEffect, useRef, useCallback } from "react";
import { useRoute, Link, useLocation } from "wouter";
import { ChevronLeft, Clock, Send, RotateCcw, CheckCircle2, AlertCircle, Loader2, BookOpen, FileText, Timer, Trophy, ChevronDown, ChevronUp } from "lucide-react";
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

const EXAM_STATE_KEY  = (id: string) => `ssc_exam_state_${id}`;
const EXAM_ATTEMPTS_KEY = (id: string) => `ssc_exam_attempts_${id}`;

interface ExamState {
  paperId:        string;
  answers:        Record<number, string>;
  timePerQ:       Record<number, number>;
  elapsedSeconds: number;
  startedAt:      string;
}

interface ExamAttempt {
  paperId:        string;
  answers:        Record<number, string>;
  timePerQ:       Record<number, number>;
  elapsedSeconds: number;
  startedAt:      string;
  submittedAt:    string;
  aiReport:       string;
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

function detectQuestionCount(fullText: string): number {
  const patterns = [
    /^\s*Q\.?\s*\d+[.)]/gim,
    /^\s*\d+\.\s/gim,
    /^\s*\(\s*[a-d]\s*\)/gim,
  ];
  let max = 0;
  for (const p of patterns) {
    const m = fullText.match(p);
    if (m && m.length > max) max = m.length;
  }
  return Math.max(Math.min(max || 30, 40), 10);
}

function speedLabel(actual: number, expected: number): { label: string; color: string; icon: string } {
  const ratio = actual / expected;
  if (ratio < 0.5)  return { label: "🚀 Very Fast",      color: "#10B981", icon: "🚀" };
  if (ratio < 0.9)  return { label: "✓ Efficient",       color: "#6366F1", icon: "✓" };
  if (ratio < 1.4)  return { label: "⚠ Slightly Slow",   color: "#F59E0B", icon: "⚠" };
  return                    { label: "❌ Too Slow",        color: "#EF4444", icon: "❌" };
}

export default function PaperExam() {
  const [, params] = useRoute("/paper/:id/exam");
  const [, setLoc] = useLocation();
  const paperId = params?.id ?? "";
  const paper   = ALL_PAPERS.find(p => p.id === paperId);

  const [tab,       setTab]       = useState<"paper" | "answers">("paper");
  const [answers,   setAnswers]   = useState<Record<number, string>>({});
  const [timePerQ,  setTimePerQ]  = useState<Record<number, number>>({});
  const [elapsed,   setElapsed]   = useState(0);
  const [running,   setRunning]   = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [aiReport,  setAiReport]  = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError,   setAiError]   = useState<string | null>(null);
  const [attempts,  setAttempts]  = useState<ExamAttempt[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [activeQ,   setActiveQ]   = useState<number | null>(null);
  const [startedAt, setStartedAt] = useState<string>("");
  const [confirmed, setConfirmed] = useState(false);

  const activeQRef   = useRef<number | null>(null);
  const qStartRef    = useRef<number>(Date.now());
  const timerRef     = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoSaveRef  = useRef<ReturnType<typeof setInterval> | null>(null);

  const user = getCurrentUser();

  const qCount        = paper ? detectQuestionCount(paper.fullText) : 30;
  const durationSecs  = paper ? parseDurationSeconds(paper.duration) : 7200;
  const remaining     = Math.max(0, durationSecs - elapsed);
  const pct           = Math.max(0, (remaining / durationSecs) * 100);
  const answeredCount = Object.values(answers).filter(a => a.trim()).length;
  const isOverTime    = elapsed > durationSecs;

  useEffect(() => {
    if (!paperId) return;
    const saved = localStorage.getItem(EXAM_STATE_KEY(paperId));
    if (saved) {
      try {
        const s: ExamState = JSON.parse(saved);
        setAnswers(s.answers   ?? {});
        setTimePerQ(s.timePerQ ?? {});
        setElapsed(s.elapsedSeconds ?? 0);
        setStartedAt(s.startedAt ?? new Date().toISOString());
        setConfirmed(true);
      } catch {}
    }
    const hist = localStorage.getItem(EXAM_ATTEMPTS_KEY(paperId));
    if (hist) {
      try { setAttempts(JSON.parse(hist)); } catch {}
    }
  }, [paperId]);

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
    const state: ExamState = { paperId, answers, timePerQ, elapsedSeconds: elapsed, startedAt };
    localStorage.setItem(EXAM_STATE_KEY(paperId), JSON.stringify(state));
  }, [paperId, answers, timePerQ, elapsed, startedAt, submitted]);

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

  function handleQFocus(q: number) {
    if (activeQRef.current !== null && activeQRef.current !== q) {
      const spent = Math.floor((Date.now() - qStartRef.current) / 1000);
      setTimePerQ(prev => ({ ...prev, [activeQRef.current!]: (prev[activeQRef.current!] ?? 0) + spent }));
    }
    activeQRef.current = q;
    qStartRef.current  = Date.now();
    setActiveQ(q);
  }

  function handleQBlur() {
    if (activeQRef.current !== null) {
      const spent = Math.floor((Date.now() - qStartRef.current) / 1000);
      setTimePerQ(prev => ({ ...prev, [activeQRef.current!]: (prev[activeQRef.current!] ?? 0) + spent }));
      activeQRef.current = null;
    }
    setActiveQ(null);
  }

  async function handleSubmit() {
    if (!paper) return;
    setRunning(false);
    saveState();

    const finalAnswers = { ...answers };
    if (activeQRef.current !== null) {
      const spent = Math.floor((Date.now() - qStartRef.current) / 1000);
      const qNum  = activeQRef.current;
      const updatedTimePerQ = { ...timePerQ, [qNum]: (timePerQ[qNum] ?? 0) + spent };
      setTimePerQ(updatedTimePerQ);
    }

    setSubmitted(true);
    setAiLoading(true);
    setAiError(null);

    const paperText = paper.fullText.slice(0, 4000);
    const answersText = Array.from({ length: qCount }, (_, i) => i + 1)
      .filter(q => finalAnswers[q]?.trim())
      .map(q => `Q${q}: ${finalAnswers[q]}`)
      .join("\n");

    const expectedPerQ = Math.round(durationSecs / qCount);
    const timingText = Object.entries(timePerQ)
      .map(([q, t]) => {
        const sp = speedLabel(t, expectedPerQ);
        return `Q${q}: ${fmtTime(t)} (${sp.label})`;
      })
      .join("\n");

    const prompt = `EXAMINER EVALUATION REQUEST

Subject: ${paper.subject}
Year: ${paper.year}
Total Marks: ${paper.totalMarks}
Duration: ${paper.duration}
Time Taken by Student: ${fmtTime(elapsed)}
Questions Answered: ${answeredCount} / ${qCount}

QUESTION PAPER:
${paperText}

STUDENT'S ANSWERS:
${answersText || "No answers submitted"}

TIME PER QUESTION:
${timingText || "Not tracked"}

As a strict Maharashtra SSC Board examiner, evaluate EACH answered question:
• Marks awarded out of expected marks
• What was correct
• What was missing or wrong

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
[Compare actual time per question vs expected ${fmtTime(expectedPerQ)}/question. Flag slow areas.]

PERSONALIZED STUDY RECOMMENDATIONS:
• [specific chapters or topics to revise]
═══════════════════════`;

    try {
      const res = await fetch("/api/gemini", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [{ role: "user", content: prompt }],
          subject: paper.subject,
          context: `This is a full board exam evaluation for ${paper.subject} ${paper.year}.`,
          mode: "examiner",
        }),
      });

      const data = await res.json();
      const report = data.reply ?? data.error ?? "AI evaluation not available.";
      setAiReport(report);

      const attempt: ExamAttempt = {
        paperId, answers: finalAnswers, timePerQ, elapsedSeconds: elapsed,
        startedAt, submittedAt: new Date().toISOString(), aiReport: report,
      };
      const newAttempts = [attempt, ...attempts].slice(0, 5);
      setAttempts(newAttempts);
      localStorage.setItem(EXAM_ATTEMPTS_KEY(paperId), JSON.stringify(newAttempts));
      localStorage.removeItem(EXAM_STATE_KEY(paperId));

      if (user) {
        try {
          await addDoc(collection(doc(db, "paperAttempts", user.uid), "attempts"), {
            paperId, subject: paper.subject, year: paper.year,
            totalMarks: paper.totalMarks, elapsedSeconds: elapsed,
            answeredCount, startedAt, submittedAt: serverTimestamp(), aiReport: report,
          });
        } catch {}
      }
    } catch (err) {
      setAiError("Could not get AI evaluation. Check your connection.");
    } finally {
      setAiLoading(false);
    }
  }

  function handleRestart() {
    localStorage.removeItem(EXAM_STATE_KEY(paperId));
    setAnswers({}); setTimePerQ({}); setElapsed(0);
    setSubmitted(false); setAiReport(null); setAiError(null);
    setRunning(false); setConfirmed(false); setTab("paper");
    activeQRef.current = null;
  }

  if (!paper) return (
    <div className="p-8 text-center" style={{ color: "var(--text-muted)" }}>
      <p>Paper not found.</p>
      <Link href="/papers" className="text-sm mt-2 inline-block" style={{ color: "var(--accent)" }}>← Back</Link>
    </div>
  );

  const timeColor = remaining < 300 ? "#EF4444" : pct < 25 ? "#F59E0B" : "var(--accent)";

  return (
    <div className="min-h-screen flex flex-col" style={{ background: "var(--bg)" }}>
      <style>{`
        .exam-answer:focus { border-color: var(--accent) !important; }
        @keyframes ex-spin { to { transform: rotate(360deg); } }
      `}</style>

      {/* ── Header ── */}
      <div className="sticky top-0 z-20 px-4 pt-10 pb-3" style={{ background: "var(--bg)", borderBottom: "1px solid var(--border)" }}>
        <div className="flex items-center justify-between mb-2">
          <Link href={`/paper/${paperId}`}>
            <div className="flex items-center gap-1.5" style={{ color: "var(--text-muted)" }}>
              <ChevronLeft className="w-4 h-4" /><span className="text-sm">Paper</span>
            </div>
          </Link>

          {confirmed && (
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full" style={{ background: isOverTime ? "#EF444422" : "var(--surface)", border: `1px solid ${timeColor}33` }}>
                <Clock className="w-3.5 h-3.5" style={{ color: timeColor }} />
                <span className="text-sm font-mono font-bold" style={{ color: timeColor }}>
                  {isOverTime ? "+" : ""}{fmtTime(isOverTime ? elapsed - durationSecs : remaining)}
                </span>
              </div>
              {!submitted && (
                <span className="text-xs px-2 py-1 rounded-full" style={{ background: "var(--surface)", color: "var(--text-muted)" }}>
                  {answeredCount}/{qCount}
                </span>
              )}
            </div>
          )}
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

      {/* ── Content ── */}
      <div className="flex-1 overflow-auto">

        {/* Start screen */}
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
                "⏱ Live countdown timer",
                "✍️ Answer sheet with numbered inputs",
                "💾 Auto-saves every 15 seconds",
                "🤖 AI Examiner evaluation after submission",
                "📊 Time management analysis",
                "📈 Attempt history stored",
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
            <button onClick={startExam} className="w-full py-4 rounded-2xl text-base font-bold flex items-center justify-center gap-2" style={{ background: "var(--accent)", color: "var(--accent-fg)" }}>
              <Timer className="w-5 h-5" /> Start Exam
            </button>
            <button onClick={() => setLoc(`/paper/${paperId}`)} className="text-sm" style={{ color: "var(--text-muted)" }}>
              ← Back to paper
            </button>
          </div>
        )}

        {/* Paper text tab */}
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

        {/* Answer sheet tab */}
        {confirmed && !submitted && tab === "answers" && (
          <div className="px-4 py-4">
            <div className="flex items-center justify-between mb-3">
              <p className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>Answer Sheet — {qCount} questions detected</p>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>{answeredCount} answered</p>
            </div>

            <div className="flex flex-col gap-3">
              {Array.from({ length: qCount }, (_, i) => i + 1).map(q => {
                const isActive = activeQ === q;
                const hasAnswer = !!(answers[q]?.trim());
                const tSpent = timePerQ[q] ?? 0;
                return (
                  <div key={q} className="rounded-2xl p-3" style={{ background: isActive ? `${("var(--accent)".startsWith("var") ? "#6366F1" : "var(--accent)")}11` : "var(--surface)", border: `1px solid ${isActive ? "#6366F188" : hasAnswer ? "#10B98133" : "var(--border)"}`, transition: "all 0.15s" }}>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold" style={{ color: isActive ? "var(--accent)" : hasAnswer ? "#10B981" : "var(--text-muted)" }}>Q{q}</span>
                      <div className="flex items-center gap-2">
                        {tSpent > 0 && <span className="text-[10px]" style={{ color: "var(--text-muted)" }}><Timer style={{ width: 9, height: 9, display: "inline", marginRight: 2 }} />{fmtTime(tSpent)}</span>}
                        {hasAnswer && <CheckCircle2 className="w-3.5 h-3.5" style={{ color: "#10B981" }} />}
                      </div>
                    </div>
                    <textarea
                      className="exam-answer w-full resize-none outline-none text-sm"
                      value={answers[q] ?? ""}
                      onChange={e => setAnswers(prev => ({ ...prev, [q]: e.target.value }))}
                      onFocus={() => handleQFocus(q)}
                      onBlur={handleQBlur}
                      placeholder={`Answer for Q${q}…`}
                      rows={3}
                      style={{ background: "var(--bg)", border: "1px solid var(--border)", borderRadius: 10, padding: "8px 10px", color: "var(--text)", fontSize: 13, fontFamily: "inherit", lineHeight: 1.5 }}
                    />
                  </div>
                );
              })}
            </div>

            <div className="mt-6 flex flex-col gap-3">
              <button onClick={handleSubmit} className="w-full py-4 rounded-2xl text-base font-bold flex items-center justify-center gap-2" style={{ background: "#6366F1", color: "#fff" }}>
                <Send className="w-4 h-4" /> Submit for AI Evaluation
              </button>
              <button onClick={handleRestart} className="w-full py-3 rounded-2xl text-sm flex items-center justify-center gap-2" style={{ background: "var(--surface)", color: "var(--text-muted)", border: "1px solid var(--border)" }}>
                <RotateCcw className="w-3.5 h-3.5" /> Restart Exam
              </button>
            </div>
          </div>
        )}

        {/* Submitted / AI Report */}
        {submitted && (
          <div className="px-4 py-4 flex flex-col gap-4">

            {/* Summary bar */}
            <div className="rounded-2xl p-4 flex items-center gap-4" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
              <div className="text-4xl">📊</div>
              <div>
                <p className="text-sm font-bold" style={{ color: "var(--text)" }}>Exam Complete</p>
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>{fmtTime(elapsed)} · {answeredCount}/{qCount} answered · {paper.totalMarks} marks</p>
              </div>
            </div>

            {/* AI Loading */}
            {aiLoading && (
              <div className="rounded-2xl p-6 text-center" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
                <Loader2 className="w-8 h-8 mx-auto mb-3" style={{ color: "#6366F1", animation: "ex-spin 1s linear infinite" }} />
                <p className="text-sm font-semibold" style={{ color: "var(--text)" }}>AI Examiner is evaluating your paper…</p>
                <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>This may take 10–30 seconds</p>
              </div>
            )}

            {/* AI Error */}
            {aiError && (
              <div className="rounded-2xl p-4 flex items-start gap-3" style={{ background: "#EF444411", border: "1px solid #EF444433" }}>
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" style={{ color: "#EF4444" }} />
                <p className="text-sm" style={{ color: "#EF4444" }}>{aiError}</p>
              </div>
            )}

            {/* AI Report */}
            {aiReport && !aiLoading && (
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

            {/* Time Management */}
            {Object.keys(timePerQ).length > 0 && (
              <div className="rounded-2xl p-4" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
                <p className="text-sm font-bold mb-3" style={{ color: "var(--text)" }}>⏱ Time Management</p>
                <div className="flex flex-col gap-2">
                  {Object.entries(timePerQ)
                    .sort((a, b) => Number(b[1]) - Number(a[1]))
                    .slice(0, 10)
                    .map(([q, t]) => {
                      const expectedPerQ = Math.round(durationSecs / qCount);
                      const sp = speedLabel(t, expectedPerQ);
                      return (
                        <div key={q} className="flex items-center gap-3">
                          <span className="text-xs font-bold w-6" style={{ color: "var(--text-muted)" }}>Q{q}</span>
                          <div className="flex-1 h-1.5 rounded-full" style={{ background: "var(--border)" }}>
                            <div style={{ width: `${Math.min(100, (t / Math.max(expectedPerQ * 2, 1)) * 100)}%`, height: "100%", background: sp.color, borderRadius: "999px" }} />
                          </div>
                          <span className="text-xs w-16 text-right" style={{ color: "var(--text-muted)" }}>{fmtTime(t)}</span>
                          <span className="text-[10px]">{sp.icon}</span>
                        </div>
                      );
                    })}
                </div>
                <p className="text-xs mt-3" style={{ color: "var(--text-muted)" }}>
                  Expected per question: {fmtTime(Math.round(durationSecs / qCount))}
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
                      <p className="text-[10px]" style={{ color: "var(--text-muted)" }}>{new Date(att.submittedAt).toLocaleDateString()}</p>
                    </div>
                    <p className="text-xs" style={{ color: "var(--text-muted)" }}>{fmtTime(att.elapsedSeconds)} · {Object.values(att.answers).filter(a => a.trim()).length} answered</p>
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
