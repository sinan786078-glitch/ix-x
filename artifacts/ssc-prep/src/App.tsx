import { useEffect, useRef, useState } from "react";
import { Router, Route, Switch, useLocation } from "wouter";
import HomeTab from "./pages/HomeTab";
import StudyTab from "./pages/StudyTab";
import PapersTab from "./pages/PapersTab";
import TestsTab from "./pages/TestsTab";
import MeTab from "./pages/MeTab";
import Onboarding from "./pages/Onboarding";
import PaperView from "./pages/PaperView";
import PaperExam from "./pages/PaperExam";
import SubjectDetail from "./pages/SubjectDetail";
import FocusMode from "./pages/FocusMode";
import Settings from "./pages/Settings";
import PYQSection from "./pages/PYQSection";
import RevisionPage from "./pages/RevisionPage";
import AdminPanel from "./pages/AdminPanel";
import MiniDoraWelcome from "./components/MiniDoraWelcome";
import MiniDoraThemePicker from "./components/MiniDoraThemePicker";
import DoraLoveLetter from "./components/DoraLoveLetter";
import DoraExitButton from "./components/DoraExitButton";
import TortoiseAI from "./components/TortoiseAI";
import BottomNav from "./components/BottomNav";
import LoginScreen from "./components/LoginScreen";
import { storage } from "./lib/storage";
import { applyTheme, getThemeById } from "./lib/themes";
import { isDoraActive, shouldShowDoraWelcome, dismissDoraWelcome, applyDoraTheme, getDoraSubThemeId } from "./lib/doraMode";
import { onAuthChange, checkRedirectResult, isGuestMode } from "./lib/auth";
import { createUserDocument, loadFromCloud, syncToCloud, initSync, teardownSync } from "./lib/cloudSync";
import type { User } from "firebase/auth";

// ─── App routes (rendered after auth + onboarding) ───────────────────────────
function AppRoutes() {
  const [location] = useLocation();
  const [doraActive, setDoraActive] = useState(isDoraActive());

  const hideNav = location.startsWith("/paper/") || location === "/focus" || location === "/revision";

  useEffect(() => {
    const interval = setInterval(() => setDoraActive(isDoraActive()), 2000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    function onDoraDeactivated() { setDoraActive(false); }
    window.addEventListener('dora-deactivated', onDoraDeactivated);
    return () => window.removeEventListener('dora-deactivated', onDoraDeactivated);
  }, []);

  return (
    <div className="min-h-screen pb-20" style={{ background: "var(--bg)", color: "var(--text)" }}>
      <Switch>
        <Route path="/" component={HomeTab} />
        <Route path="/study" component={StudyTab} />
        <Route path="/study/:subjectKey" component={SubjectDetail} />
        <Route path="/papers" component={PapersTab} />
        <Route path="/paper/:id/exam" component={PaperExam} />
        <Route path="/paper/:id" component={PaperView} />
        <Route path="/pyq" component={PYQSection} />
        <Route path="/tests" component={TestsTab} />
        <Route path="/me" component={MeTab} />
        <Route path="/focus" component={FocusMode} />
        <Route path="/settings" component={Settings} />
        <Route path="/revision" component={RevisionPage} />
      </Switch>
      {!hideNav && <BottomNav />}
      {!hideNav && <TortoiseAI />}
      {doraActive && !hideNav && <DoraLoveLetter />}
      {doraActive && !hideNav && <DoraExitButton />}
    </div>
  );
}

// ─── Screen states ────────────────────────────────────────────────────────────
type AppScreen =
  | 'auth-loading'
  | 'login'
  | 'cloud-loading'
  | 'onboarding'
  | 'dora-welcome'
  | 'dora-theme'
  | 'app';

function applyLocalTheme() {
  if (isDoraActive()) {
    applyDoraTheme();
  } else {
    const t = localStorage.getItem("selected_theme") || storage.getTheme() || "midnight";
    applyTheme(getThemeById(t));
  }
}

function resolveNextScreen(): AppScreen {
  const profile = storage.getProfile();
  if (!profile?.name) return 'onboarding';
  if (isDoraActive() && shouldShowDoraWelcome()) return 'dora-welcome';
  return 'app';
}

export default function App() {
  const [screen, setScreen]           = useState<AppScreen>('auth-loading');
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const initializedRef = useRef(false);

  // ── On mount: guest mode + redirect sign-in result ────────────────────────
  useEffect(() => {
    if (isGuestMode()) {
      applyLocalTheme();
      setScreen(resolveNextScreen());
      initializedRef.current = true;
      return;
    }
    checkRedirectResult().then(user => {
      if (user) setFirebaseUser(user);
    });
  }, []);

  // ── Firebase auth state listener ──────────────────────────────────────────
  useEffect(() => {
    if (isGuestMode()) return;

    const unsub = onAuthChange(async (user) => {
      if (!user) {
        teardownSync();
        setFirebaseUser(null);
        initializedRef.current = false;
        setScreen('login');
        return;
      }

      if (initializedRef.current) return;
      initializedRef.current = true;

      setFirebaseUser(user);
      setScreen('cloud-loading');

      try {
        await createUserDocument(user.uid, {
          displayName: user.displayName,
          email: user.email,
          photoURL: user.photoURL,
        });
        await loadFromCloud(user.uid);
      } catch (err) {
        console.warn("[App] Cloud load failed — using local cache:", err);
      }

      initSync(user.uid);
      applyLocalTheme();
      setScreen(resolveNextScreen());
    });

    return () => { unsub(); teardownSync(); };
  }, []);

  // ── Dora activation / deactivation events ─────────────────────────────────
  useEffect(() => {
    function onDoraActivated()   { applyDoraTheme();   setScreen('dora-welcome'); }
    function onDoraDeactivated() { applyLocalTheme();  setScreen('app'); }
    window.addEventListener('dora-activated',   onDoraActivated);
    window.addEventListener('dora-deactivated', onDoraDeactivated);
    return () => {
      window.removeEventListener('dora-activated',   onDoraActivated);
      window.removeEventListener('dora-deactivated', onDoraDeactivated);
    };
  }, []);

  // ── Render ─────────────────────────────────────────────────────────────────

  if (screen === 'auth-loading' || screen === 'cloud-loading') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3" style={{ background: "#09090B" }}>
        <style>{`@keyframes app-spin { to { transform: rotate(360deg); } }`}</style>
        <div style={{ fontSize: 40, animation: "app-spin 1.2s linear infinite" }}>🐢</div>
        {screen === 'cloud-loading' && (
          <p style={{ fontSize: 13, color: "#52525B" }}>Loading your data…</p>
        )}
      </div>
    );
  }

  if (screen === 'login') {
    return (
      <LoginScreen
        onLogin={() => { /* Firebase auth listener handles transition */ }}
        onGuest={() => {
          applyLocalTheme();
          initializedRef.current = true;
          setScreen(resolveNextScreen());
        }}
      />
    );
  }

  if (screen === 'onboarding') {
    return (
      <Onboarding
        onComplete={async () => {
          if (firebaseUser) await syncToCloud(firebaseUser.uid);
          setScreen('app');
        }}
      />
    );
  }

  if (screen === 'dora-welcome') {
    return (
      <MiniDoraWelcome
        onDismiss={() => {
          dismissDoraWelcome();
          const hasTheme = getDoraSubThemeId();
          setScreen(hasTheme ? 'app' : 'dora-theme');
        }}
      />
    );
  }

  if (screen === 'dora-theme') {
    return <MiniDoraThemePicker onPick={() => setScreen('app')} />;
  }

  return (
    <Router base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
      <Switch>
        <Route path="/admin" component={AdminPanel} />
        <Route><AppRoutes /></Route>
      </Switch>
    </Router>
  );
}
