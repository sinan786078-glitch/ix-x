import { useState } from "react";
import { LogOut } from "lucide-react";
import { deactivateDora } from "../lib/doraMode";
import { applyTheme, getThemeById } from "../lib/themes";
import { storage } from "../lib/storage";

export default function DoraExitButton() {
  const [confirm, setConfirm] = useState(false);

  function handleExit() {
    deactivateDora();
    const savedTheme = storage.getTheme() || "midnight";
    applyTheme(getThemeById(savedTheme));
    window.dispatchEvent(new CustomEvent("dora-deactivated"));
    setConfirm(false);
  }

  if (confirm) {
    return (
      <div style={{
        position: "fixed", bottom: 234, right: 12, zIndex: 51,
        background: "rgba(15,11,26,0.97)",
        backdropFilter: "blur(20px)",
        border: "1px solid rgba(239,68,68,0.35)",
        borderRadius: 20, padding: "14px 16px", width: 178,
        boxShadow: "0 8px 32px rgba(0,0,0,0.5)",
      }}>
        <p style={{ fontSize: 12, color: "#EDE9FF", marginBottom: 10, lineHeight: 1.4, margin: "0 0 10px" }}>
          Exit Mini Dora mode?<br />
          <span style={{ fontSize: 10, color: "#9CA3AF" }}>Your progress is saved ♥️</span>
        </p>
        <div style={{ display: "flex", gap: 6 }}>
          <button
            onClick={handleExit}
            style={{ flex: 1, padding: "8px 0", borderRadius: 10, background: "#F43F5E", color: "#fff", border: "none", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>
            Exit 🦆
          </button>
          <button
            onClick={() => setConfirm(false)}
            style={{ flex: 1, padding: "8px 0", borderRadius: 10, background: "rgba(255,255,255,0.08)", color: "#9CA3AF", border: "none", fontSize: 11, cursor: "pointer" }}>
            Stay ♥️
          </button>
        </div>
      </div>
    );
  }

  return (
    <button
      onClick={() => setConfirm(true)}
      style={{
        position: "fixed", bottom: 234, right: 16, zIndex: 51,
        width: 52, height: 52, borderRadius: "50%",
        border: "1px solid rgba(239,68,68,0.35)",
        background: "rgba(239,68,68,0.12)",
        backdropFilter: "blur(16px)",
        boxShadow: "0 4px 16px rgba(239,68,68,0.2), 0 4px 16px rgba(0,0,0,0.4)",
        display: "flex", alignItems: "center", justifyContent: "center",
        cursor: "pointer", transition: "transform 0.1s",
        userSelect: "none",
      }}
      onMouseDown={e => (e.currentTarget.style.transform = "scale(0.9)")}
      onMouseUp={e => (e.currentTarget.style.transform = "")}
      onTouchStart={e => (e.currentTarget.style.transform = "scale(0.9)")}
      onTouchEnd={e => (e.currentTarget.style.transform = "")}
      aria-label="Exit Mini Dora"
    >
      <LogOut style={{ width: 18, height: 18, color: "#F43F5E" }} />
    </button>
  );
}
