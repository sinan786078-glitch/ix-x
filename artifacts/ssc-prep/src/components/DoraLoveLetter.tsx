import { useState, useEffect, useRef } from "react";
import { getDoraRandomMessage } from "../lib/doraMode";
import DoraChat from "./DoraChat";

export default function DoraLoveLetter() {
  const [message, setMessage]   = useState<string | null>(null);
  const [visible, setVisible]   = useState(false);
  const [msgTimeout, setMsgTimeout] = useState<ReturnType<typeof setTimeout> | null>(null);
  const [chatOpen, setChatOpen] = useState(false);

  const pressStartRef    = useRef<number>(0);
  const longPressRef     = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longFiredRef     = useRef(false);

  function handleTap() {
    if (msgTimeout) clearTimeout(msgTimeout);
    const msg = getDoraRandomMessage();
    setMessage(msg);
    setVisible(true);
    const id = setTimeout(() => setVisible(false), 3200);
    setMsgTimeout(id);
  }

  function startPress() {
    longFiredRef.current  = false;
    pressStartRef.current = Date.now();
    longPressRef.current  = setTimeout(() => {
      longFiredRef.current = true;
      setChatOpen(true);
    }, 600);
  }

  function endPress() {
    if (longPressRef.current) clearTimeout(longPressRef.current);
    if (!longFiredRef.current) handleTap();
  }

  useEffect(() => {
    return () => {
      if (msgTimeout)         clearTimeout(msgTimeout);
      if (longPressRef.current) clearTimeout(longPressRef.current);
    };
  }, [msgTimeout]);

  if (chatOpen) {
    return <DoraChat onClose={() => setChatOpen(false)} />;
  }

  return (
    <>
      <style>{`
        @keyframes dora-letter-float {
          0%, 100% { transform: translateY(0px); }
          50%       { transform: translateY(-6px); }
        }
        @keyframes dora-msg-in {
          from { opacity:0; transform:translateY(8px) scale(0.95); }
          to   { opacity:1; transform:translateY(0)   scale(1); }
        }
        @keyframes dora-msg-out {
          from { opacity:1; transform:translateY(0)   scale(1); }
          to   { opacity:0; transform:translateY(-8px) scale(0.95); }
        }
      `}</style>

      {message && (
        <div
          key={message + String(visible)}
          style={{
            position: "fixed", bottom: 234, right: 76,
            maxWidth: 210,
            background: "rgba(26,19,40,0.96)",
            backdropFilter: "blur(16px)",
            border: "1px solid #B388FF44",
            borderRadius: 16, padding: "12px 14px",
            zIndex: 49,
            boxShadow: "0 4px 24px rgba(179,136,255,0.25)",
            animation: visible ? "dora-msg-in 0.3s ease both" : "dora-msg-out 0.3s ease both",
            pointerEvents: "none",
          }}
        >
          <p style={{ fontSize: 13, color: "#EDE9FF", lineHeight: 1.5, margin: "0 0 4px" }}>{message}</p>
          <p style={{ fontSize: 9, color: "#6B7280", margin: 0 }}>Hold 💌 to chat ♥️</p>
          <div style={{
            position: "absolute", bottom: -7, right: 20,
            width: 13, height: 13,
            background: "rgba(26,19,40,0.96)", border: "1px solid #B388FF44",
            borderTop: "none", borderLeft: "none",
            transform: "rotate(45deg)", borderRadius: "0 0 3px 0",
          }} />
        </div>
      )}

      <button
        onMouseDown={startPress}
        onMouseUp={endPress}
        onMouseLeave={() => { if (longPressRef.current) clearTimeout(longPressRef.current); }}
        onTouchStart={e => { e.preventDefault(); startPress(); }}
        onTouchEnd={e => { e.preventDefault(); endPress(); }}
        onContextMenu={e => e.preventDefault()}
        className="fixed z-50"
        style={{
          bottom: 168, right: 16,
          width: 52, height: 52, borderRadius: "50%",
          border: "1px solid #B388FF44",
          background: "rgba(179,136,255,0.15)",
          backdropFilter: "blur(16px)",
          boxShadow: "0 0 20px rgba(179,136,255,0.35), 0 4px 16px rgba(0,0,0,0.4)",
          fontSize: 22,
          display: "flex", alignItems: "center", justifyContent: "center",
          cursor: "pointer",
          animation: "dora-letter-float 3s ease-in-out infinite",
          userSelect: "none", WebkitUserSelect: "none",
        } as React.CSSProperties}
        aria-label="Mini Dora Message (hold to open chat)"
      >
        💌
      </button>
    </>
  );
}
