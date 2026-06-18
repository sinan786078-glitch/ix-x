import {
  collection, doc, addDoc, query, orderBy, limit,
  onSnapshot, serverTimestamp, updateDoc, getDocs,
  setDoc, getDoc, increment, deleteDoc, type Unsubscribe,
} from "firebase/firestore";
import { db } from "./firebase";

export async function clearDoraChat(uid: string, clearedBy: string): Promise<void> {
  try {
    const messagesRef = collection(db, "dora_chats", uid, "messages");
    const q           = query(messagesRef, orderBy("sentAt", "asc"), limit(500));
    const snap        = await getDocs(q);

    await Promise.all(snap.docs.map(d => deleteDoc(d.ref)));

    await updateDoc(doc(db, "dora_chats", uid), {
      latestMessage: "",
      unreadAdmin:   0,
      unreadUser:    0,
    });

    await setDoc(doc(db, "chatClearLogs", `${uid}_${Date.now()}`), {
      chatUid:       uid,
      clearedBy,
      clearedAt:     serverTimestamp(),
      messagesDeleted: snap.size,
    });
  } catch (err) {
    console.error("clearDoraChat failed:", err);
    throw err;
  }
}

export type ChatMode = "permanent" | "disappearing";

export type MessageStatus = "sent" | "delivered" | "seen";

export interface DoraMessage {
  id:           string;
  content:      string;
  sender:       "user" | "admin";
  senderName:   string;
  sentAt:       { seconds: number } | null;
  delivered:    boolean;
  deliveredAt:  { seconds: number } | null;
  seenByUser:   boolean;
  seenByAdmin:  boolean;
  seenAt:       { seconds: number } | null;
  disappearing: boolean;
}

export interface DoraChatMeta {
  uid:          string;
  userName:     string;
  userEmail:    string;
  latestMessage: string;
  latestAt:     { seconds: number } | null;
  unreadAdmin:  number;
  unreadUser:   number;
  mode:         ChatMode;
}

export async function ensureDoraChat(uid: string, userName: string, userEmail: string) {
  try {
    const ref  = doc(db, "dora_chats", uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid, userName, userEmail,
        latestMessage: "",
        latestAt: serverTimestamp(),
        unreadAdmin: 0,
        unreadUser:  0,
        mode: "permanent",
      });
    } else if (!snap.data().mode) {
      await updateDoc(ref, { mode: "permanent" });
    }
  } catch {}
}

export async function setDoraMode(uid: string, mode: ChatMode) {
  try {
    await updateDoc(doc(db, "dora_chats", uid), { mode });
  } catch {}
}

export async function sendDoraMessage(
  uid:       string,
  content:   string,
  sender:    "user" | "admin",
  senderName: string,
  userName:  string,
  userEmail: string
) {
  await ensureDoraChat(uid, userName, userEmail);
  const chatRef     = doc(db, "dora_chats", uid);
  const chatSnap    = await getDoc(chatRef);
  const mode: ChatMode = chatSnap.data()?.mode ?? "permanent";

  const messagesRef = collection(db, "dora_chats", uid, "messages");
  await addDoc(messagesRef, {
    content, sender, senderName,
    sentAt:       serverTimestamp(),
    delivered:    true,
    deliveredAt:  serverTimestamp(),
    seenByUser:   sender === "user",
    seenByAdmin:  sender === "admin",
    seenAt:       null,
    disappearing: mode === "disappearing",
  });

  await updateDoc(chatRef, {
    latestMessage: content.slice(0, 100),
    latestAt:      serverTimestamp(),
    ...(sender === "user" ? { unreadAdmin: increment(1) } : { unreadUser: increment(1) }),
  });
}

export function subscribeToDoraMessages(
  uid: string,
  cb: (messages: DoraMessage[]) => void
): Unsubscribe {
  const q = query(
    collection(db, "dora_chats", uid, "messages"),
    orderBy("sentAt", "asc"),
    limit(100)
  );
  return onSnapshot(q, snap => {
    cb(snap.docs.map(d => ({
      id:           d.id,
      content:      d.data().content      ?? "",
      sender:       (d.data().sender      ?? "user") as "user" | "admin",
      senderName:   d.data().senderName   ?? "",
      sentAt:       d.data().sentAt       ?? null,
      delivered:    d.data().delivered    ?? true,
      deliveredAt:  d.data().deliveredAt  ?? null,
      seenByUser:   d.data().seenByUser   ?? false,
      seenByAdmin:  d.data().seenByAdmin  ?? false,
      seenAt:       d.data().seenAt       ?? null,
      disappearing: d.data().disappearing ?? false,
    })));
  }, () => {});
}

export function subscribeToAllDoraChats(
  cb: (chats: DoraChatMeta[]) => void
): Unsubscribe {
  return onSnapshot(collection(db, "dora_chats"), snap => {
    const chats: DoraChatMeta[] = snap.docs.map(d => ({
      uid:           d.id,
      userName:      d.data().userName      ?? "Unknown",
      userEmail:     d.data().userEmail     ?? "",
      latestMessage: d.data().latestMessage ?? "",
      latestAt:      d.data().latestAt      ?? null,
      unreadAdmin:   d.data().unreadAdmin   ?? 0,
      unreadUser:    d.data().unreadUser    ?? 0,
      mode:          (d.data().mode         ?? "permanent") as ChatMode,
    }));
    chats.sort((a, b) => (b.latestAt?.seconds ?? 0) - (a.latestAt?.seconds ?? 0));
    cb(chats);
  }, () => {});
}

export async function getAllDoraChats(): Promise<DoraChatMeta[]> {
  const snap = await getDocs(collection(db, "dora_chats"));
  return snap.docs.map(d => ({
    uid:           d.id,
    userName:      d.data().userName      ?? "Unknown",
    userEmail:     d.data().userEmail     ?? "",
    latestMessage: d.data().latestMessage ?? "",
    latestAt:      d.data().latestAt      ?? null,
    unreadAdmin:   d.data().unreadAdmin   ?? 0,
    unreadUser:    d.data().unreadUser    ?? 0,
    mode:          (d.data().mode         ?? "permanent") as ChatMode,
  }));
}

export async function markDoraMessagesRead(uid: string, reader: "user" | "admin") {
  try {
    const chatRef = doc(db, "dora_chats", uid);
    await updateDoc(chatRef, {
      [reader === "user" ? "unreadUser" : "unreadAdmin"]: 0,
    });
  } catch {}
}

export async function markMessagesSeenBy(uid: string, reader: "user" | "admin") {
  try {
    const q    = query(collection(db, "dora_chats", uid, "messages"), orderBy("sentAt", "asc"), limit(100));
    const snap = await getDocs(q);
    const batch: Promise<void>[] = [];

    for (const d of snap.docs) {
      const data = d.data();
      const field = reader === "user" ? "seenByUser" : "seenByAdmin";
      if (!data[field]) {
        batch.push(updateDoc(d.ref, {
          [field]: true,
          seenAt:  serverTimestamp(),
        }));
      }
    }
    await Promise.all(batch);

    await cleanupDisappearedMessages(uid);
    await markDoraMessagesRead(uid, reader);
  } catch {}
}

export async function cleanupDisappearedMessages(uid: string) {
  try {
    const q    = query(collection(db, "dora_chats", uid, "messages"), orderBy("sentAt", "asc"), limit(100));
    const snap = await getDocs(q);
    const toDelete: Promise<void>[] = [];
    for (const d of snap.docs) {
      const data = d.data();
      if (data.disappearing && data.seenByUser && data.seenByAdmin) {
        toDelete.push(deleteDoc(d.ref));
      }
    }
    await Promise.all(toDelete);
  } catch {}
}

export function getMessageStatus(msg: DoraMessage, reader: "user" | "admin"): MessageStatus {
  const seenBySelf  = reader === "user" ? msg.seenByUser  : msg.seenByAdmin;
  const seenByOther = reader === "user" ? msg.seenByAdmin : msg.seenByUser;
  if (seenByOther || seenBySelf) return "seen";
  if (msg.delivered) return "delivered";
  return "sent";
}
