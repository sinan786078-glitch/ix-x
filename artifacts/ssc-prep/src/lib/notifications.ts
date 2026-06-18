import { getMessaging, getToken, onMessage, type Messaging } from "firebase/messaging";
import { doc, setDoc, serverTimestamp } from "firebase/firestore";
import app from "./firebase";
import { db } from "./firebase";
import { getCurrentUser } from "./auth";

let messaging: Messaging | null = null;

export const FCM_VAPID_KEY = import.meta.env.VITE_FCM_VAPID_KEY ?? "";

function getFirebaseMessaging(): Messaging | null {
  if (!messaging) {
    try { messaging = getMessaging(app); } catch { return null; }
  }
  return messaging;
}

export async function requestNotificationPermission(): Promise<string | null> {
  if (!("Notification" in window) || !("serviceWorker" in navigator)) return null;
  if (Notification.permission === "denied") return null;

  let permission: NotificationPermission = Notification.permission;
  if (permission !== "granted") {
    permission = await Notification.requestPermission();
  }
  if (permission !== "granted") return null;

  try {
    const sw = await navigator.serviceWorker.register("/firebase-messaging-sw.js", { scope: "/" });
    const m = getFirebaseMessaging();
    if (!m) return null;

    const token = await getToken(m, {
      vapidKey: FCM_VAPID_KEY || undefined,
      serviceWorkerRegistration: sw,
    });

    if (token) await saveFcmToken(token);
    return token;
  } catch (err) {
    console.warn("[FCM] Failed to get token:", err);
    return null;
  }
}

async function saveFcmToken(token: string) {
  const user = getCurrentUser();
  if (!user) return;
  try {
    await setDoc(doc(db, "fcmTokens", user.uid), {
      token, uid: user.uid,
      updatedAt: serverTimestamp(),
    }, { merge: true });
  } catch (err) {
    console.warn("[FCM] Failed to save token:", err);
  }
}

export function setupForegroundNotifications() {
  const m = getFirebaseMessaging();
  if (!m) return;
  onMessage(m, payload => {
    const title = payload.notification?.title ?? "ix:x";
    const body  = payload.notification?.body  ?? "";
    if (Notification.permission === "granted" && body) {
      new Notification(title, { body, icon: "/favicon.svg" });
    }
  });
}

export function isNotificationsSupported(): boolean {
  return typeof window !== "undefined"
    && "Notification" in window
    && "serviceWorker" in navigator
    && "PushManager" in window;
}
