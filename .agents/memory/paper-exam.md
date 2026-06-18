---
name: Full Paper Exam System
description: PaperExam.tsx — full board exam with timer, answer sheet, AI evaluation, and attempt history
---

# Full Paper Exam System

Route: `/paper/:id/exam` (added to App.tsx, linked from PaperView "Start Full Paper Exam" button)

## Key design decisions

- Auto-detects question count from paper fullText using regex (fallback: 30)
- Timer counts UP from 0 (shows remaining time = duration - elapsed); warns when overdue
- Answers indexed by question number (Record<number, string>)
- Time-per-question tracked on focus/blur of each textarea (timePerQ state)
- Auto-saves to localStorage every 15s AND on every answer change (EXAM_STATE_KEY)
- Resumes from localStorage on mount (no confirmation needed if state found)
- AI evaluation uses existing /api/gemini endpoint — embeds paper text + all answers in user message (no new endpoint needed)
- Attempt history stored in localStorage (EXAM_ATTEMPTS_KEY, max 5) AND Firestore paperAttempts/{uid}/attempts

## Storage keys
- `ssc_exam_state_${paperId}` — in-progress state
- `ssc_exam_attempts_${paperId}` — array of completed attempts

**Why:** Board exams need offline-first reliability; localStorage is the primary store, Firestore is secondary backup.
