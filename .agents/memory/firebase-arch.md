---
name: Firebase Auth & Cloud Sync
description: How authentication and Firestore cloud save work in the ix:x SSC prep app
---

## Rule
- Auth: Google Sign-In only (`signInWithPopup`). No email/password, no Replit Auth.
- Admin email: `sinanalekar9192@gmail.com` — controls admin panel at `/admin`.
- Firestore path: `users/{uid}` — all user data lives here.
- Firebase config uses VITE env vars with hardcoded fallbacks (the web API key is public, not a secret).

## Key files
- `src/lib/firebase.ts` — initializes the Firebase app + auth + Firestore instances
- `src/lib/auth.ts` — `signInWithGoogle`, `signOut`, `onAuthChange`, `isAdmin`
- `src/lib/cloudSync.ts` — `createUserDocument`, `loadFromCloud`, `syncToCloud`, `initSync`, `teardownSync`
- `src/components/LoginScreen.tsx` — Google sign-in UI (matches onboarding visual style)
- `src/pages/AdminPanel.tsx` — analytics, user list, announcements, feature flags
- `firestore.rules` — copy-paste into Firebase Console → Firestore → Rules

## Sync strategy
1. `storage.ts` dispatches `ssc-storage-updated` event on every `safeSet` call.
2. `initSync(uid)` registers a listener that debounces Firestore writes by 3 seconds.
3. On login: `loadFromCloud(uid)` hydrates localStorage from Firestore (cross-device restore).
4. On onboarding complete: immediate `syncToCloud(uid)` call to persist new profile.
5. Offline: localStorage cache serves the app; sync resumes when Firestore is reachable.

## App screen flow
`auth-loading` → Firebase checks session →
  - Not signed in → `login` (LoginScreen)
  - Signed in → `cloud-loading` (load from Firestore) →
    - No profile → `onboarding`
    - Dora active + welcome pending → `dora-welcome` → `dora-theme`
    - Normal → `app`

## Firestore security rules (firestore.rules)
- `users/{uid}`: read/write only by matching UID
- `announcements/*`: read by any authenticated user; write by admin only
- `featureFlags/*`: read by any authenticated user; write by admin only
- `**` catch-all: full access for admin email

**Why:** User explicitly requested no Replit backend. Firebase gives cross-device sync, Google auth, and a real-time admin panel without any server-side code. The admin panel is client-side but guarded by Firestore rules so non-admins cannot read other users' data even if they bypass the UI check.

**How to apply:** Any new data that should persist across devices must go through `storage.ts` (which fires the sync event) or call `syncToCloud` explicitly. Never bypass storage.ts with raw `localStorage.setItem` for user data.
