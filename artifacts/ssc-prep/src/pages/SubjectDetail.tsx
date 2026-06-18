import { useState, useEffect, useMemo } from "react";
import { useRoute, Link } from "wouter";
import { storage } from "../lib/storage";
import { SUBJECTS } from "../data/syllabusData";
import { computeSubjectMasteries, getMasteryColor, getMasteryLabel } from "../lib/masteryEngine";
import { ChevronLeft, CheckCircle2, Circle, Brain, RotateCcw, Target } from "lucide-react";

export default function SubjectDetail() {
  const [, params]    = useRoute("/study/:subjectKey");
  const subjectKey    = params?.subjectKey || "";
  const subject       = SUBJECTS.find(s => s.key === subjectKey);
  const [chapters, setChapters] = useState(storage.getChapters());
  const [noteOpen,  setNoteOpen]  = useState<number | null>(null);
  const [noteText,  setNoteText]  = useState("");

  useEffect(() => { setChapters(storage.getChapters()); }, []);

  const subjectMastery = useMemo(() => {
    const all = computeSubjectMasteries();
    return all.find(m => m.subjectKey === subjectKey) ?? null;
  }, [subjectKey]);

  if (!subject) return (
    <div className="p-8 text-center" style={{ color: 'var(--text-muted)' }}>
      <p>Subject not found.</p>
      <Link href="/study" className="text-sm mt-2 inline-block" style={{ color: 'var(--accent)' }}>← Back</Link>
    </div>
  );

  const sub      = chapters[subject.key] || {};
  const done     = Object.values(sub).filter(c => c.done).length;
  const revised  = Object.values(sub).filter(c => c.revised).length;
  const pct      = Math.round((done / subject.chapters.length) * 100);
  const isRtl    = subject.rtl;
  const mastery  = subjectMastery?.mastery ?? 0;
  const masteryStatus = subjectMastery?.status ?? 'weak';
  const masteryColor  = getMasteryColor(mastery);

  function toggleDone(idx: number) {
    storage.updateChapter(subject!.key, idx, { done: !sub[idx]?.done });
    setChapters(storage.getChapters());
  }

  function toggleRevised(idx: number) {
    storage.updateChapter(subject!.key, idx, {
      revised: !sub[idx]?.revised,
      revisedAt: new Date().toISOString(),
    });
    setChapters(storage.getChapters());
  }

  function saveNote(idx: number) {
    storage.updateChapter(subject!.key, idx, { notes: noteText });
    setChapters(storage.getChapters());
    setNoteOpen(null);
    setNoteText("");
  }

  const diffColor = { Easy: '#10B981', Medium: '#F59E0B', Hard: '#F43F5E' };

  return (
    <div className="min-h-screen" style={{ background: 'var(--bg)' }} dir={isRtl ? 'rtl' : 'ltr'}>
      <div className="px-5 pt-10 pb-4">
        <Link href="/study">
          <div className="flex items-center gap-2 mb-4" style={{ color: 'var(--text-muted)' }}>
            <ChevronLeft className="w-4 h-4" style={{ transform: isRtl ? 'rotate(180deg)' : '' }} />
            <span className="text-sm">Study</span>
          </div>
        </Link>
        <div className="flex items-center gap-3 mb-3">
          <div className="text-3xl">{subject.icon}</div>
          <div>
            <h1 className="text-xl font-bold" style={{ color: 'var(--text)', fontFamily: subject.script === 'nastaliq' ? "'Noto Nastaliq Urdu', serif" : subject.script === 'devanagari' ? "'Noto Sans Devanagari', sans-serif" : 'inherit' }}>
              {subject.name}
            </h1>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{subject.description}</p>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-2 mb-4">
          {[
            { label: 'Done',     value: `${done}/${subject.chapters.length}`, color: '#10B981' },
            { label: 'Revised',  value: revised,                              color: '#6366F1' },
            { label: 'Progress', value: `${pct}%`,                           color: subject.color },
            { label: 'Mastery',  value: `${mastery}%`,                       color: masteryColor },
          ].map(s => (
            <div key={s.label} className="rounded-xl p-3 text-center" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
              <div className="text-base font-bold" style={{ color: s.color }}>{s.value}</div>
              <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{s.label}</div>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2 mb-3 p-3 rounded-xl" style={{ background: `${masteryColor}11`, border: `1px solid ${masteryColor}33` }}>
          <Brain className="w-4 h-4 flex-shrink-0" style={{ color: masteryColor }} />
          <div className="flex-1">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold" style={{ color: masteryColor }}>
                {getMasteryLabel(masteryStatus)} — {mastery}% mastery
              </span>
              {subjectMastery && subjectMastery.weakTopics > 0 && (
                <span className="text-[10px] font-medium" style={{ color: '#EF4444' }}>
                  {subjectMastery.weakTopics} weak topics
                </span>
              )}
            </div>
            <div className="h-1 rounded-full overflow-hidden mt-1.5" style={{ background: 'var(--border)' }}>
              <div className="h-full rounded-full transition-all" style={{ width: `${mastery}%`, background: masteryColor }} />
            </div>
          </div>
        </div>

        <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--border)' }}>
          <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: subject.color }} />
        </div>
      </div>

      <div className="px-4 space-y-2 pb-6">
        {subject.chapters.map((ch, idx) => {
          const chData     = sub[idx] || {};
          const isOpen     = noteOpen === idx;
          const topicData  = subjectMastery?.topics[idx];
          const topicMastery = topicData?.mastery ?? 0;
          const topicColor   = getMasteryColor(topicMastery);
          const topicStatus  = topicData?.status ?? 'weak';
          const revisionDue  = topicData?.revisionDue ?? false;

          return (
            <div key={ch.id} className="rounded-2xl overflow-hidden" style={{ background: 'var(--surface)', border: `1px solid ${revisionDue ? '#F59E0B44' : 'var(--border)'}` }}>
              <div className="p-4">
                <div className="flex items-start gap-3">
                  <button onClick={() => toggleDone(idx)} className="mt-0.5 flex-shrink-0">
                    {chData.done
                      ? <CheckCircle2 className="w-5 h-5" style={{ color: '#10B981' }} />
                      : <Circle className="w-5 h-5" style={{ color: 'var(--text-muted)' }} />
                    }
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium" style={{ color: chData.done ? 'var(--text-muted)' : 'var(--text)', textDecoration: chData.done ? 'line-through' : 'none' }}>
                        {ch.name}
                      </span>
                      <span className="text-[9px] px-1.5 py-0.5 rounded-md font-medium" style={{ background: `${diffColor[ch.difficulty]}22`, color: diffColor[ch.difficulty] }}>
                        {ch.difficulty}
                      </span>
                      {ch.pyqFreq >= 20 && <span className="text-[9px] px-1.5 py-0.5 rounded-md font-bold" style={{ background: '#10B98122', color: '#10B981' }}>🔥 Hot</span>}
                      {revisionDue && <span className="text-[9px] px-1.5 py-0.5 rounded-md font-bold" style={{ background: '#F59E0B22', color: '#F59E0B' }}>📅 Rev due</span>}
                    </div>
                    <div className="flex items-center gap-3 mt-1 flex-wrap">
                      <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{ch.marks} marks</span>
                      <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>~{ch.estimatedHours}h</span>
                      <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>PYQ: {ch.pyqFreq}×</span>
                      <span className="text-[9px] px-1.5 py-0.5 rounded-md font-semibold flex items-center gap-0.5"
                        style={{ background: `${topicColor}22`, color: topicColor }}>
                        <Brain style={{ width:7, height:7 }} />
                        {topicMastery}%
                      </span>
                    </div>

                    {chData.done && (
                      <div className="mt-2">
                        <div className="h-1 rounded-full overflow-hidden" style={{ background: 'var(--border)' }}>
                          <div className="h-full rounded-full" style={{ width: `${topicMastery}%`, background: topicColor, transition: 'width 0.5s' }} />
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <button onClick={() => toggleRevised(idx)}
                      className="text-[10px] px-2 py-1 rounded-lg font-medium"
                      style={{ background: chData.revised ? '#6366F122' : 'var(--border)', color: chData.revised ? '#6366F1' : 'var(--text-muted)' }}>
                      {chData.revised ? '✓ Rev' : 'Revise'}
                    </button>
                    <button onClick={() => { setNoteOpen(isOpen ? null : idx); setNoteText(chData.notes || ""); }}
                      className="text-[10px] px-2 py-1 rounded-lg font-medium"
                      style={{ background: chData.notes ? '#F59E0B22' : 'var(--border)', color: chData.notes ? '#F59E0B' : 'var(--text-muted)' }}>
                      Notes
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1 mt-2">
                  {ch.keywords.slice(0, 4).map(kw => (
                    <span key={kw} className="text-[9px] px-1.5 py-0.5 rounded-md" style={{ background: 'var(--border)', color: 'var(--text-muted)' }}>{kw}</span>
                  ))}
                </div>
              </div>

              {isOpen && (
                <div className="px-4 pb-4 border-t" style={{ borderColor: 'var(--border)' }}>
                  <p className="text-xs font-medium mb-2 mt-3" style={{ color: 'var(--text-muted)' }}>Your notes for this chapter:</p>
                  <textarea
                    value={noteText} onChange={e => setNoteText(e.target.value)}
                    placeholder="Write your summary, mnemonics, or important points..."
                    rows={3}
                    className="w-full text-sm p-3 rounded-xl outline-none resize-none"
                    style={{ background: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--text)' }}
                  />
                  <div className="flex gap-2 mt-2">
                    <button onClick={() => saveNote(idx)} className="flex-1 py-2 rounded-lg text-xs font-medium" style={{ background: 'var(--accent)', color: 'var(--accent-fg)' }}>Save</button>
                    <button onClick={() => setNoteOpen(null)} className="flex-1 py-2 rounded-lg text-xs font-medium" style={{ background: 'var(--border)', color: 'var(--text-muted)' }}>Cancel</button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
