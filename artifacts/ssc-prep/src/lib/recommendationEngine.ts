import { storage } from './storage';
import { SUBJECTS } from '../data/syllabusData';
import { computeSubjectMasteries, TopicMastery } from './masteryEngine';

export interface Recommendation {
  recommendedSubject: string;
  recommendedSubjectKey: string;
  recommendedTopic: string;
  topicId: string;
  reason: string;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  estimatedTime: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  masteryPercent: number;
  pyqFrequency: number;
}

function getRevisionDueFactor(topic: TopicMastery): number {
  if (!topic.revisionDue) return 0;
  if (topic.revisionDueDays >= 30) return 30;
  if (topic.revisionDueDays >= 14) return 25;
  if (topic.revisionDueDays >= 7)  return 20;
  if (topic.revisionDueDays >= 3)  return 15;
  if (topic.revisionDueDays >= 1)  return 10;
  return 0;
}

function getRecencyFactor(topic: TopicMastery): number {
  if (!topic.lastPracticed) return 15;
  const days = Math.floor((Date.now() - new Date(topic.lastPracticed).getTime()) / 86400000);
  if (days > 14) return 15;
  if (days > 7)  return 10;
  if (days > 3)  return 5;
  return 0;
}

function computeTopicScore(topic: TopicMastery): number {
  const failureRate = topic.accuracy > 0 ? Math.max(0, 100 - topic.accuracy) / 100 : 0.5;

  const score =
    (100 - topic.mastery) * 0.4 +
    (topic.pyqFrequency * 10) * 0.2 +
    (failureRate * 100) * 0.2 +
    getRevisionDueFactor(topic) +
    getRecencyFactor(topic);

  return Math.round(score);
}

function buildReason(topic: TopicMastery): string {
  const parts: string[] = [];

  if (topic.mastery < 40) parts.push('Low mastery');
  else if (topic.mastery < 75) parts.push('Needs reinforcement');

  if (topic.pyqFrequency >= 5) parts.push('High PYQ frequency');
  if (topic.revisionDue)       parts.push('Revision due');
  if (!topic.lastPracticed)    parts.push('Not yet practiced');
  if (topic.accuracy < 50 && topic.attempts > 0) parts.push('Low test accuracy');

  return parts.length > 0 ? parts.join(' + ') : 'Balanced topic';
}

function getPriority(score: number): 'HIGH' | 'MEDIUM' | 'LOW' {
  if (score >= 60) return 'HIGH';
  if (score >= 35) return 'MEDIUM';
  return 'LOW';
}

export function getNextRecommendedTopic(): Recommendation | null {
  try {
    const subjects = computeSubjectMasteries();
    if (!subjects.length) return null;

    type ScoredTopic = { topic: TopicMastery; score: number; subjectName: string };
    const allScored: ScoredTopic[] = [];

    for (const subj of subjects) {
      for (const topic of subj.topics) {
        const score = computeTopicScore(topic);
        allScored.push({ topic, score, subjectName: subj.subjectName });
      }
    }

    allScored.sort((a, b) => b.score - a.score);

    const best = allScored[0];
    if (!best) return null;

    const subject = SUBJECTS.find(s => s.key === best.topic.subjectKey);
    const hours = best.topic.estimatedHours;
    const timeLabel = hours < 2 ? `${hours * 60}min` : `${hours}h`;

    return {
      recommendedSubject: best.subjectName,
      recommendedSubjectKey: best.topic.subjectKey,
      recommendedTopic: best.topic.topicName,
      topicId: best.topic.topicId,
      reason: buildReason(best.topic),
      priority: getPriority(best.score),
      estimatedTime: timeLabel,
      difficulty: best.topic.difficulty,
      masteryPercent: best.topic.mastery,
      pyqFrequency: best.topic.pyqFrequency,
    };
  } catch {
    return null;
  }
}

export function getRecommendationForSubject(subjectKey: string): Recommendation | null {
  try {
    const subjects = computeSubjectMasteries();
    const subj = subjects.find(s => s.subjectKey === subjectKey);
    if (!subj) return null;

    const scored = subj.topics.map(topic => ({ topic, score: computeTopicScore(topic), subjectName: subj.subjectName }));
    scored.sort((a, b) => b.score - a.score);
    const best = scored[0];
    if (!best) return null;

    const hours = best.topic.estimatedHours;
    const timeLabel = hours < 2 ? `${hours * 60}min` : `${hours}h`;
    return {
      recommendedSubject: subj.subjectName,
      recommendedSubjectKey: subjectKey,
      recommendedTopic: best.topic.topicName,
      topicId: best.topic.topicId,
      reason: buildReason(best.topic),
      priority: getPriority(best.score),
      estimatedTime: timeLabel,
      difficulty: best.topic.difficulty,
      masteryPercent: best.topic.mastery,
      pyqFrequency: best.topic.pyqFrequency,
    };
  } catch { return null; }
}

export function getTopRecommendations(limit = 3): Recommendation[] {
  try {
    const subjects = computeSubjectMasteries();
    if (!subjects.length) return [];

    type ScoredTopic = { topic: TopicMastery; score: number; subjectName: string };
    const allScored: ScoredTopic[] = [];
    const seenSubjects = new Set<string>();

    for (const subj of subjects) {
      for (const topic of subj.topics) {
        const score = computeTopicScore(topic);
        allScored.push({ topic, score, subjectName: subj.subjectName });
      }
    }

    allScored.sort((a, b) => b.score - a.score);

    const results: Recommendation[] = [];
    for (const item of allScored) {
      if (results.length >= limit) break;
      if (seenSubjects.has(item.topic.subjectKey)) continue;
      seenSubjects.add(item.topic.subjectKey);

      const hours = item.topic.estimatedHours;
      const timeLabel = hours < 2 ? `${hours * 60}min` : `${hours}h`;

      results.push({
        recommendedSubject: item.subjectName,
        recommendedSubjectKey: item.topic.subjectKey,
        recommendedTopic: item.topic.topicName,
        topicId: item.topic.topicId,
        reason: buildReason(item.topic),
        priority: getPriority(item.score),
        estimatedTime: timeLabel,
        difficulty: item.topic.difficulty,
        masteryPercent: item.topic.mastery,
        pyqFrequency: item.topic.pyqFrequency,
      });
    }

    return results;
  } catch {
    return [];
  }
}
