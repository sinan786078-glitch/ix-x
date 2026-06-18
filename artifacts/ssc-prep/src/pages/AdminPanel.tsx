import { useState, useEffect, useCallback, useRef } from "react";
import { useLocation } from "wouter";
import { getCurrentUser, isAdmin, signOut } from "../lib/auth";
import {
  getAllUsers, postAnnouncement, getAnnouncements,
  unpublishAnnouncement, republishAnnouncement, deleteAnnouncement,
  writeAdminAnalytics,
  type UserDoc,
} from "../lib/cloudSync";
import {
  subscribeToAllDoraChats, subscribeToDoraMessages, sendDoraMessage,
  markDoraMessagesRead, clearDoraChat,
  type DoraChatMeta, type DoraMessage,
} from "../lib/doraChat";
import { doc, getDoc } from "firebase/firestore";
import { db } from "../lib/firebase";
import {
  LogOut, Users, BarChart2, Megaphone,
  RefreshCw, ChevronDown, ChevronUp, Trophy, MessageCircle,
  Send, ArrowLeft, Loader2, Trash2,
} from "lucide-react";

type Tab = "analytics" | "users" | "announcements" | "chat";

interface TopUserEntry {
  uid:    string;
  name:   string;
  email:  string;
  photo:  string;
  streak: number;
  tests:  number;
  ai:     number;
}

interface RecentSignupEntry {
  uid:       string;
  name:      string;
  email:     string;
  photo:     string;
  createdAt: number;
}

interface AdminAnalytics {
  totalUsers:          number;
  dau:                 number;
  wau:                 number;
  mau:                 number;
  totalAI:             number;
  totalTests:          number;
  totalAchievements:   number;
  totalStudySessions?: number;
  totalRevisionSaves?: number;
  totalStreakDays?:    number;
}

interface Announcement {
  id: string;
  title?: string;
  body?: string;
  active?: boolean;
  createdAt?: { seconds?: number };
}

export default function AdminPanel() {
  const [, setLocation] = useLocation();
  const user = getCurrentUser();

  if (!isAdmin(user)) {
    return (
      <div style={{ minHeight:"100vh", background:"#09090B", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", color:"#fff", gap:12 }}>
        <span style={{ fontSize:40 }}>🔒</span>
        <p style={{ fontSize:18, fontWeight:700 }}>Access Denied</p>
        <p style={{ fontSize:13, color:"#71717A" }}>This panel is restricted.</p>
        <button onClick={() => setLocation("/")} style={{ marginTop:8, padding:"10px 24px", borderRadius:12, background:"#3F3F46", color:"#fff", border:"none", cursor:"pointer", fontSize:14 }}>← Go Home</button>
      </div>
    );
  }

  const [tab, setTab]                     = useState<Tab>("analytics");
  const [users, setUsers]                 = useState<UserDoc[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [loading, setLoading]             = useState(false);
  const [expandedUser, setExpandedUser]   = useState<string | null>(null);
  const [analytics, setAnalytics]         = useState<AdminAnalytics | null>(null);
  const [topUsers, setTopUsers]           = useState<TopUserEntry[]>([]);
  const [recentSignups, setRecentSignups] = useState<RecentSignupEntry[]>([]);

  const [annTitle, setAnnTitle] = useState("");
  const [annBody,  setAnnBody]  = useState("");
  const [annSent,  setAnnSent]  = useState(false);

  // Announcement action state
  const [annActionLoading, setAnnActionLoading] = useState<string | null>(null);
  const [annDeleteConfirm, setAnnDeleteConfirm] = useState<string | null>(null);

  async function handleUnpublish(id: string) {
    setAnnActionLoading(id);
    try {
      await unpublishAnnouncement(id);
      setAnnouncements(prev => prev.map(a => a.id === id ? { ...a, active: false } : a));
    } finally { setAnnActionLoading(null); }
  }
  async function handleRepublish(id: string) {
    setAnnActionLoading(id);
    try {
      await republishAnnouncement(id);
      setAnnouncements(prev => prev.map(a => a.id === id ? { ...a, active: true } : a));
    } finally { setAnnActionLoading(null); }
  }
  async function handleDeleteAnnouncement(id: string) {
    setAnnActionLoading(id);
    try {
      await deleteAnnouncement(id);
      setAnnouncements(prev => prev.filter(a => a.id !== id));
    } finally { setAnnActionLoading(null); setAnnDeleteConfirm(null); }
  }

  // Chat tab state
  const [doraChats, setDoraChats]             = useState<DoraChatMeta[]>([]);
  const [selectedChat, setSelectedChat]       = useState<DoraChatMeta | null>(null);
  const [chatMessages, setChatMessages]       = useState<DoraMessage[]>([]);
  const [chatInput, setChatInput]             = useState("");
  const [chatSending, setChatSending]         = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [clearingChat, setClearingChat]       = useState(false);
  const chatBottomRef = useRef<HTMLDivElement>(null);

  async function handleAdminClearChat() {
    if (!selectedChat || !user) return;
    setClearingChat(true);
    try {
      await clearDoraChat(selectedChat.uid, user.uid);
      setChatMessages([]);
    } catch {
      alert("Failed to clear chat. Please try again.");
    } finally {
      setClearingChat(false);
      setShowClearConfirm(false);
    }
  }

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [u, a] = await Promise.all([getAllUsers(), getAnnouncements()]);
      const typedUsers = u as UserDoc[];
      setUsers(typedUsers);
      setAnnouncements(a as Announcement[]);

      if (typedUsers.length > 0) {
        await writeAdminAnalytics(user!.uid, typedUsers);
      }

      try {
        const analyticsSnap = await getDoc(doc(db, "adminData", "analytics"));
        if (analyticsSnap.exists()) setAnalytics(analyticsSnap.data() as AdminAnalytics);
        const summarySnap = await getDoc(doc(db, "adminData", "usersSummary"));
        if (summarySnap.exists()) {
          setTopUsers((summarySnap.data().topUsers ?? []) as TopUserEntry[]);
          setRecentSignups((summarySnap.data().recentSignups ?? []) as RecentSignupEntry[]);
        }
      } catch {}
    } finally { setLoading(false); }
  }, [user]);

  useEffect(() => { refresh(); }, [refresh]);

  // Subscribe to all Dora chats in real-time
  useEffect(() => {
    const unsub = subscribeToAllDoraChats(setDoraChats);
    return () => unsub();
  }, []);

  // Subscribe to messages when a chat is selected
  useEffect(() => {
    if (!selectedChat) { setChatMessages([]); return; }
    markDoraMessagesRead(selectedChat.uid, "admin");
    const unsub = subscribeToDoraMessages(selectedChat.uid, msgs => {
      setChatMessages(msgs);
      setTimeout(() => chatBottomRef.current?.scrollIntoView({ behavior: "smooth" }), 80);
    });
    return () => unsub();
  }, [selectedChat?.uid]);

  async function handlePostAnnouncement() {
    if (!annTitle.trim() || !annBody.trim()) return;
    await postAnnouncement(annTitle.trim(), annBody.trim(), user!.email!);
    setAnnTitle(""); setAnnBody(""); setAnnSent(true);
    setTimeout(() => setAnnSent(false), 2500);
    refresh();
  }

  async function handleAdminReply() {
    if (!chatInput.trim() || chatSending || !selectedChat) return;
    const content = chatInput.trim();
    setChatInput("");
    setChatSending(true);
    try {
      await sendDoraMessage(
        selectedChat.uid, content, "admin",
        "Admin 🦆", selectedChat.userName, selectedChat.userEmail
      );
      await markDoraMessagesRead(selectedChat.uid, "admin");
    } finally { setChatSending(false); }
  }

  const now        = Date.now() / 1000;
  const totalUsers = analytics?.totalUsers  ?? users.length;
  const dau        = analytics?.dau         ?? users.filter(u => (u.profile?.lastLogin?.seconds ?? 0) > now - 86400).length;
  const wau        = analytics?.wau         ?? users.filter(u => (u.profile?.lastLogin?.seconds ?? 0) > now - 604800).length;
  const mau        = analytics?.mau         ?? users.filter(u => (u.profile?.lastLogin?.seconds ?? 0) > now - 2592000).length;
  const totalAI    = analytics?.totalAI     ?? users.reduce((s, u) => s + (u.tortoiseAI?.usageCount ?? 0), 0);
  const totalTests = analytics?.totalTests  ?? users.reduce((s, u) => s + (u.progress?.testHistory?.length ?? 0), 0);
  const totalAchs  = analytics?.totalAchievements ?? users.reduce((s, u) => s + (u.progress?.achievements?.length ?? 0), 0);
  const totalStudySessions = analytics?.totalStudySessions ?? users.reduce((s, u) => s + (u.progress?.scores?.length ?? 0), 0);
  const totalRevisionSaves = analytics?.totalRevisionSaves ?? users.reduce((s, u) => s + ((u.progress?.revisionLog as unknown[])?.length ?? 0), 0);
  const totalStreakDays    = analytics?.totalStreakDays    ?? users.reduce((s, u) => s + (u.progress?.streaks?.currentStreak ?? 0), 0);
  const totalUnreadChats   = doraChats.reduce((s, c) => s + (c.unreadAdmin ?? 0), 0);

  const displayTopUsers: TopUserEntry[] = topUsers.length > 0
    ? topUsers
    : [...users]
        .sort((a, b) => {
          const aScore = (a.progress?.streaks?.currentStreak ?? 0) + (a.progress?.testHistory?.length ?? 0) * 2;
          const bScore = (b.progress?.streaks?.currentStreak ?? 0) + (b.progress?.testHistory?.length ?? 0) * 2;
          return bScore - aScore;
        })
        .slice(0, 10)
        .map(u => ({ uid: u.id, name: u.profile?.name ?? "Unknown", email: u.profile?.email ?? "", photo: u.profile?.photoURL ?? "", streak: u.progress?.streaks?.currentStreak ?? 0, tests: u.progress?.testHistory?.length ?? 0, ai: u.tortoiseAI?.usageCount ?? 0 }));

  const glassCard: React.CSSProperties = {
    background: "rgba(255,255,255,0.04)",
    border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: 20, padding: "20px",
  };

  const TABS: { id: Tab; icon: React.ReactNode; label: string; badge?: number }[] = [
    { id: "analytics",     icon: <BarChart2 className="w-4 h-4" />,       label: "Analytics" },
    { id: "users",         icon: <Users className="w-4 h-4" />,           label: "Users" },
    { id: "announcements", icon: <Megaphone className="w-4 h-4" />,       label: "Announce" },
    { id: "chat",          icon: <MessageCircle className="w-4 h-4" />,   label: "Dora Chat", badge: totalUnreadChats },
  ];

  return (
    <div style={{ minHeight:"100vh", background:"#09090B", color:"#fff" }}>
      <style>{`@keyframes adm-spin { to { transform:rotate(360deg); } }`}</style>

      {/* Header */}
      <div style={{ padding:"20px 20px 0", borderBottom:"1px solid rgba(255,255,255,0.08)", paddingBottom:16 }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:4 }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <div style={{ width:36, height:36, borderRadius:10, background:"linear-gradient(135deg,#6366F1,#8B5CF6)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:16, fontWeight:900 }}>IX</div>
            <div>
              <div style={{ fontSize:16, fontWeight:800, letterSpacing:"-0.02em" }}>ix:x Admin</div>
              <div style={{ fontSize:11, color:"#71717A" }}>👑 Administrator</div>
            </div>
          </div>
          <div style={{ display:"flex", gap:8 }}>
            <button onClick={refresh} style={{ width:36, height:36, borderRadius:10, background:"rgba(255,255,255,0.06)", border:"1px solid rgba(255,255,255,0.1)", display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", color:"#A1A1AA" }}>
              <RefreshCw className={`w-4 h-4${loading ? " animate-spin" : ""}`} />
            </button>
            <button onClick={async () => { await signOut(); setLocation("/"); }} style={{ width:36, height:36, borderRadius:10, background:"rgba(239,68,68,0.12)", border:"1px solid rgba(239,68,68,0.25)", display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", color:"#EF4444" }}>
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div style={{ display:"flex", gap:4, marginTop:16, overflowX:"auto" }}>
          {TABS.map(t => (
            <button key={t.id} onClick={() => { setTab(t.id); setSelectedChat(null); }}
              style={{
                padding:"8px 14px", borderRadius:10, fontSize:12, fontWeight:600,
                display:"flex", alignItems:"center", gap:6, whiteSpace:"nowrap", position:"relative",
                background: tab === t.id ? "rgba(99,102,241,0.2)" : "transparent",
                border: `1px solid ${tab === t.id ? "rgba(99,102,241,0.5)" : "transparent"}`,
                color: tab === t.id ? "#A5B4FC" : "#71717A",
                cursor:"pointer",
              }}>
              {t.icon}{t.label}
              {(t.badge ?? 0) > 0 && (
                <span style={{ background:"#EF4444", color:"#fff", borderRadius:8, fontSize:9, fontWeight:800, padding:"1px 5px", marginLeft:2 }}>
                  {t.badge}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      <div style={{ padding:"20px", paddingBottom:40 }}>

        {/* ── Analytics ─────────────────────────────────────────────────────── */}
        {tab === "analytics" && (
          <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
              {[
                { label:"Total Users",       value:totalUsers,         emoji:"👤" },
                { label:"Today Active",      value:dau,                emoji:"🔥" },
                { label:"Weekly Active",     value:wau,                emoji:"📅" },
                { label:"Monthly Active",    value:mau,                emoji:"📊" },
                { label:"AI Sessions",       value:totalAI,            emoji:"🐢" },
                { label:"Tests Taken",       value:totalTests,         emoji:"📝" },
                { label:"Achievements",      value:totalAchs,          emoji:"🏆" },
                { label:"Study Sessions",    value:totalStudySessions, emoji:"📚" },
                { label:"Revision Saves",    value:totalRevisionSaves, emoji:"📒" },
                { label:"Streak Days (sum)", value:totalStreakDays,    emoji:"🔥" },
              ].map(stat => (
                <div key={stat.label} style={{ ...glassCard, textAlign:"center" }}>
                  <div style={{ fontSize:22, marginBottom:4 }}>{stat.emoji}</div>
                  <div style={{ fontSize:28, fontWeight:800, letterSpacing:"-0.04em", color:"#A5B4FC" }}>{stat.value}</div>
                  <div style={{ fontSize:11, color:"#71717A", marginTop:2 }}>{stat.label}</div>
                </div>
              ))}
            </div>

            {displayTopUsers.length > 0 && (
              <div style={glassCard}>
                <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:14 }}>
                  <Trophy style={{ width:16, height:16, color:"#F59E0B" }} />
                  <p style={{ fontSize:13, fontWeight:700, color:"#fff" }}>Top Users</p>
                </div>
                {displayTopUsers.slice(0, 5).map((u, i) => (
                  <div key={u.uid} style={{ display:"flex", alignItems:"center", gap:10, paddingBottom:10, marginBottom:10, borderBottom: i < 4 ? "1px solid rgba(255,255,255,0.06)" : "none" }}>
                    <div style={{ width:20, fontSize:12, fontWeight:800, color: i === 0 ? "#F59E0B" : i === 1 ? "#94A3B8" : i === 2 ? "#CD7F32" : "#52525B" }}>#{i+1}</div>
                    {u.photo
                      ? <img src={u.photo} alt="" style={{ width:28, height:28, borderRadius:"50%", objectFit:"cover" }} />
                      : <div style={{ width:28, height:28, borderRadius:"50%", background:"rgba(99,102,241,0.3)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:12 }}>👤</div>
                    }
                    <div style={{ flex:1, minWidth:0 }}>
                      <p style={{ fontSize:12, fontWeight:600, color:"#fff", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{u.name}</p>
                      <p style={{ fontSize:10, color:"#52525B" }}>{u.streak}d streak · {u.tests} tests</p>
                    </div>
                    <div style={{ fontSize:10, color:"#6366F1", fontWeight:700 }}>🐢 {u.ai}</div>
                  </div>
                ))}
              </div>
            )}

            {recentSignups.length > 0 && (
              <div style={glassCard}>
                <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:14 }}>
                  <Users style={{ width:16, height:16, color:"#10B981" }} />
                  <p style={{ fontSize:13, fontWeight:700, color:"#fff" }}>Recent Signups</p>
                </div>
                {recentSignups.slice(0, 5).map((u, i) => (
                  <div key={u.uid} style={{ display:"flex", alignItems:"center", gap:10, paddingBottom:10, marginBottom:10, borderBottom: i < 4 ? "1px solid rgba(255,255,255,0.06)" : "none" }}>
                    {u.photo
                      ? <img src={u.photo} alt="" style={{ width:28, height:28, borderRadius:"50%", objectFit:"cover" }} />
                      : <div style={{ width:28, height:28, borderRadius:"50%", background:"rgba(16,185,129,0.2)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:12 }}>👤</div>
                    }
                    <div style={{ flex:1, minWidth:0 }}>
                      <p style={{ fontSize:12, fontWeight:600, color:"#fff", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{u.name}</p>
                      <p style={{ fontSize:10, color:"#52525B" }}>{u.email || u.uid.slice(0, 16)}</p>
                    </div>
                    <div style={{ fontSize:10, color:"#71717A" }}>
                      {u.createdAt ? new Date(u.createdAt * 1000).toLocaleDateString() : "–"}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── Users ─────────────────────────────────────────────────────────── */}
        {tab === "users" && (
          <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
            <p style={{ fontSize:12, color:"#52525B", marginBottom:4 }}>{totalUsers} registered users</p>
            {users.map(u => (
              <div key={u.id} style={glassCard}>
                <div style={{ display:"flex", alignItems:"center", gap:12, cursor:"pointer" }}
                  onClick={() => setExpandedUser(expandedUser === u.id ? null : u.id)}>
                  {u.profile?.photoURL
                    ? <img src={u.profile.photoURL} alt="" style={{ width:36, height:36, borderRadius:"50%", objectFit:"cover" }} />
                    : <div style={{ width:36, height:36, borderRadius:"50%", background:"rgba(99,102,241,0.3)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:16 }}>👤</div>
                  }
                  <div style={{ flex:1, minWidth:0 }}>
                    <p style={{ fontSize:14, fontWeight:600, color:"#fff", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{u.profile?.name ?? "Unknown"}</p>
                    <p style={{ fontSize:11, color:"#71717A", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{u.profile?.email ?? u.id}</p>
                  </div>
                  {expandedUser === u.id
                    ? <ChevronUp className="w-4 h-4" style={{ color:"#52525B", flexShrink:0 }} />
                    : <ChevronDown className="w-4 h-4" style={{ color:"#52525B", flexShrink:0 }} />
                  }
                </div>
                {expandedUser === u.id && (
                  <div style={{ marginTop:16, paddingTop:16, borderTop:"1px solid rgba(255,255,255,0.06)", display:"flex", flexDirection:"column", gap:8 }}>
                    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8 }}>
                      {[
                        { label:"Streak",         value:`${u.progress?.streaks?.currentStreak ?? 0}d` },
                        { label:"Best Streak",     value:`${u.progress?.streaks?.longestStreak ?? 0}d` },
                        { label:"Achievements",    value:u.progress?.achievements?.length ?? 0 },
                        { label:"Tests",           value:u.progress?.testHistory?.length ?? 0 },
                        { label:"AI Sessions",     value:u.tortoiseAI?.usageCount ?? 0 },
                        { label:"Revision Saves",  value:(u.progress?.revisionLog as unknown[])?.length ?? 0 },
                        { label:"Scores Saved",    value:u.progress?.scores?.length ?? 0 },
                        { label:"Last Login",      value: u.profile?.lastLogin?.seconds ? new Date(u.profile.lastLogin.seconds * 1000).toLocaleDateString() : "–" },
                      ].map(item => (
                        <div key={item.label} style={{ background:"rgba(255,255,255,0.03)", borderRadius:10, padding:"10px 12px" }}>
                          <div style={{ fontSize:11, color:"#52525B" }}>{item.label}</div>
                          <div style={{ fontSize:15, fontWeight:700, color:"#E4E4E7", marginTop:2 }}>{item.value}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* ── Announcements ─────────────────────────────────────────────────── */}
        {tab === "announcements" && (
          <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
            <div style={glassCard}>
              <p style={{ fontSize:13, fontWeight:700, color:"#fff", marginBottom:14 }}>📢 New Announcement</p>
              <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
                <input value={annTitle} onChange={e => setAnnTitle(e.target.value)} placeholder="Title"
                  style={{ background:"rgba(255,255,255,0.05)", border:"1px solid rgba(255,255,255,0.1)", borderRadius:10, padding:"10px 14px", color:"#fff", fontSize:13, outline:"none" }} />
                <textarea value={annBody} onChange={e => setAnnBody(e.target.value)} placeholder="Message body…" rows={4}
                  style={{ background:"rgba(255,255,255,0.05)", border:"1px solid rgba(255,255,255,0.1)", borderRadius:10, padding:"10px 14px", color:"#fff", fontSize:13, outline:"none", resize:"vertical" }} />
                <button onClick={handlePostAnnouncement}
                  style={{ padding:"12px", borderRadius:12, background: annSent ? "#10B981" : "linear-gradient(135deg,#6366F1,#8B5CF6)", color:"#fff", border:"none", fontSize:14, fontWeight:700, cursor:"pointer" }}>
                  {annSent ? "✓ Posted!" : "Post to All Users"}
                </button>
              </div>
            </div>
            <p style={{ fontSize:12, color:"#52525B" }}>Recent announcements ({announcements.length})</p>

            {/* Delete confirmation overlay */}
            {annDeleteConfirm && (
              <div style={{ position:"fixed", inset:0, zIndex:9999, background:"rgba(0,0,0,0.75)", display:"flex", alignItems:"center", justifyContent:"center", padding:"0 24px" }}>
                <div style={{ background:"#18181B", border:"1px solid rgba(255,255,255,0.1)", borderRadius:24, padding:24, width:"100%", maxWidth:340 }}>
                  <div style={{ fontSize:36, textAlign:"center", marginBottom:12 }}>🗑️</div>
                  <p style={{ fontSize:15, fontWeight:700, color:"#fff", textAlign:"center", margin:"0 0 8px" }}>Delete Announcement?</p>
                  <p style={{ fontSize:12, color:"#71717A", textAlign:"center", lineHeight:1.55, margin:"0 0 20px" }}>
                    This is permanent and cannot be undone. The announcement will be removed for all users.
                  </p>
                  <div style={{ display:"flex", gap:10 }}>
                    <button onClick={() => setAnnDeleteConfirm(null)} style={{ flex:1, padding:"11px 0", borderRadius:14, border:"1px solid rgba(255,255,255,0.1)", background:"transparent", color:"#A1A1AA", fontSize:13, fontWeight:600, cursor:"pointer", fontFamily:"inherit" }}>
                      Cancel
                    </button>
                    <button onClick={() => handleDeleteAnnouncement(annDeleteConfirm)} disabled={!!annActionLoading} style={{ flex:1, padding:"11px 0", borderRadius:14, border:"none", background:"#EF4444", color:"#fff", fontSize:13, fontWeight:700, cursor:annActionLoading ? "default" : "pointer", fontFamily:"inherit", display:"flex", alignItems:"center", justifyContent:"center", gap:6 }}>
                      {annActionLoading === annDeleteConfirm ? <Loader2 style={{ width:14, height:14, animation:"adm-spin 1s linear infinite" }} /> : <Trash2 style={{ width:14, height:14 }} />}
                      {annActionLoading === annDeleteConfirm ? "Deleting…" : "Yes, Delete"}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {announcements.map(a => (
              <div key={a.id} style={glassCard}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:8, marginBottom:8 }}>
                  <div style={{ flex:1 }}>
                    <p style={{ fontSize:14, fontWeight:700, color:"#fff" }}>{a.title}</p>
                    <p style={{ fontSize:12, color:"#A1A1AA", marginTop:4, lineHeight:1.5 }}>{a.body}</p>
                  </div>
                  <span style={{ fontSize:10, fontWeight:700, flexShrink:0, borderRadius:6, padding:"2px 8px", ...(a.active ? { color:"#10B981", background:"rgba(16,185,129,0.15)", border:"1px solid rgba(16,185,129,0.3)" } : { color:"#71717A", background:"rgba(113,113,122,0.15)", border:"1px solid rgba(113,113,122,0.3)" }) }}>
                    {a.active ? "LIVE" : "HIDDEN"}
                  </span>
                </div>
                {a.createdAt?.seconds && (
                  <p style={{ fontSize:10, color:"#52525B", marginBottom:10 }}>{new Date(a.createdAt.seconds * 1000).toLocaleString()}</p>
                )}
                <div style={{ display:"flex", gap:8 }}>
                  {a.active ? (
                    <button onClick={() => handleUnpublish(a.id)} disabled={annActionLoading === a.id} style={{ flex:1, padding:"8px 0", borderRadius:10, border:"1px solid rgba(245,158,11,0.3)", background:"rgba(245,158,11,0.08)", color:"#F59E0B", fontSize:12, fontWeight:600, cursor:annActionLoading === a.id ? "default" : "pointer", fontFamily:"inherit", display:"flex", alignItems:"center", justifyContent:"center", gap:5 }}>
                      {annActionLoading === a.id ? <Loader2 style={{ width:12, height:12, animation:"adm-spin 1s linear infinite" }} /> : "⏸"}
                      Unpublish
                    </button>
                  ) : (
                    <button onClick={() => handleRepublish(a.id)} disabled={annActionLoading === a.id} style={{ flex:1, padding:"8px 0", borderRadius:10, border:"1px solid rgba(16,185,129,0.3)", background:"rgba(16,185,129,0.08)", color:"#10B981", fontSize:12, fontWeight:600, cursor:annActionLoading === a.id ? "default" : "pointer", fontFamily:"inherit", display:"flex", alignItems:"center", justifyContent:"center", gap:5 }}>
                      {annActionLoading === a.id ? <Loader2 style={{ width:12, height:12, animation:"adm-spin 1s linear infinite" }} /> : "▶"}
                      Republish
                    </button>
                  )}
                  <button onClick={() => setAnnDeleteConfirm(a.id)} disabled={!!annActionLoading} style={{ padding:"8px 14px", borderRadius:10, border:"1px solid rgba(239,68,68,0.3)", background:"rgba(239,68,68,0.08)", color:"#EF4444", fontSize:12, fontWeight:600, cursor:annActionLoading ? "default" : "pointer", fontFamily:"inherit", display:"flex", alignItems:"center", gap:5 }}>
                    <Trash2 style={{ width:12, height:12 }} /> Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ── Dora Chat ─────────────────────────────────────────────────────── */}
        {tab === "chat" && !selectedChat && (
          <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
            <p style={{ fontSize:12, color:"#52525B", marginBottom:4 }}>
              {doraChats.length} active Dora chat{doraChats.length !== 1 ? "s" : ""}
              {totalUnreadChats > 0 && <span style={{ marginLeft:8, color:"#EF4444", fontWeight:700 }}>· {totalUnreadChats} unread</span>}
            </p>
            {doraChats.length === 0 && (
              <div style={{ ...glassCard, textAlign:"center", padding:"40px 20px" }}>
                <div style={{ fontSize:40, marginBottom:12 }}>💌</div>
                <p style={{ fontSize:14, color:"#fff", fontWeight:600 }}>No chats yet</p>
                <p style={{ fontSize:12, color:"#71717A", marginTop:6 }}>Mini Dora users can message you by holding the 💌 button.</p>
              </div>
            )}
            {doraChats.map(chat => (
              <button key={chat.uid} onClick={() => setSelectedChat(chat)}
                style={{ ...glassCard, display:"flex", alignItems:"center", gap:12, cursor:"pointer", textAlign:"left", width:"100%", padding:"16px" }}>
                <div style={{ width:40, height:40, borderRadius:"50%", background:"linear-gradient(135deg,#B388FF44,#D6BCFA22)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:20, flexShrink:0 }}>
                  🦆
                </div>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                    <p style={{ fontSize:14, fontWeight:700, color:"#fff", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{chat.userName}</p>
                    {(chat.unreadAdmin ?? 0) > 0 && (
                      <span style={{ background:"#EF4444", color:"#fff", borderRadius:8, fontSize:9, fontWeight:800, padding:"1px 6px", flexShrink:0 }}>
                        {chat.unreadAdmin}
                      </span>
                    )}
                  </div>
                  <p style={{ fontSize:11, color:"#71717A", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>
                    {chat.latestMessage || "No messages yet"}
                  </p>
                  {chat.latestAt && (
                    <p style={{ fontSize:10, color:"#3F3F46", marginTop:2 }}>
                      {new Date(chat.latestAt.seconds * 1000).toLocaleString()}
                    </p>
                  )}
                </div>
                <MessageCircle style={{ width:16, height:16, color:"#B388FF", flexShrink:0 }} />
              </button>
            ))}
          </div>
        )}

        {/* ── Dora Chat — Individual ─────────────────────────────────────────── */}
        {tab === "chat" && selectedChat && (
          <div style={{ display:"flex", flexDirection:"column", height:"calc(100vh - 180px)" }}>

            {/* Clear Chat Confirmation */}
            {showClearConfirm && (
              <div style={{ position:"fixed", inset:0, zIndex:9999, background:"rgba(0,0,0,0.75)", display:"flex", alignItems:"center", justifyContent:"center", padding:"0 24px" }}>
                <div style={{ background:"#18181B", border:"1px solid rgba(255,255,255,0.1)", borderRadius:24, padding:24, width:"100%", maxWidth:340 }}>
                  <div style={{ fontSize:36, textAlign:"center", marginBottom:12 }}>🗑️</div>
                  <p style={{ fontSize:15, fontWeight:700, color:"#fff", textAlign:"center", margin:"0 0 8px" }}>Clear Chat?</p>
                  <p style={{ fontSize:12, color:"#71717A", textAlign:"center", lineHeight:1.55, margin:"0 0 20px" }}>
                    This will permanently delete all messages for <strong style={{ color:"#fff" }}>{selectedChat.userName}</strong> and the admin. An audit log will be created.
                  </p>
                  <div style={{ display:"flex", gap:10 }}>
                    <button onClick={() => setShowClearConfirm(false)} style={{ flex:1, padding:"11px 0", borderRadius:14, border:"1px solid rgba(255,255,255,0.1)", background:"transparent", color:"#A1A1AA", fontSize:13, fontWeight:600, cursor:"pointer", fontFamily:"inherit" }}>
                      Cancel
                    </button>
                    <button onClick={handleAdminClearChat} disabled={clearingChat} style={{ flex:1, padding:"11px 0", borderRadius:14, border:"none", background:"#EF4444", color:"#fff", fontSize:13, fontWeight:700, cursor:clearingChat ? "default" : "pointer", fontFamily:"inherit", display:"flex", alignItems:"center", justifyContent:"center", gap:6 }}>
                      {clearingChat ? <Loader2 style={{ width:14, height:14, animation:"adm-spin 1s linear infinite" }} /> : <Trash2 style={{ width:14, height:14 }} />}
                      {clearingChat ? "Clearing…" : "Yes, Clear All"}
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:14 }}>
              <button onClick={() => { setSelectedChat(null); setShowClearConfirm(false); }} style={{ background:"none", border:"none", cursor:"pointer", color:"#A1A1AA", padding:"4px 8px 4px 0", display:"flex", alignItems:"center", gap:6, fontSize:13 }}>
                <ArrowLeft style={{ width:16, height:16 }} /> Back
              </button>
              <div style={{ fontSize:20 }}>🦆</div>
              <div style={{ flex:1 }}>
                <p style={{ fontSize:14, fontWeight:700, color:"#fff", margin:0 }}>{selectedChat.userName}</p>
                <p style={{ fontSize:11, color:"#71717A", margin:0 }}>{selectedChat.userEmail || selectedChat.uid}</p>
              </div>
              <button onClick={() => setShowClearConfirm(true)} title="Clear chat" style={{ background:"rgba(239,68,68,0.1)", border:"1px solid rgba(239,68,68,0.3)", borderRadius:10, padding:"6px 10px", cursor:"pointer", display:"flex", alignItems:"center", gap:5, color:"#EF4444", fontSize:11, fontWeight:600, fontFamily:"inherit" }}>
                <Trash2 style={{ width:13, height:13 }} /> Clear
              </button>
            </div>

            <div style={{ flex:1, overflow:"auto", display:"flex", flexDirection:"column", gap:10, paddingBottom:8 }}>
              {chatMessages.length === 0 && (
                <div style={{ textAlign:"center", padding:"32px 16px", color:"#71717A" }}>
                  <div style={{ fontSize:32, marginBottom:8 }}>💌</div>
                  <p style={{ fontSize:13 }}>No messages yet</p>
                </div>
              )}
              {chatMessages.map(msg => {
                const isAdmin_ = msg.sender === "admin";
                return (
                  <div key={msg.id} style={{ display:"flex", justifyContent: isAdmin_ ? "flex-end" : "flex-start", gap:8, alignItems:"flex-end" }}>
                    {!isAdmin_ && <div style={{ fontSize:18, flexShrink:0, lineHeight:1 }}>🦆</div>}
                    <div style={{
                      maxWidth:"72%", padding:"10px 14px",
                      borderRadius: isAdmin_ ? "16px 16px 4px 16px" : "16px 16px 16px 4px",
                      background: isAdmin_ ? "#6366F1" : "rgba(255,255,255,0.07)",
                      color: "#fff", border: `1px solid ${isAdmin_ ? "#6366F188" : "rgba(255,255,255,0.1)"}`,
                    }}>
                      {!isAdmin_ && msg.senderName && (
                        <p style={{ fontSize:9, color:"#B388FF", margin:"0 0 3px", fontWeight:700, textTransform:"uppercase", letterSpacing:"0.05em" }}>{msg.senderName}</p>
                      )}
                      <p style={{ fontSize:13, lineHeight:1.5, margin:0 }}>{msg.content}</p>
                      {msg.sentAt && (
                        <p style={{ fontSize:9, opacity:0.6, margin:"3px 0 0", textAlign: isAdmin_ ? "right" : "left" }}>
                          {new Date(msg.sentAt.seconds * 1000).toLocaleTimeString([], { hour:"2-digit", minute:"2-digit" })}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
              <div ref={chatBottomRef} />
            </div>

            <div style={{ display:"flex", gap:8, alignItems:"flex-end", borderTop:"1px solid rgba(255,255,255,0.08)", paddingTop:12 }}>
              <textarea
                value={chatInput}
                onChange={e => setChatInput(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleAdminReply(); } }}
                placeholder="Reply as admin…"
                rows={1}
                style={{ flex:1, padding:"10px 14px", borderRadius:14, resize:"none", background:"rgba(255,255,255,0.06)", border:"1px solid rgba(255,255,255,0.1)", color:"#fff", fontSize:13, outline:"none", fontFamily:"inherit", lineHeight:1.5 }}
              />
              <button onClick={handleAdminReply} disabled={!chatInput.trim() || chatSending}
                style={{ width:40, height:40, borderRadius:"50%", border:"none", background: chatInput.trim() ? "#6366F1" : "rgba(255,255,255,0.1)", color:"#fff", cursor: chatInput.trim() ? "pointer" : "default", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                {chatSending
                  ? <Loader2 style={{ width:15, height:15, animation:"adm-spin 1s linear infinite" }} />
                  : <Send style={{ width:15, height:15 }} />
                }
              </button>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
