---
name: FCM Push Notifications
description: FCM setup — firebase-admin in api-server, /api/notify route, env vars needed
---

# FCM Push Notifications

## Architecture
- `src/lib/notifications.ts` — client-side token management (requestNotificationPermission, saveFcmToken, setupForegroundNotifications)
- `public/firebase-messaging-sw.js` — service worker (Firebase compat SDK, real config embedded)
- `api-server/src/routes/notify.ts` — server-side multicast sender using firebase-admin
- `cloudSync.ts postAnnouncement()` — calls /api/notify after posting to Firestore
- FCM tokens stored in Firestore `fcmTokens/{uid}`

## Required env vars (user must set in Replit Secrets)
- `VITE_FCM_VAPID_KEY` — from Firebase Console → Project Settings → Cloud Messaging → Web Push certificates
- `FIREBASE_SERVICE_ACCOUNT_KEY` — base64-encoded service account JSON (Firebase Console → Project Settings → Service Accounts → Generate new private key, then `base64 -i key.json`)

## Graceful degradation
- notify.ts returns 503 if FIREBASE_SERVICE_ACCOUNT_KEY not set (notifications silently skipped)
- requestNotificationPermission() returns null if browser doesn't support or permission denied
- firebase-admin dynamically imported in notify.ts to avoid startup crash if package missing

**Why:** Both env vars are secret; the app must work without them (graceful degradation), so all FCM paths are wrapped in try/catch with silent fallbacks.
