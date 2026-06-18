import { useState, useEffect, useRef } from "react";
import { X, Send, Loader2, Check, CheckCheck, Timer, Lock, Trash2 } from "lucide-react";
import { getCurrentUser } from "../lib/auth";
import { storage } from "../lib/storage";
import { getDoraSubTheme } from "../lib/doraMode";
import {
  sendDoraMessage, subscribeToDoraMessages, markMessagesSeenBy,
  setDoraMode, ensureDoraChat, getMessageStatus, clearDoraChat,
  type DoraMessage, type ChatMode,
} from "../lib/doraChat";
import { doc, getDoc } from "firebase/firestore";
import { db } from "../lib/firebase";

interface Props { onClose: () => void }

function MessageTick({ status, isUser }: { status: "sent" | "delivered" | "seen"; isUser: boolean }) {
  if (!isUser) return null;
  const color = status === "seen" ? "#60A5FA" : "rgba(255,255,255,0.55)";
  if (status === "sent") {
    return <Check style={{ width: 12, height: 12, color, flexShrink: 0 }} />;
  }
  return <CheckCheck style={{ width: 13, height: 13, color, flexShrink: 0 }} />;
}

export default function DoraChat({ onClose }: Props) {
  const user    = getCurrentUser();
  const profile = storage.getProfile();
  const theme   = getDoraSubTheme();

  const [messages, setMessages]       = useState<DoraMessage[]>([]);
  const [input, setInput]             = useState("");
  const [sending, setSending]         = useState(false);
  const [mode, setMode]               = useState<ChatMode>("permanent");
  const [showModeMenu, setShowModeMenu]     = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [clearing, setClearing]       = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  async function handleClearChat() {
    if (!uid) return;
    setClearing(true);
    try {
      await clearDoraChat(uid, uid);
      setMessages([]);
    } catch {
      alert("Failed to clear chat. Please try again.");
    } finally {
      setClearing(false);
      setShowClearConfirm(false);
    }
  }

  const uid       = user?.uid ?? "";
  const userName  = profile?.name || user?.displayName || "Mini Dora User";
  const userEmail = user?.email ?? "";

  useEffect(() => {
    if (!uid) return;
    ensureDoraChat(uid, userName, userEmail);

    getDoc(doc(db, "dora_chats", uid)).then(snap => {
      if (snap.exists()) setMode(snap.data().mode ?? "permanent");
    }).catch(() => {});

    markMessagesSeenBy(uid, "user");
    const unsub = subscribeToDoraMessages(uid, msgs => {
      setMessages(msgs);
      markMessagesSeenBy(uid, "user");
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 80);
    });
    return () => unsub();
  }, [uid]);

  async function handleSend() {
    if (!input.trim() || sending || !uid) return;
    const content = input.trim();
    setInput("");
    setSending(true);
    try {
      await sendDoraMessage(uid, content, "user", userName, userName, userEmail);
    } finally { setSending(false); }
  }

  async function handleModeChange(newMode: ChatMode) {
    setMode(newMode);
    setShowModeMenu(false);
    await setDoraMode(uid, newMode);
  }

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 9999, background: theme.bg, display: "flex", flexDirection: "column" }}>
      <style>{`@keyframes dc-spin { to { transform: rotate(360deg); } }`}</style>

      {/* ── Clear Chat Confirmation ── */}
      {showClearConfirm && (
        <div style={{ position: "fixed", inset: 0, zIndex: 10001, background: "rgba(0,0,0,0.7)", display: "flex", alignItems: "center", justifyContent: "center", padding: "0 24px" }}>
          <div style={{ background: theme.surface, border: `1px solid ${theme.border}`, borderRadius: 24, padding: 24, width: "100%", maxWidth: 340 }}>
            <div style={{ fontSize: 40, textAlign: "center", marginBottom: 12 }}>🗑️</div>
            <p style={{ fontSize: 15, fontWeight: 700, color: theme.text, textAlign: "center", margin: "0 0 8px" }}>Clear Chat?</p>
            <p style={{ fontSize: 12, color: theme.textMuted, textAlign: "center", lineHeight: 1.55, margin: "0 0 20px" }}>
              This will permanently delete all messages for <strong>both you and admin</strong>. This cannot be undone.
            </p>
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => setShowClearConfirm(false)} style={{ flex: 1, padding: "12px 0", borderRadius: 14, border: `1px solid ${theme.border}`, background: "transparent", color: theme.textMuted, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
                Cancel
              </button>
              <button onClick={handleClearChat} disabled={clearing} style={{ flex: 1, padding: "12px 0", borderRadius: 14, border: "none", background: "#EF4444", color: "#fff", fontSize: 13, fontWeight: 700, cursor: clearing ? "default" : "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
                {clearing ? <Loader2 style={{ width: 14, height: 14, animation: "dc-spin 1s linear infinite" }} /> : <Trash2 style={{ width: 14, height: 14 }} />}
                {clearing ? "Clearing…" : "Yes, Clear"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div style={{
        padding: "16px 16px 12px",
        paddingTop: "calc(env(safe-area-inset-top, 0px) + 16px)",
        borderBottom: `1px solid ${theme.border}`,
        display: "flex", alignItems: "center", gap: 12,
        background: theme.surface, flexShrink: 0,
      }}>
        <div style={{ fontSize: 28, lineHeight: 1 }}>💌</div>
        <div style={{ flex: 1 }}>
          <p style={{ fontSize: 14, fontWeight: 700, color: theme.text, margin: 0 }}>Dora Chat</p>
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 2 }}>
            {mode === "disappearing"
              ? <><Timer style={{ width: 10, height: 10, color: "#F59E0B" }} /><span style={{ fontSize: 10, color: "#F59E0B", fontWeight: 600 }}>Disappearing</span></>
              : <><Lock style={{ width: 10, height: 10, color: theme.textMuted }} /><span style={{ fontSize: 10, color: theme.textMuted }}>Permanent</span></>
            }
          </div>
        </div>

        {/* Mode button */}
        <div style={{ position: "relative" }}>
          <button onClick={() => setShowModeMenu(v => !v)} style={{
            background: "none", border: `1px solid ${theme.border}`, cursor: "pointer",
            borderRadius: 8, padding: "4px 10px", fontSize: 11, color: theme.textMuted, fontFamily: "inherit",
          }}>
            {mode === "disappearing" ? "⏱ Mode" : "💬 Mode"}
          </button>
          {showModeMenu && (
            <div style={{ position: "absolute", right: 0, top: 36, background: theme.surface, border: `1px solid ${theme.border}`, borderRadius: 12, overflow: "hidden", zIndex: 10000, minWidth: 180, boxShadow: "0 8px 24px rgba(0,0,0,0.3)" }}>
              {([
                { value: "permanent",    label: "💬 Permanent",    desc: "Messages are saved forever" },
                { value: "disappearing", label: "⏱ Disappearing", desc: "Auto-deleted after both see" },
              ] as { value: ChatMode; label: string; desc: string }[]).map(opt => (
                <button key={opt.value} onClick={() => handleModeChange(opt.value)} style={{
                  display: "block", width: "100%", textAlign: "left", padding: "12px 14px",
                  background: mode === opt.value ? `${theme.accent}22` : "transparent",
                  border: "none", cursor: "pointer", fontFamily: "inherit",
                  borderBottom: opt.value === "permanent" ? `1px solid ${theme.border}` : "none",
                }}>
                  <p style={{ fontSize: 13, fontWeight: 600, color: theme.text, margin: 0 }}>{opt.label}</p>
                  <p style={{ fontSize: 11, color: theme.textMuted, margin: "2px 0 0" }}>{opt.desc}</p>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Clear Chat button */}
        <button onClick={() => { setShowModeMenu(false); setShowClearConfirm(true); }} title="Clear chat" style={{ background: "none", border: `1px solid ${theme.border}`, cursor: "pointer", borderRadius: 8, padding: "6px 8px", display: "flex", alignItems: "center" }}>
          <Trash2 style={{ width: 14, height: 14, color: "#EF4444" }} />
        </button>

        <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", padding: 8, borderRadius: 10 }}>
          <X style={{ width: 20, height: 20, color: theme.textMuted }} />
        </button>
      </div>

      {/* Messages */}
      <div onClick={() => setShowModeMenu(false)} style={{ flex: 1, overflow: "auto", padding: "16px 12px", display: "flex", flexDirection: "column", gap: 10 }}>
        {messages.length === 0 && (
          <div style={{ textAlign: "center", padding: "48px 20px", color: theme.textMuted }}>
            <div style={{ fontSize: 48, marginBottom: 16 }}>💌</div>
            <p style={{ fontSize: 14, fontWeight: 600, color: theme.text, margin: "0 0 6px" }}>Start a conversation</p>
            <p style={{ fontSize: 12, margin: 0, lineHeight: 1.5 }}>Send a message to your study companion.<br />They'll reply as soon as possible ♥️</p>
          </div>
        )}
        {messages.map(msg => {
          const isUser = msg.sender === "user";
          const status = getMessageStatus(msg, "user");
          return (
            <div key={msg.id} style={{ display: "flex", justifyContent: isUser ? "flex-end" : "flex-start", alignItems: "flex-end", gap: 8 }}>
              {!isUser && <div style={{ fontSize: 22, flexShrink: 0, lineHeight: 1 }}>🦆</div>}
              <div style={{
                maxWidth: "75%", padding: "10px 14px",
                borderRadius: isUser ? "18px 18px 4px 18px" : "18px 18px 18px 4px",
                background: isUser ? theme.accent : theme.surface,
                color: isUser ? theme.accentFg : theme.text,
                border: `1px solid ${isUser ? theme.accent + "88" : theme.border}`,
                boxShadow: "0 2px 8px rgba(0,0,0,0.15)",
                position: "relative",
              }}>
                {msg.disappearing && (
                  <div style={{ position: "absolute", top: -6, right: -4, background: "#F59E0B", borderRadius: "50%", width: 14, height: 14, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <Timer style={{ width: 8, height: 8, color: "#fff" }} />
                  </div>
                )}
                {!isUser && msg.senderName && (
                  <p style={{ fontSize: 9, fontWeight: 700, color: theme.textMuted, margin: "0 0 4px", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                    {msg.senderName}
                  </p>
                )}
                <p style={{ fontSize: 13, lineHeight: 1.55, margin: 0 }}>{msg.content}</p>
                <div style={{ display: "flex", alignItems: "center", justifyContent: isUser ? "flex-end" : "flex-start", gap: 4, marginTop: 4 }}>
                  {msg.sentAt && (
                    <span style={{ fontSize: 9, opacity: 0.65 }}>
                      {new Date(msg.sentAt.seconds * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  )}
                  <MessageTick status={status} isUser={isUser} />
                </div>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div style={{
        padding: "10px 12px",
        paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 10px)",
        borderTop: `1px solid ${theme.border}`,
        background: theme.surface,
        display: "flex", gap: 8, alignItems: "flex-end",
        flexShrink: 0,
      }}>
        {mode === "disappearing" && (
          <div style={{ fontSize: 14, flexShrink: 0, lineHeight: 1, alignSelf: "center" }}>⏱</div>
        )}
        <textarea
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); } }}
          placeholder={mode === "disappearing" ? "Disappearing message… ⏱" : "Type a message… ♥️"}
          rows={1}
          style={{
            flex: 1, padding: "10px 14px", borderRadius: 16, resize: "none",
            background: theme.bg, border: `1px solid ${theme.border}`,
            color: theme.text, fontSize: 14, outline: "none",
            fontFamily: "inherit", lineHeight: 1.5, minHeight: 44,
          }}
        />
        <button onClick={handleSend} disabled={!input.trim() || sending} style={{
          width: 44, height: 44, borderRadius: "50%", border: "none",
          background: input.trim() && !sending ? theme.accent : theme.border,
          color: input.trim() && !sending ? theme.accentFg : theme.textMuted,
          cursor: input.trim() && !sending ? "pointer" : "default",
          display: "flex", alignItems: "center", justifyContent: "center",
          flexShrink: 0, transition: "all 0.2s",
        }}>
          {sending
            ? <Loader2 style={{ width: 16, height: 16, animation: "dc-spin 1s linear infinite" }} />
            : <Send style={{ width: 16, height: 16 }} />
          }
        </button>
      </div>
    </div>
  );
}
