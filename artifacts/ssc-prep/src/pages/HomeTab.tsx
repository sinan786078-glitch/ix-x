import { useState, useEffect, useRef, useMemo } from "react";
import { Link } from "wouter";
import { Flame, BookOpen, FileText, BarChart2, Settings, Zap, Timer, ClipboardList, Loader2, RefreshCw, Brain, ChevronRight, Megaphone } from "lucide-react";
import { storage } from "../lib/storage";
import { computeReadiness, getReadinessLabel, getDaysUntilExam } from "../lib/readinessEngine";
import { SUBJECTS, getTotalChapters } from "../data/syllabusData";
import { ALL_BOARD_PAPERS } from "../data/allPapers";
import { PREDICTED_PAPERS_2026 } from "../data/predictedPapers";
import { ACHIEVEMENTS } from "../data/achievementsData";
import { isDoraActive, getDoraGreeting, getDoraHomeMessage, getDoraAchievement, getDoraMissedMessage } from "../lib/doraMode";
import { getNextRecommendedTopic, type Recommendation } from "../lib/recommendationEngine";
import WeakTopicsAlert from "../components/WeakTopicsAlert";

// ─── Tortoise Study Suggestion Card ──────────────────────────────────────────
const SUGGESTION_CACHE_KEY = 'tortoise_home_suggestion';
const SUGGESTION_DATE_KEY  = 'tortoise_home_date';

function buildStudentContextForHome(): string {
  try {
    const profile   = storage.getProfile();
    const chapters  = storage.getChapters();
    const scores    = storage.getScores();
    const streak    = storage.getStreak();
    const readiness = computeReadiness();

    const subjectLines = SUBJECTS.map(s => {
      const sub  = chapters[s.key] || {};
      const done = Object.values(sub).filter(c => c.done).length;
      const total = s.chapters.length;
      const pct   = total > 0 ? Math.round((done / total) * 100) : 0;
      const subScores = scores.filter(sc => sc.subject === s.key);
      const avg = subScores.length > 0
        ? Math.round(subScores.slice(-3).reduce((a, sc) => a + sc.score, 0) / Math.min(subScores.length, 3))
        : null;
      return `${s.name}: ${done}/${total} chapters (${pct}%)${avg !== null ? `, avg ${avg}%` : ''}`;
    });

    return [
      `Name: ${profile?.name || 'Student'}, Target: ${profile?.target || 85}%`,
      `Readiness: ${readiness.overall}%, Streak: ${streak.currentStreak} days`,
      `Today is: ${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })}`,
      `Subjects: ${subjectLines.join(' | ')}`,
      `Recent test scores (last 5): ${scores.slice(-5).map(s => `${s.subject} ${s.score}%`).join(', ') || 'none'}`,
    ].join('\n');
  } catch {
    return '';
  }
}

function TortoiseSuggestionCard() {
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [loading, setLoading]       = useState(true);
  const [error, setError]           = useState(false);
  const fetchedRef = useRef(false);

  useEffect(() => {
    if (fetchedRef.current) return;
    fetchedRef.current = true;

    const today      = new Date().toDateString();
    const cachedDate = sessionStorage.getItem(SUGGESTION_DATE_KEY);
    const cached     = sessionStorage.getItem(SUGGESTION_CACHE_KEY);
    if (cached && cachedDate === today) {
      setSuggestion(cached);
      setLoading(false);
      return;
    }

    async function fetchSuggestion() {
      try {
        const res = await fetch('/api/gemini', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: [{ role: 'user', content: "Based on my study data, give me exactly 2-3 short bullet points on what I should focus on studying today. Be specific and actionable. No introduction text." }],
            context: buildStudentContextForHome(),
            mode: 'suggestion',
          }),
        });
        if (res.ok) {
          const data = await res.json();
          setSuggestion(data.message);
          sessionStorage.setItem(SUGGESTION_CACHE_KEY, data.message);
          sessionStorage.setItem(SUGGESTION_DATE_KEY, new Date().toDateString());
        } else { setError(true); }
      } catch { setError(true); }
      finally  { setLoading(false); }
    }
    fetchSuggestion();
  }, []);

  function refresh() {
    sessionStorage.removeItem(SUGGESTION_CACHE_KEY);
    sessionStorage.removeItem(SUGGESTION_DATE_KEY);
    setSuggestion(null); setLoading(true); setError(false);
    fetchedRef.current = false;
    async function refetch() {
      try {
        const res = await fetch('/api/gemini', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: [{ role: 'user', content: "Based on my study data, give me exactly 2-3 short bullet points on what I should focus on studying today. Be specific and actionable. No introduction text." }],
            context: buildStudentContextForHome(),
            mode: 'suggestion',
          }),
        });
        if (res.ok) {
          const data = await res.json();
          setSuggestion(data.message);
          sessionStorage.setItem(SUGGESTION_CACHE_KEY, data.message);
          sessionStorage.setItem(SUGGESTION_DATE_KEY, new Date().toDateString());
        } else { setError(true); }
      } catch { setError(true); }
      finally  { setLoading(false); }
    }
    refetch();
  }

  if (error && !loading) return null;

  return (
    <div className="rounded-2xl p-4" style={{
      background: 'linear-gradient(135deg, rgba(99,102,241,0.12), rgba(139,92,246,0.08))',
      border: '1px solid rgba(99,102,241,0.25)',
    }}>
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span style={{ fontSize: 16 }}>🐢</span>
          <span className="text-xs font-bold uppercase tracking-widest" style={{ color: '#6366F1' }}>Tortoise Says</span>
        </div>
        {!loading && suggestion && (
          <button onClick={refresh} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4, borderRadius: 8, color: '#6366F1' }}>
            <RefreshCw style={{ width: 13, height: 13 }} />
          </button>
        )}
      </div>
      {loading ? (
        <div className="flex items-center gap-2.5 py-1">
          <Loader2 className="w-4 h-4 animate-spin" style={{ color: '#6366F1', flexShrink: 0 }} />
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Checking your study data…</span>
        </div>
      ) : suggestion ? (
        <div className="text-sm leading-relaxed" style={{ color: 'var(--text)' }}>
          {suggestion.split('\n').map((line, i) => {
            const trimmed = line.trim();
            if (!trimmed) return null;
            const isBullet = trimmed.startsWith('•') || trimmed.startsWith('-') || trimmed.startsWith('*') || /^\d+\./.test(trimmed);
            const text  = isBullet ? trimmed.replace(/^[•\-*]\s*/, '').replace(/^\d+\.\s*/, '') : trimmed;
            const isBold = trimmed.startsWith('**') && trimmed.endsWith('**');
            const cleanText = isBold ? trimmed.slice(2, -2) : text;
            return (
              <div key={i} className="flex items-start gap-2 mb-1.5">
                <span style={{ color: '#6366F1', fontSize: 10, marginTop: 3, flexShrink: 0 }}>●</span>
                <span style={{ fontSize: 13, lineHeight: 1.5, color: 'var(--text)', fontWeight: isBold ? 600 : 400 }}>{cleanText}</span>
              </div>
            );
          }).filter(Boolean)}
        </div>
      ) : null}
      <p className="text-[10px] mt-2" style={{ color: 'var(--text-muted)' }}>
        Based on your study pattern · refreshes daily
      </p>
    </div>
  );
}

// ─── AI Recommendation Card ────────────────────────────────────────────────────
function RecommendationCard() {
  const recommendation = useMemo<Recommendation | null>(() => getNextRecommendedTopic(), []);

  if (!recommendation) return null;

  const priorityColors: Record<string, string> = { HIGH: '#EF4444', MEDIUM: '#F59E0B', LOW: '#10B981' };
  const priorityColor  = priorityColors[recommendation.priority] ?? '#6366F1';
  const diffColors: Record<string, string> = { Easy: '#10B981', Medium: '#F59E0B', Hard: '#EF4444' };
  const diffColor = diffColors[recommendation.difficulty] ?? '#6366F1';

  return (
    <div className="rounded-2xl p-4" style={{
      background: 'linear-gradient(135deg, rgba(16,185,129,0.10), rgba(6,182,212,0.06))',
      border: '1px solid rgba(16,185,129,0.25)',
    }}>
      <div className="flex items-center gap-2 mb-3">
        <Brain className="w-4 h-4" style={{ color: '#10B981' }} />
        <span className="text-xs font-bold uppercase tracking-widest" style={{ color: '#10B981' }}>Next Recommended Study</span>
        <span className="ml-auto text-[9px] font-bold px-1.5 py-0.5 rounded-full"
          style={{ background: `${priorityColor}22`, color: priorityColor }}>
          {recommendation.priority}
        </span>
      </div>

      <div className="mb-3">
        <p className="text-[10px] font-medium mb-0.5" style={{ color: 'var(--text-muted)' }}>
          {recommendation.recommendedSubject}
        </p>
        <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
          {recommendation.recommendedTopic}
        </p>
        <p className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>
          💡 {recommendation.reason}
        </p>
      </div>

      <div className="flex items-center gap-2 mb-3 flex-wrap">
        <span className="text-[10px] px-1.5 py-0.5 rounded-md font-medium"
          style={{ background: `${diffColor}22`, color: diffColor }}>
          {recommendation.difficulty}
        </span>
        <span className="text-[10px] px-1.5 py-0.5 rounded-md"
          style={{ background: 'var(--border)', color: 'var(--text-muted)' }}>
          ⏱ {recommendation.estimatedTime}
        </span>
        <span className="text-[10px] px-1.5 py-0.5 rounded-md"
          style={{ background: 'var(--border)', color: 'var(--text-muted)' }}>
          PYQ: {recommendation.pyqFrequency}×
        </span>
        <span className="text-[10px] px-1.5 py-0.5 rounded-md"
          style={{ background: 'var(--border)', color: 'var(--text-muted)' }}>
          Mastery: {recommendation.masteryPercent}%
        </span>
      </div>

      <Link href={`/study/${recommendation.recommendedSubjectKey}`}>
        <button className="w-full py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2"
          style={{ background: '#10B981', color: '#fff' }}>
          Start Studying
          <ChevronRight style={{ width: 13, height: 13 }} />
        </button>
      </Link>
    </div>
  );
}

// ─── Announcement Banner ──────────────────────────────────────────────────────
const ANN_DISMISSED_KEY = 'ssc_dismissed_announcements';

function getDismissedIds(): string[] {
  try { return JSON.parse(localStorage.getItem(ANN_DISMISSED_KEY) || '[]'); } catch { return []; }
}
function dismissAnnouncement(id: string) {
  const ids = getDismissedIds();
  if (!ids.includes(id)) ids.push(id);
  localStorage.setItem(ANN_DISMISSED_KEY, JSON.stringify(ids));
}

interface AnnItem { id: string; title?: string; body?: string; active?: boolean; createdAt?: { seconds?: number } }
interface AnnouncementBannerProps { announcements: AnnItem[] }

function AnnouncementBanner({ announcements }: AnnouncementBannerProps) {
  const [dismissedIds, setDismissedIds] = useState<string[]>(getDismissedIds);
  const active = announcements.filter(a => a.active !== false && !dismissedIds.includes(a.id));
  if (!active.length) return null;

  function handleDismiss(id: string) {
    dismissAnnouncement(id);
    setDismissedIds(getDismissedIds());
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {active.slice(0, 3).map(ann => (
        <div key={ann.id} className="rounded-2xl p-4 flex items-start gap-3" style={{
          background: 'rgba(99,102,241,0.10)',
          border: '1px solid rgba(99,102,241,0.25)',
        }}>
          <Megaphone className="w-4 h-4 flex-shrink-0 mt-0.5" style={{ color: '#6366F1' }} />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold" style={{ color: '#6366F1' }}>{ann.title}</p>
            {ann.body && <p className="text-xs mt-0.5 leading-relaxed" style={{ color: 'var(--text-muted)' }}>{ann.body}</p>}
            {ann.createdAt?.seconds && (
              <p className="text-[10px] mt-1" style={{ color: 'var(--text-muted)', opacity: 0.6 }}>
                {new Date(ann.createdAt.seconds * 1000).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
              </p>
            )}
          </div>
          <button onClick={() => handleDismiss(ann.id)} style={{ fontSize: 14, color: 'var(--text-muted)', background: 'none', border: 'none', cursor: 'pointer', flexShrink: 0, padding: '0 0 0 4px' }}>✕</button>
        </div>
      ))}
    </div>
  );
}

// ─── Progress Ring ────────────────────────────────────────────────────────────
function ProgressRing({ value, size = 80, stroke = 6, color = 'var(--accent)' }: { value: number; size?: number; stroke?: number; color?: string }) {
  const r    = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (value / 100) * circ;
  return (
    <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
      <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="var(--border)" strokeWidth={stroke} />
      <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={color} strokeWidth={stroke}
        strokeDasharray={circ} strokeDashoffset={offset}
        strokeLinecap="round" style={{ transition: 'stroke-dashoffset 0.8s ease' }} />
    </svg>
  );
}

// ─── Main HomeTab ─────────────────────────────────────────────────────────────
export default function HomeTab() {
  const [profile]     = useState(storage.getProfile());
  const [readiness]   = useState(computeReadiness());
  const [chapters]    = useState(storage.getChapters());
  const [streak]      = useState(storage.getStreak());
  const [achievements]= useState(storage.getAchievements());
  const [scores]      = useState(storage.getScores());
  const [doraActive, setDoraActive]   = useState(isDoraActive());
  const [doraGreeting, setDoraGreeting] = useState(getDoraGreeting());
  const [doraHomeMsg, setDoraHomeMsg] = useState(getDoraHomeMessage());
  const [announcements, setAnnouncements] = useState<Array<{ id: string; title?: string; body?: string; active?: boolean }>>([]);

  useEffect(() => {
    const interval = setInterval(() => {
      setDoraActive(isDoraActive());
      setDoraGreeting(getDoraGreeting());
      setDoraHomeMsg(getDoraHomeMessage());
    }, 10000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    async function loadAnnouncements() {
      try {
        const { subscribeToAnnouncements } = await import('../lib/cloudSync');
        const unsub = subscribeToAnnouncements(setAnnouncements);
        return unsub;
      } catch { return () => {}; }
    }
    let cleanup: (() => void) | undefined;
    loadAnnouncements().then(fn => { cleanup = fn; });
    return () => { cleanup?.(); };
  }, []);

  const days          = getDaysUntilExam();
  const rl            = getReadinessLabel(readiness.overall);
  const totalChapters = getTotalChapters();
  const doneChapters  = SUBJECTS.reduce((acc, s) => {
    const sub = chapters[s.key] || {};
    return acc + Object.values(sub).filter(c => c.done).length;
  }, 0);
  const chapterPct  = totalChapters > 0 ? Math.round((doneChapters / totalChapters) * 100) : 0;
  const pyqProgress = storage.getPyqProgress();
  const pyqDone     = Object.values(pyqProgress).filter(p => p.attempted).length;
  const totalPapers = ALL_BOARD_PAPERS.length + PREDICTED_PAPERS_2026.length;
  const avgScore    = scores.length > 0
    ? Math.round(scores.slice(-5).reduce((a, s) => a + (s.score / s.maxMarks) * 100, 0) / Math.min(scores.length, 5))
    : 0;

  const glassStyle = {
    background: 'rgba(255,255,255,0.04)',
    backdropFilter: 'blur(12px)',
    border: '1px solid rgba(255,255,255,0.08)',
  };

  return (
    <div className="min-h-screen pb-4" style={{ background: 'var(--bg)' }}>
      {/* Header */}
      <div className="px-5 pt-10 pb-4 flex items-center justify-between">
        <div>
          {doraActive ? (
            <>
              <div className="flex items-center gap-1.5 mb-0.5">
                <span className="text-[10px] font-bold tracking-widest" style={{ color: '#B388FF' }}>ix:x 🦆</span>
              </div>
              <h1 className="text-xl font-bold leading-tight" style={{ color: 'var(--text)' }}>{doraGreeting.main}</h1>
              <p className="text-xs mt-0.5" style={{ color: '#D6BCFA' }}>{doraGreeting.sub}</p>
            </>
          ) : (
            <>
              <p className="text-xs mb-0.5" style={{ color: 'var(--text-muted)' }}>
                {new Date().getHours() < 12 ? 'Good morning,' : new Date().getHours() < 17 ? 'Good afternoon,' : 'Good evening,'}
              </p>
              <h1 className="text-xl font-bold" style={{ color: 'var(--text)' }}>{profile?.name || "Student"} 👋</h1>
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
            <Flame className="w-3.5 h-3.5" style={{ color: '#F97316' }} />
            <span className="text-sm font-bold" style={{ color: 'var(--text)' }}>{streak.currentStreak}d</span>
          </div>
          <Link href="/settings">
            <div className="w-9 h-9 flex items-center justify-center rounded-full" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
              <Settings className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
            </div>
          </Link>
        </div>
      </div>

      <div className="px-4 space-y-4">

        {announcements.length > 0 && <AnnouncementBanner announcements={announcements} />}

        {/* Mini Dora Home Card */}
        {doraActive && (
          <div className="rounded-3xl p-4 relative overflow-hidden" style={{
            background: 'linear-gradient(135deg, #1A1328ee, #24193Aee)',
            border: '1px solid #B388FF33',
            backdropFilter: 'blur(12px)',
          }}>
            <div style={{ position: 'absolute', top: -20, right: -20, width: 80, height: 80, borderRadius: '50%', background: 'radial-gradient(#B388FF20, transparent 70%)', filter: 'blur(8px)' }} />
            <div className="flex items-start gap-3">
              <div className="text-2xl flex-shrink-0 mt-0.5">💌</div>
              <div className="flex-1">
                <p className="text-[10px] font-bold uppercase tracking-widest mb-1" style={{ color: '#B388FF' }}>Mini Dora Message</p>
                <p className="text-sm leading-snug font-medium" style={{ color: '#EDE9FF' }}>{doraHomeMsg}</p>
              </div>
            </div>
          </div>
        )}

        {/* AI Recommendation Card (always shown, non-Dora) */}
        {!doraActive && <RecommendationCard />}

        {/* Tortoise Suggestion Card (non-Dora only) */}
        {!doraActive && <TortoiseSuggestionCard />}

        {/* Readiness Hero Card */}
        <div className="rounded-3xl p-5 relative overflow-hidden" style={{ ...glassStyle, background: `linear-gradient(135deg, var(--accent)22, var(--accent)08)`, border: '1px solid var(--accent)33' }}>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>Readiness Score</p>
              <div className="text-5xl font-black mb-1" style={{ color: 'var(--accent)' }}>{readiness.overall}%</div>
              <div className="text-sm font-medium" style={{ color: 'var(--text)' }}>{rl.label}</div>
              <div className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
                {days > 0 ? `${days} days until exam` : 'Exam day!'}
              </div>
            </div>
            <div className="relative flex items-center justify-center">
              <ProgressRing value={readiness.overall} size={96} stroke={7} color="var(--accent)" />
              <div className="absolute text-lg font-bold" style={{ color: 'var(--accent)' }}>{readiness.overall}</div>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            {[
              { label: 'Chapters', value: `${chapterPct}%` },
              { label: 'Accuracy', value: scores.length > 0 ? `${avgScore}%` : 'N/A' },
              { label: 'PYQs Done', value: `${pyqDone}` },
            ].map(item => (
              <div key={item.label} className="rounded-xl p-2 text-center" style={{ background: 'rgba(255,255,255,0.05)' }}>
                <div className="text-base font-bold" style={{ color: 'var(--text)' }}>{item.value}</div>
                <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{item.label}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Days Countdown + Target */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl p-4" style={glassStyle}>
            <div className="text-3xl font-black mb-1" style={{ color: '#F59E0B' }}>{days}</div>
            <div className="text-xs font-medium" style={{ color: 'var(--text)' }}>Days to Exam</div>
            <div className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>March 2027</div>
          </div>
          <div className="rounded-2xl p-4" style={glassStyle}>
            <div className="text-3xl font-black mb-1" style={{ color: '#10B981' }}>{profile?.target || 85}%</div>
            <div className="text-xs font-medium" style={{ color: 'var(--text)' }}>Your Target</div>
            <div className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Predicted: {Math.round((profile?.target || 85) * (readiness.overall / 100))}%
            </div>
          </div>
        </div>

        {/* Quick Actions */}
        <div>
          <h2 className="text-sm font-semibold px-1 mb-3" style={{ color: 'var(--text-muted)' }}>QUICK ACTIONS</h2>
          <div className="grid grid-cols-2 gap-3">
            {[
              { href: "/study",  icon: BookOpen,   label: "Study",          sub: `${doneChapters}/${totalChapters} chapters`, color: '#6366F1' },
              { href: "/papers", icon: FileText,   label: "Papers",         sub: `${pyqDone}/${totalPapers} done`,           color: '#10B981' },
              { href: "/tests",  icon: BarChart2,  label: "Practice Tests", sub: "4 test types",                             color: '#F59E0B' },
              { href: "/focus",  icon: Timer,      label: "Focus Mode",     sub: "Pomodoro timer",                           color: '#F43F5E' },
            ].map(({ href, icon: Icon, label, sub, color }) => (
              <Link key={href} href={href}>
                <div className="rounded-2xl p-4 flex flex-col gap-2" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
                  <div className="w-8 h-8 rounded-xl flex items-center justify-center" style={{ background: `${color}22` }}>
                    <Icon className="w-4 h-4" style={{ color }} />
                  </div>
                  <div className="text-sm font-semibold" style={{ color: 'var(--text)' }}>{label}</div>
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{sub}</div>
                </div>
              </Link>
            ))}
          </div>

          <Link href="/revision">
            <div className="mt-3 rounded-2xl p-4 flex items-center gap-3" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
              <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: '#8B5CF622' }}>
                <ClipboardList className="w-5 h-5" style={{ color: '#8B5CF6' }} />
              </div>
              <div className="flex-1">
                <div className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Smart Revision</div>
                <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>85 concepts ranked by exam frequency</div>
              </div>
              <div className="text-xs px-2 py-1 rounded-lg font-medium" style={{ background: '#8B5CF622', color: '#8B5CF6' }}>New</div>
            </div>
          </Link>
        </div>

        {/* Subject Progress */}
        <div className="rounded-2xl p-4" style={glassStyle}>
          <h2 className="text-sm font-semibold mb-3" style={{ color: 'var(--text)' }}>Subject Progress</h2>
          <div className="space-y-2.5">
            {SUBJECTS.slice(0, 6).map(s => {
              const sub  = chapters[s.key] || {};
              const done = Object.values(sub).filter(c => c.done).length;
              const pct  = s.chapters.length > 0 ? Math.round((done / s.chapters.length) * 100) : 0;
              return (
                <Link key={s.key} href={`/study/${s.key}`}>
                  <div className="flex items-center gap-3">
                    <div className="text-base w-7 text-center">{s.icon}</div>
                    <div className="flex-1">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-medium" style={{ color: 'var(--text)' }}>{s.name}</span>
                        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{done}/{s.chapters.length}</span>
                      </div>
                      <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--border)' }}>
                        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: s.color }} />
                      </div>
                    </div>
                    <span className="text-xs font-bold w-8 text-right" style={{ color: pct > 60 ? '#10B981' : 'var(--text-muted)' }}>{pct}%</span>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>

        {/* Weak Topics Alert */}
        <WeakTopicsAlert />

        {/* Readiness Breakdown */}
        <div className="rounded-2xl p-4" style={glassStyle}>
          <h2 className="text-sm font-semibold mb-3 flex items-center justify-between" style={{ color: 'var(--text)' }}>
            Readiness Breakdown
            <Zap className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          </h2>
          <div className="space-y-2">
            {[
              { label: 'Chapters Done',   value: readiness.chaptersCompleted,  weight: '25%', color: '#6366F1' },
              { label: 'Test Accuracy',   value: readiness.testAccuracy,       weight: '30%', color: '#10B981' },
              { label: 'Revision',        value: readiness.revisionConsistency,weight: '20%', color: '#F59E0B' },
              { label: 'Subject Coverage',value: readiness.subjectCoverage,    weight: '15%', color: '#F43F5E' },
              { label: 'PYQ Completion',  value: readiness.pyqCompletion,      weight: '10%', color: '#8B5CF6' },
            ].map(item => (
              <div key={item.label} className="flex items-center gap-2">
                <div className="text-[10px] w-28" style={{ color: 'var(--text-muted)' }}>{item.label}</div>
                <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--border)' }}>
                  <div className="h-full rounded-full" style={{ width: `${item.value}%`, background: item.color }} />
                </div>
                <div className="text-xs font-bold w-8 text-right" style={{ color: 'var(--text)' }}>{item.value}%</div>
                <div className="text-[9px] w-6 text-right" style={{ color: 'var(--text-muted)' }}>{item.weight}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Achievements */}
        <div className="rounded-2xl p-4" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
              {doraActive ? '🦆 Achievements' : 'Achievements'}
            </h2>
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{achievements.length}/{ACHIEVEMENTS.length} unlocked</span>
          </div>
          <div className="flex gap-2 flex-wrap">
            {ACHIEVEMENTS.slice(0, 6).map(a => {
              const unlocked    = achievements.some(u => u.id === a.id);
              const doraOverride = doraActive ? getDoraAchievement(a.id) : null;
              const displayIcon  = doraOverride?.icon  ?? a.icon;
              const displayTitle = doraOverride?.title ?? a.title;
              return (
                <div key={a.id} className="flex flex-col items-center gap-1" title={displayTitle}>
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center text-xl" style={{
                    background: unlocked ? 'var(--accent)22' : 'var(--border)',
                    opacity: unlocked ? 1 : 0.4,
                  }}>
                    {displayIcon}
                  </div>
                  <span className="text-[9px] text-center" style={{ color: 'var(--text-muted)', maxWidth: 44 }}>{displayTitle.split(' ')[0]}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Streak Calendar */}
        <div className="rounded-2xl p-4" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Study Streak</h2>
            <div className="flex items-center gap-1.5">
              <Flame className="w-4 h-4" style={{ color: '#F97316' }} />
              <span className="text-sm font-bold" style={{ color: '#F97316' }}>{streak.currentStreak} days</span>
            </div>
          </div>
          <div className="flex gap-2">
            {Array.from({ length: 7 }).map((_, i) => {
              const date    = new Date(Date.now() - (6 - i) * 86400000).toISOString().split('T')[0];
              const studied = streak.studyDates.includes(date);
              const isToday = i === 6;
              return (
                <div key={i} className="flex-1 flex flex-col items-center gap-1.5">
                  <div className="text-[9px]" style={{ color: 'var(--text-muted)' }}>
                    {['S','M','T','W','T','F','S'][new Date(date).getDay()]}
                  </div>
                  <div className="w-full aspect-square rounded-lg" style={{
                    background: studied ? 'var(--accent)' : 'var(--border)',
                    border: isToday ? '2px solid var(--accent)' : 'none',
                    opacity: studied ? 1 : 0.4,
                  }} />
                </div>
              );
            })}
          </div>
          <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
            {doraActive
              ? (streak.currentStreak === 0 ? getDoraMissedMessage() : `Best: ${streak.longestStreak} days 🌸`)
              : `Best: ${streak.longestStreak} days`}
          </p>
        </div>

      </div>
    </div>
  );
}
