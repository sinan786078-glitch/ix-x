---
name: Admin Analytics Pattern
description: How admin panel gets analytics data, why adminData collection exists
---

## Problem
Firestore security rules block admin from reading all `/users` docs via collection scan.
`getDocs(collection(db, "users"))` fails unless rules explicitly grant admin access.

## Solution
1. Updated `firestore.rules`: added `allow read: if isAdminUser()` to the `/users/{uid}` match block.
2. `writeAdminAnalytics(adminUid, users)` in cloudSync.ts aggregates all user docs (fetched after rule change) and writes to:
   - `adminData/analytics` — DAU/WAU/MAU, totalAI, totalTests, totalAchievements
   - `adminData/usersSummary` — topUsers array (top 10 by streak + tests × 2)
   - `adminData/appStats` — duplicate of key analytics for quick reads
3. Admin panel calls `getAllUsers()` then `writeAdminAnalytics()` on mount and manual refresh.
4. Falls back to computing stats from the live users array if adminData reads fail.

**Why:** Writing aggregated data server-side (on admin login) is simpler than Cloud Functions
and keeps Firestore reads minimal for the admin panel.
**How to apply:** If you add new per-user metrics, add them to `writeAdminAnalytics()` and
the analytics/usersSummary document shapes in cloudSync.ts.
