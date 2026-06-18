import { initializeApp, getApps } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey:            import.meta.env.VITE_FIREBASE_API_KEY            ?? "AIzaSyDaB3NG6rU3YVZwQB9JharH6fA6QLDxkZo",
  authDomain:        import.meta.env.VITE_FIREBASE_AUTH_DOMAIN        ?? "ix-x-study-companion.firebaseapp.com",
  projectId:         import.meta.env.VITE_FIREBASE_PROJECT_ID         ?? "ix-x-study-companion",
  storageBucket:     import.meta.env.VITE_FIREBASE_STORAGE_BUCKET     ?? "ix-x-study-companion.firebasestorage.app",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? "247955041187",
  appId:             import.meta.env.VITE_FIREBASE_APP_ID             ?? "1:247955041187:web:63f56db982ef35c987c816",
  measurementId:     import.meta.env.VITE_FIREBASE_MEASUREMENT_ID     ?? "G-43N7J23ZD3",
};

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
export const auth = getAuth(app);
export const db   = getFirestore(app);
export default app;
