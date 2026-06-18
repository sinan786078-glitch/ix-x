import {
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  type User,
} from "firebase/auth";
import { auth } from "./firebase";
import { getUserRole } from "./cloudSync";

export const ADMIN_EMAILS: string[] = [
  "sinanalekar9192@gmail.com",
  "rabia091014@gmail.com",
  "tisinan009@gmail.com",
];

export const ADMIN_EMAIL = ADMIN_EMAILS[0];

const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: "select_account" });

export async function signInWithGoogle(): Promise<User | "redirect"> {
  try {
    const result = await signInWithPopup(auth, provider);
    return result.user;
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code ?? "";
    if (code === "auth/popup-blocked" || code === "auth/popup-cancelled") {
      await signInWithRedirect(auth, provider);
      return "redirect";
    }
    throw err;
  }
}

export async function checkRedirectResult(): Promise<User | null> {
  try {
    const result = await getRedirectResult(auth);
    return result?.user ?? null;
  } catch {
    return null;
  }
}

export async function signOut(): Promise<void> {
  await firebaseSignOut(auth);
  clearGuestMode();
}

export function onAuthChange(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

export function getCurrentUser(): User | null {
  return auth.currentUser;
}

export function isAdmin(user: User | null): boolean {
  return !!user && ADMIN_EMAILS.includes(user.email ?? "");
}

export async function isAdminByRole(user: User | null): Promise<boolean> {
  if (!user) return false;
  if (ADMIN_EMAILS.includes(user.email ?? "")) return true;
  try {
    const role = await getUserRole(user.uid);
    return role === "admin";
  } catch {
    return false;
  }
}

const GUEST_KEY = "ix_guest_mode";

export function checkGuestCode(input: string): boolean {
  try { return input.trim() === atob("MDkxMTIwMTE="); } catch { return false; }
}

export function setGuestMode(): void {
  sessionStorage.setItem(GUEST_KEY, "true");
}

export function isGuestMode(): boolean {
  return sessionStorage.getItem(GUEST_KEY) === "true";
}

export function clearGuestMode(): void {
  sessionStorage.removeItem(GUEST_KEY);
}
