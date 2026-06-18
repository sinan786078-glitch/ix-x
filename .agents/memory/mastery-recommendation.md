---
name: Mastery & Recommendation Engines
description: How the client-side mastery and recommendation engines work and what data they use
---

## Mastery Engine (`src/lib/masteryEngine.ts`)
- Computes mastery per chapter (0–100) from: done (+50), revised (+20), recent test avg × 0.30
- Aggregates to subject mastery (average of all chapter masteries)
- `computeSubjectMasteries()` → `SubjectMastery[]` — called by StudyTab, SubjectDetail, RecommendationEngine
- Revision-due detection: checks `chData.revisedAt` against spaced-repetition intervals [1,3,7,14,30 days]
- `updateMasteryAfterTest(subjectKey, accuracy)` — called on quiz completion in TestsTab

## Recommendation Engine (`src/lib/recommendationEngine.ts`)
- Scoring formula: `(100 - mastery) * 0.4 + (pyqFreq * 10) * 0.2 + (failureRate * 100) * 0.2 + revisionFactor + recencyFactor`
- `getNextRecommendedTopic()` → single `Recommendation`; deduplicated by subject
- `getTopRecommendations(n)` → top-n deduplicated by subject
- Used in HomeTab's `RecommendationCard` component (always shown in non-Dora mode)

**Why:** Pure client-side avoids Firebase reads on every screen; data is already in localStorage from sync.
**How to apply:** Both engines are pure functions — call them inside `useMemo()` to avoid recomputation on every keystroke.
