import { useState } from "react";
import { signInWithGoogle, checkGuestCode, setGuestMode } from "../lib/auth";
import { X } from "lucide-react";

interface LoginScreenProps {
  onLogin: () => void;
  onGuest: () => void;
}

export default function LoginScreen({ onLogin, onGuest }: LoginScreenProps) {
  const [loading, setLoading]           = useState(false);
  const [error, setError]               = useState<string | null>(null);
  const [showGuestModal, setShowGuestModal] = useState(false);
  const [code, setCode]                 = useState("");
  const [codeError, setCodeError]       = useState(false);
  const [codeShake, setCodeShake]       = useState(false);

  async function handleGoogleSignIn() {
    setLoading(true);
    setError(null);
    try {
      const result = await signInWithGoogle();
      if (result !== "redirect") onLogin();
      // if "redirect" the page will navigate away — nothing to do
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? "";
      if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
        setError(null);
      } else if (code === "auth/unauthorized-domain") {
        setError("This domain isn't authorized in Firebase yet. Add it in Firebase Console → Authentication → Authorized domains.");
      } else {
        setError("Sign-in failed. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  }

  function handleGuestSubmit() {
    if (checkGuestCode(code)) {
      setGuestMode();
      setShowGuestModal(false);
      onGuest();
    } else {
      setCodeError(true);
      setCodeShake(true);
      setTimeout(() => setCodeShake(false), 400);
      setCode("");
    }
  }

  return (
    <div style={{
      minHeight: "100vh",
      background: "#09090B",
      position: "relative",
      overflow: "hidden",
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      padding: "2rem",
    }}>
      <style>{`
        @keyframes ls-float1 { 0%,100%{ transform:translate(0,0) scale(1);} 50%{ transform:translate(18px,-28px) scale(1.06);} }
        @keyframes ls-float2 { 0%,100%{ transform:translate(0,0) scale(1);} 50%{ transform:translate(-22px,20px) scale(0.94);} }
        @keyframes ls-card-float { 0%,100%{ transform:translateY(0px);} 50%{ transform:translateY(-8px);} }
        @keyframes ls-glow { 0%,100%{ box-shadow:0 8px 40px rgba(99,102,241,0.18),0 0 0 1px rgba(255,255,255,0.08),inset 0 1px 0 rgba(255,255,255,0.12);} 50%{ box-shadow:0 12px 60px rgba(99,102,241,0.32),0 0 0 1px rgba(255,255,255,0.14),inset 0 1px 0 rgba(255,255,255,0.18);} }
        @keyframes ls-fadein  { from{opacity:0;transform:translateY(22px);} to{opacity:1;transform:translateY(0);} }
        @keyframes ls-fadein2 { from{opacity:0;transform:translateY(14px);} to{opacity:1;transform:translateY(0);} }
        @keyframes ls-spin { to { transform: rotate(360deg); } }
        @keyframes ls-shake { 0%,100%{transform:translateX(0);} 20%,60%{transform:translateX(-8px);} 40%,80%{transform:translateX(8px);} }
        @keyframes ls-modal-in { from{opacity:0;transform:translateY(16px) scale(0.97);} to{opacity:1;transform:translateY(0) scale(1);} }
      `}</style>

      {/* Ambient orbs */}
      <div style={{ position:"absolute", top:"8%", left:"6%", width:220, height:220, borderRadius:"50%", background:"radial-gradient(#6366F122, transparent 70%)", animation:"ls-float1 8s ease-in-out infinite", filter:"blur(12px)", pointerEvents:"none" }} />
      <div style={{ position:"absolute", bottom:"12%", right:"5%", width:280, height:280, borderRadius:"50%", background:"radial-gradient(#8B5CF618, transparent 70%)", animation:"ls-float2 11s ease-in-out infinite", filter:"blur(16px)", pointerEvents:"none" }} />
      <div style={{ position:"absolute", top:"50%", right:"10%", width:130, height:130, borderRadius:"50%", background:"radial-gradient(#A78BFA1A, transparent 70%)", animation:"ls-float1 14s ease-in-out infinite reverse", filter:"blur(10px)", pointerEvents:"none" }} />

      {/* ── Guest access code modal ── */}
      {showGuestModal && (
        <div style={{ position:"fixed", inset:0, zIndex:9000, background:"rgba(0,0,0,0.85)", backdropFilter:"blur(8px)", display:"flex", alignItems:"center", justifyContent:"center", padding:"1.5rem" }}>
          <div style={{ width:"100%", maxWidth:320, background:"#18181B", border:"1px solid rgba(255,255,255,0.1)", borderRadius:24, padding:"28px 22px", animation:"ls-modal-in 0.25s ease both" }}>
            <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:16 }}>
              <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                <span style={{ fontSize:22 }}>🔑</span>
                <span style={{ fontSize:15, fontWeight:700, color:"#fff" }}>Access Code</span>
              </div>
              <button onClick={() => { setShowGuestModal(false); setCode(""); setCodeError(false); }} style={{ background:"none", border:"none", cursor:"pointer", color:"#71717A", padding:4 }}>
                <X style={{ width:18, height:18 }} />
              </button>
            </div>

            <p style={{ fontSize:13, color:"#71717A", marginBottom:20, lineHeight:1.5 }}>
              Enter your access code to continue without signing in.
            </p>

            <div style={{ animation: codeShake ? "ls-shake 0.4s ease" : "none" }}>
              <input
                type="password"
                value={code}
                onChange={e => { setCode(e.target.value); setCodeError(false); }}
                onKeyDown={e => { if (e.key === "Enter") handleGuestSubmit(); }}
                placeholder="Enter access code"
                autoFocus
                style={{
                  width:"100%", boxSizing:"border-box",
                  padding:"12px 16px", borderRadius:12, fontSize:14,
                  background:"rgba(255,255,255,0.05)",
                  border:`1px solid ${codeError ? "#EF4444" : "rgba(255,255,255,0.1)"}`,
                  color:"#fff", outline:"none",
                  letterSpacing: code ? "0.25em" : "normal",
                }}
              />
              {codeError && <p style={{ fontSize:12, color:"#EF4444", marginTop:6 }}>Incorrect code. Try again.</p>}
            </div>

            <div style={{ display:"flex", gap:8, marginTop:20 }}>
              <button onClick={() => { setShowGuestModal(false); setCode(""); setCodeError(false); }}
                style={{ flex:1, padding:"12px", borderRadius:12, background:"rgba(255,255,255,0.06)", border:"none", color:"#A1A1AA", fontSize:14, fontWeight:600, cursor:"pointer" }}>
                Cancel
              </button>
              <button onClick={handleGuestSubmit}
                style={{ flex:1, padding:"12px", borderRadius:12, background:"linear-gradient(135deg,#6366F1,#8B5CF6)", border:"none", color:"#fff", fontSize:14, fontWeight:600, cursor:"pointer" }}>
                Continue
              </button>
            </div>
          </div>
        </div>
      )}

      <div style={{ textAlign:"center", maxWidth:300, zIndex:1, width:"100%" }}>

        {/* IX Glass Card */}
        <div style={{ animation:"ls-card-float 4s ease-in-out infinite, ls-fadein 0.6s ease both" }}>
          <div style={{
            width:140, height:140,
            margin:"0 auto 24px",
            borderRadius:32,
            background:"linear-gradient(145deg, rgba(255,255,255,0.12) 0%, rgba(255,255,255,0.04) 100%)",
            backdropFilter:"blur(24px)",
            border:"1px solid rgba(255,255,255,0.12)",
            display:"flex", alignItems:"center", justifyContent:"center",
            animation:"ls-glow 3s ease-in-out infinite",
          }}>
            <span style={{
              fontSize:64, fontWeight:900,
              letterSpacing:"-0.06em",
              fontFamily:"system-ui,-apple-system,sans-serif",
              background:"linear-gradient(135deg,#fff 30%,#A78BFA 100%)",
              WebkitBackgroundClip:"text",
              WebkitTextFillColor:"transparent",
              lineHeight:1,
            }}>IX</span>
          </div>
        </div>

        {/* Wordmark */}
        <div style={{ animation:"ls-fadein 0.7s ease 0.1s both" }}>
          <div style={{ fontSize:36, fontWeight:900, color:"#fff", letterSpacing:"-0.04em", lineHeight:1, fontFamily:"system-ui,-apple-system,sans-serif" }}>ix:x</div>
          <div style={{ fontSize:14, color:"#A1A1AA", marginTop:6, fontWeight:400 }}>AI Study Companion</div>
          <div style={{ fontSize:12, color:"#71717A", marginTop:2 }}>for Maharashtra SSC</div>
        </div>

        {/* Divider */}
        <div style={{ height:1, background:"linear-gradient(90deg, transparent, rgba(255,255,255,0.08), transparent)", margin:"32px 0", animation:"ls-fadein2 0.7s ease 0.2s both" }} />

        {/* Buttons */}
        <div style={{ display:"flex", flexDirection:"column", gap:12, animation:"ls-fadein2 0.7s ease 0.3s both" }}>

          {/* Continue with Google */}
          <button
            onClick={handleGoogleSignIn}
            disabled={loading}
            style={{
              width:"100%", padding:"14px 20px", borderRadius:16,
              border:"1px solid rgba(255,255,255,0.12)",
              background: loading ? "rgba(255,255,255,0.04)" : "rgba(255,255,255,0.08)",
              color:"#fff", fontSize:15, fontWeight:600,
              cursor: loading ? "not-allowed" : "pointer",
              display:"flex", alignItems:"center", justifyContent:"center", gap:12,
              transition:"background 0.2s",
              backdropFilter:"blur(12px)",
            }}
            onMouseEnter={e => { if (!loading) (e.currentTarget as HTMLButtonElement).style.background = "rgba(255,255,255,0.13)"; }}
            onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = loading ? "rgba(255,255,255,0.04)" : "rgba(255,255,255,0.08)"; }}
            onMouseDown={e => { if (!loading) (e.currentTarget as HTMLButtonElement).style.transform = "scale(0.98)"; }}
            onMouseUp={e => { (e.currentTarget as HTMLButtonElement).style.transform = ""; }}
          >
            {loading ? (
              <span style={{ width:20, height:20, border:"2px solid rgba(255,255,255,0.2)", borderTopColor:"#fff", borderRadius:"50%", display:"inline-block", animation:"ls-spin 0.7s linear infinite" }} />
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"/>
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
              </svg>
            )}
            {loading ? "Signing in…" : "Continue with Google"}
          </button>

          {/* Continue without signing in */}
          <button
            onClick={() => setShowGuestModal(true)}
            style={{
              width:"100%", padding:"13px 20px", borderRadius:16,
              border:"1px solid rgba(255,255,255,0.06)",
              background:"transparent",
              color:"#71717A", fontSize:14, fontWeight:500,
              cursor:"pointer",
              transition:"color 0.2s, border-color 0.2s",
            }}
            onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.color = "#A1A1AA"; (e.currentTarget as HTMLButtonElement).style.borderColor = "rgba(255,255,255,0.12)"; }}
            onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.color = "#71717A"; (e.currentTarget as HTMLButtonElement).style.borderColor = "rgba(255,255,255,0.06)"; }}
          >
            Continue without signing in
          </button>

          {error && (
            <p style={{ fontSize:12, color:"#EF4444", textAlign:"center", lineHeight:1.5 }}>{error}</p>
          )}
        </div>
      </div>
    </div>
  );
}
