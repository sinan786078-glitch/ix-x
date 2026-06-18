import { storage } from './storage';
import { SUBJECTS } from '../data/syllabusData';
import { CONCEPT_FREQUENCY } from '../data/conceptFrequency';

export interface TopicMastery {
  topicId: string;
  topicName: string;
  subjectKey: string;
  mastery: number;
  status: 'weak' | 'medium' | 'strong';
  pyqFrequency: number;
  marks: number;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  estimatedHours: number;
  lastPracticed: string | null;
  attempts: number;
  accuracy: number;
  revisionDue: boolean;
  revisionDueDays: number;
}

export interface SubjectMastery {
  subjectKey: string;
  subjectName: string;
  icon: string;
  color: string;
  mastery: number;
  status: 'weak' | 'medium' | 'strong';
  totalTopics: number;
  completedTopics: number;
  weakTopics: number;
  strongTopics: number;
  topics: TopicMastery[];
}

function getMasteryStatus(mastery: number): 'weak' | 'medium' | 'strong' {
  if (mastery < 40) return 'weak';
  if (mastery < 75) return 'medium';
  return 'strong';
}

function isRevisionDue(revisedAt: string | undefined): { due: boolean; days: number } {
  if (!revisedAt) return { due: false, days: 0 };
  const INTERVALS = [1, 3, 7, 14, 30];
  const daysSince = Math.floor((Date.now() - new Date(revisedAt).getTime()) / 86400000);
  for (const interval of INTERVALS) {
    if (daysSince >= interval) {
      return { due: true, days: daysSince };
    }
  }
  return { due: false, days: daysSince };
}

export function computeTopicMastery(subjectKey: string, chapterIdx: number): number {
  const chapters = storage.getChapters();
  const scores = storage.getScores();
  const chData = chapters[subjectKey]?.[chapterIdx];

  let mastery = 0;
  if (chData?.done) mastery += 50;
  if (chData?.revised) mastery += 20;

  const subjectScores = scores.filter(s => s.subject === subjectKey);
  if (subjectScores.length > 0) {
    const recent = subjectScores.slice(-5);
    const avg = recent.reduce((a, s) => a + (s.score / s.maxMarks) * 100, 0) / recent.length;
    mastery += Math.round(avg * 0.30);
  }

  return Math.min(Math.max(Math.round(mastery), 0), 100);
}

export function computeSubjectMasteries(): SubjectMastery[] {
  const chapters = storage.getChapters();
  const scores = storage.getScores();
  const testHistory = storage.getTestHistory();

  return SUBJECTS.map(subject => {
    const sub = chapters[subject.key] ?? {};
    const subjectScores = scores.filter(s => s.subject === subject.key);
    const subjectTests = testHistory.filter(t => t.subject === subject.key);

    const avgAccuracy = subjectScores.length > 0
      ? subjectScores.slice(-5).reduce((a, s) => a + (s.score / s.maxMarks) * 100, 0) / Math.min(subjectScores.length, 5)
      : 0;

    const topics: TopicMastery[] = subject.chapters.map((ch, idx) => {
      const chData = sub[idx] ?? {};
      let mastery = 0;
      if (chData.done) mastery += 50;
      if (chData.revised) mastery += 20;
      mastery += Math.round(avgAccuracy * 0.30);
      mastery = Math.min(Math.max(Math.round(mastery), 0), 100);

      const revInfo = isRevisionDue(chData.revisedAt);

      const chapterTests = subjectTests.filter(t =>
        t.paperId?.includes(subject.key) || t.subject === subject.key
      );

      return {
        topicId: ch.id,
        topicName: ch.name,
        subjectKey: subject.key,
        mastery,
        status: getMasteryStatus(mastery),
        pyqFrequency: ch.pyqFreq,
        marks: ch.marks,
        difficulty: ch.difficulty,
        estimatedHours: ch.estimatedHours,
        lastPracticed: chData.revisedAt ?? null,
        attempts: chapterTests.length,
        accuracy: avgAccuracy,
        revisionDue: revInfo.due,
        revisionDueDays: revInfo.days,
      };
    });

    const masteryValues = topics.map(t => t.mastery);
    const subjectMastery = masteryValues.length > 0
      ? Math.round(masteryValues.reduce((a, b) => a + b, 0) / masteryValues.length)
      : 0;

    const completedTopics = topics.filter(t => t.mastery >= 50).length;
    const weakTopics = topics.filter(t => t.status === 'weak').length;
    const strongTopics = topics.filter(t => t.status === 'strong').length;

    return {
      subjectKey: subject.key,
      subjectName: subject.name,
      icon: subject.icon,
      color: subject.color,
      mastery: subjectMastery,
      status: getMasteryStatus(subjectMastery),
      totalTopics: topics.length,
      completedTopics,
      weakTopics,
      strongTopics,
      topics,
    };
  });
}

export function getMasteryColor(mastery: number): string {
  if (mastery < 40) return '#EF4444';
  if (mastery < 75) return '#F59E0B';
  return '#10B981';
}

export function getMasteryLabel(status: 'weak' | 'medium' | 'strong'): string {
  if (status === 'weak') return 'Weak 🔴';
  if (status === 'medium') return 'Intermediate 🟡';
  return 'Strong 🟢';
}

export function getWeakTopicsFromMastery(limit = 5): TopicMastery[] {
  const subjects = computeSubjectMasteries();
  const weak: TopicMastery[] = [];
  for (const subject of subjects) {
    for (const topic of subject.topics) {
      if (topic.status === 'weak') weak.push(topic);
    }
  }
  return weak
    .sort((a, b) => {
      const scoreA = (100 - a.mastery) + a.pyqFrequency * 5;
      const scoreB = (100 - b.mastery) + b.pyqFrequency * 5;
      return scoreB - scoreA;
    })
    .slice(0, limit);
}

export function computeOverallMastery(): number {
  const subjects = computeSubjectMasteries();
  if (subjects.length === 0) return 0;
  return Math.round(subjects.reduce((a, s) => a + s.mastery, 0) / subjects.length);
}

export function updateMasteryAfterTest(subjectKey: string, accuracy: number): void {
  const chapters = storage.getChapters();
  const sub = chapters[subjectKey] ?? {};
  const subject = SUBJECTS.find(s => s.key === subjectKey);
  if (!subject) return;

  subject.chapters.forEach((_, idx) => {
    if (sub[idx]?.done) {
      const boost = accuracy > 70 ? 5 : accuracy > 50 ? 0 : -5;
      const chData = sub[idx] ?? {};
      storage.updateChapter(subjectKey, idx, {
        ...chData,
        revisedAt: accuracy > 70 ? new Date().toISOString() : chData.revisedAt,
      });
    }
  });
}
