import {
  doc,
  setDoc,
  getDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  collection,
  getDocs,
  addDoc,
  query,
  orderBy,
  limit,
  onSnapshot,
  type Unsubscribe,
} from "firebase/firestore";
import { db } from "./firebase";
import { STORAGE_KEYS } from "./storage";

let _uid: string | null = null;
let _debounceTimer: ReturnType<typeof setTimeout> | null = null;

export function initSync(uid: string) {
  _uid = uid;
  window.addEventListener("ssc-storage-updated", _onStorageUpdated);
}

export function teardownSync() {
  _uid = null;
  if (_debounceTimer) clearTimeout(_debounceTimer);
  window.removeEventListener("ssc-storage-updated", _onStorageUpdated);
}

function _onStorageUpdated() {
  if (!_uid) return;
  if (_debounceTimer) clearTimeout(_debounceTimer);
  _debounceTimer = setTimeout(() => syncToCloud(_uid!), 3000);
}

function _readAll(): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const key of Object.values(STORAGE_KEYS)) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) data[key] = JSON.parse(raw);
    } catch {}
  }
  return data;
}

export async function createUserDocument(
  uid: string,
  googleUser: { displayName: string | null; email: string | null; photoURL: string | null }
) {
  const ref = doc(db, "users", uid);
  const snap = await getDoc(ref);
  const now = serverTimestamp();

  if (!snap.exists()) {
    await setDoc(ref, {
      profile: {
        uid,
        name: googleUser.displayName ?? "",
        email: googleUser.email ?? "",
        photoURL: googleUser.photoURL ?? "",
        createdAt: now,
        lastLogin: now,
      },
      progress: {},
      settings: {},
      tortoiseAI: { usageCount: 0, explainedQuestions: [], simplifyRequests: 0 },
      miniDoraPreferences: {},
      role: "user",
    });
  } else {
    await updateDoc(ref, { "profile.lastLogin": now });
  }
}

export async function getUserRole(uid: string): Promise<string> {
  try {
    const ref  = doc(db, "users", uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) return "user";
    return (snap.data().role as string) ?? "user";
  } catch {
    return "user";
  }
}

export async function syncToCloud(uid: string) {
  if (!uid) return;
  try {
    const data = _readAll();
    const ref  = doc(db, "users", uid);
    await setDoc(ref, {
      progress: {
        chapters:     data[STORAGE_KEYS.CHAPTERS]     ?? {},
        scores:       data[STORAGE_KEYS.SCORES]       ?? [],
        mistakes:     data[STORAGE_KEYS.MISTAKES]     ?? [],
        streaks:      data[STORAGE_KEYS.STREAKS]      ?? {},
        achievements: data[STORAGE_KEYS.ACHIEVEMENTS] ?? [],
        testHistory:  data[STORAGE_KEYS.TEST_HISTORY] ?? [],
        pyqProgress:  data[STORAGE_KEYS.PYQ_PROGRESS] ?? {},
        revisionLog:  data[STORAGE_KEYS.REVISION_LOG] ?? [],
        testResume:   data[STORAGE_KEYS.TEST_RESUME]  ?? {},
      },
      settings: {
        theme:   data[STORAGE_KEYS.THEME]   ?? "midnight",
        profile: data[STORAGE_KEYS.PROFILE] ?? {},
      },
      syncedAt: serverTimestamp(),
    }, { merge: true });
  } catch (err) {
    console.error("[CloudSync] syncToCloud failed:", err);
  }
}

export async function loadFromCloud(uid: string): Promise<boolean> {
  try {
    const ref  = doc(db, "users", uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) return false;
    const data = snap.data();

    const progress = data.progress ?? {};
    const settings = data.settings ?? {};

    function restore(key: string, value: unknown) {
      if (value !== undefined && value !== null) {
        const isObj = typeof value === 'object';
        const isEmpty = isObj && Object.keys(value as object).length === 0;
        const isArr   = Array.isArray(value) && (value as unknown[]).length === 0;
        if (!isEmpty && !isArr) {
          localStorage.setItem(key, JSON.stringify(value));
        }
      }
    }

    restore(STORAGE_KEYS.CHAPTERS,     progress.chapters);
    restore(STORAGE_KEYS.SCORES,       progress.scores);
    restore(STORAGE_KEYS.MISTAKES,     progress.mistakes);
    restore(STORAGE_KEYS.STREAKS,      progress.streaks);
    restore(STORAGE_KEYS.ACHIEVEMENTS, progress.achievements);
    restore(STORAGE_KEYS.TEST_HISTORY, progress.testHistory);
    restore(STORAGE_KEYS.PYQ_PROGRESS, progress.pyqProgress);
    restore(STORAGE_KEYS.REVISION_LOG, progress.revisionLog);
    restore(STORAGE_KEYS.TEST_RESUME,  progress.testResume);
    restore(STORAGE_KEYS.THEME,        settings.theme);
    restore(STORAGE_KEYS.PROFILE,      settings.profile);

    if (settings.profile) localStorage.setItem(STORAGE_KEYS.ONBOARDING, "true");
    return true;
  } catch (err) {
    console.error("[CloudSync] loadFromCloud failed:", err);
    return false;
  }
}

export async function incrementTortoiseUsage(uid: string) {
  if (!uid) return;
  try {
    const ref  = doc(db, "users", uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const count = (snap.data().tortoiseAI?.usageCount ?? 0) + 1;
      await updateDoc(ref, { "tortoiseAI.usageCount": count });
    }
  } catch {}
}

export async function getAllUsers() {
  const col  = collection(db, "users");
  const snap = await getDocs(col);
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function postAnnouncement(title: string, body: string, authorEmail: string) {
  await addDoc(collection(db, "announcements"), {
    title, body, authorEmail,
    createdAt: serverTimestamp(),
    active: true,
  });
  try {
    await fetch("/api/notify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, body }),
    });
  } catch {}
}

export async function getAnnouncements() {
  const q    = query(collection(db, "announcements"), orderBy("createdAt", "desc"), limit(20));
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function unpublishAnnouncement(id: string) {
  await updateDoc(doc(db, "announcements", id), { active: false });
}

export async function republishAnnouncement(id: string) {
  await updateDoc(doc(db, "announcements", id), { active: true });
}

export async function deleteAnnouncement(id: string) {
  await deleteDoc(doc(db, "announcements", id));
}

export function subscribeToAnnouncements(
  cb: (announcements: Array<{ id: string; title?: string; body?: string; active?: boolean; createdAt?: { seconds?: number } }>) => void
): Unsubscribe {
  const q = query(collection(db, "announcements"), orderBy("createdAt", "desc"), limit(5));
  return onSnapshot(q, snap => {
    cb(snap.docs.map(d => ({ id: d.id, ...d.data() } as { id: string; title?: string; body?: string; active?: boolean; createdAt?: { seconds?: number } })));
  }, () => {});
}

export async function getFeatureFlags(): Promise<Record<string, boolean>> {
  try {
    const ref  = doc(db, "featureFlags", "global");
    const snap = await getDoc(ref);
    if (!snap.exists()) return {};
    return snap.data() as Record<string, boolean>;
  } catch { return {}; }
}

export async function setFeatureFlag(key: string, value: boolean) {
  const ref = doc(db, "featureFlags", "global");
  await setDoc(ref, { [key]: value }, { merge: true });
}

export async function writeAdminAnalytics(adminUid: string, users: UserDoc[]) {
  const now = Date.now() / 1000;

  const totalUsers         = users.length;
  const dau                = users.filter(u => (u.profile?.lastLogin?.seconds ?? 0) > now - 86400).length;
  const wau                = users.filter(u => (u.profile?.lastLogin?.seconds ?? 0) > now - 604800).length;
  const mau                = users.filter(u => (u.profile?.lastLogin?.seconds ?? 0) > now - 2592000).length;
  const totalAI            = users.reduce((s, u) => s + (u.tortoiseAI?.usageCount ?? 0), 0);
  const totalTests         = users.reduce((s, u) => s + (u.progress?.testHistory?.length ?? 0), 0);
  const totalAchs          = users.reduce((s, u) => s + (u.progress?.achievements?.length ?? 0), 0);
  const totalStudySessions = users.reduce((s, u) => s + (u.progress?.scores?.length ?? 0), 0);
  const totalRevisionSaves = users.reduce((s, u) => s + (u.progress?.revisionLog?.length ?? 0), 0);
  const totalStreakDays    = users.reduce((s, u) => s + (u.progress?.streaks?.currentStreak ?? 0), 0);

  const recentSignups = [...users]
    .sort((a, b) => (b.profile?.createdAt?.seconds ?? 0) - (a.profile?.createdAt?.seconds ?? 0))
    .slice(0, 10)
    .map(u => ({
      uid:       u.id,
      name:      u.profile?.name     ?? "Unknown",
      email:     u.profile?.email    ?? "",
      photo:     u.profile?.photoURL ?? "",
      createdAt: u.profile?.createdAt?.seconds ?? 0,
    }));

  const topUsers = [...users]
    .sort((a, b) => {
      const aScore = (a.progress?.streaks?.currentStreak ?? 0) + (a.progress?.testHistory?.length ?? 0) * 2;
      const bScore = (b.progress?.streaks?.currentStreak ?? 0) + (b.progress?.testHistory?.length ?? 0) * 2;
      return bScore - aScore;
    })
    .slice(0, 10)
    .map(u => ({
      uid:    u.id,
      name:   u.profile?.name   ?? "Unknown",
      email:  u.profile?.email  ?? "",
      photo:  u.profile?.photoURL ?? "",
      streak: u.progress?.streaks?.currentStreak ?? 0,
      tests:  u.progress?.testHistory?.length ?? 0,
      ai:     u.tortoiseAI?.usageCount ?? 0,
    }));

  try {
    const analyticsRef   = doc(db, "adminData", "analytics");
    const userSummaryRef = doc(db, "adminData", "usersSummary");
    const appStatsRef    = doc(db, "adminData", "appStats");

    await Promise.all([
      setDoc(analyticsRef, {
        totalUsers, dau, wau, mau,
        totalAI, totalTests, totalAchievements: totalAchs,
        totalStudySessions, totalRevisionSaves, totalStreakDays,
        updatedAt: serverTimestamp(),
      }, { merge: true }),

      setDoc(userSummaryRef, {
        topUsers, recentSignups,
        updatedAt: serverTimestamp(),
      }, { merge: true }),

      setDoc(appStatsRef, {
        totalUsers, activeToday: dau, activeThisWeek: wau, activeThisMonth: mau,
        updatedAt: serverTimestamp(),
      }, { merge: true }),
    ]);
  } catch (err) {
    console.warn("[CloudSync] writeAdminAnalytics failed:", err);
  }
}

export interface UserDoc {
  id: string;
  profile?:    { name?: string; email?: string; photoURL?: string; lastLogin?: { seconds?: number }; createdAt?: { seconds?: number } };
  progress?:   { streaks?: { currentStreak?: number; longestStreak?: number }; achievements?: unknown[]; testHistory?: unknown[]; scores?: unknown[]; revisionLog?: unknown[]; chapters?: Record<string, unknown> };
  tortoiseAI?: { usageCount?: number };
  role?: string;
}
