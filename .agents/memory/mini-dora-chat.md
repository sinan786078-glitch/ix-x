---
name: Mini Dora Chat System
description: Firestore chat between Mini Dora users and admin; long-press 💌 button to open chat
---

## Structure
- `dora_chats/{uid}` — chat metadata: userName, userEmail, latestMessage, latestAt, unreadAdmin, unreadUser
- `dora_chats/{uid}/messages/{id}` — content, sender ('user'|'admin'), senderName, sentAt

## Files
- `src/lib/doraChat.ts` — CRUD: sendDoraMessage, subscribeToDoraMessages, subscribeToAllDoraChats, markDoraMessagesRead, ensureDoraChat
- `src/components/DoraChat.tsx` — full-screen chat UI using `getDoraSubTheme()` for colors
- `src/components/DoraLoveLetter.tsx` — short tap = random message popup; hold >600ms = open DoraChat

## Admin side
- AdminPanel.tsx has a "Dora Chat" tab (5th tab) with unread badge
- Lists all chats sorted by latest; click to open inline reply view
- Admin replies appear as sender='admin'

**Why:** Long-press pattern avoids accidental chat opens; admin can send personalized messages to any Mini Dora user from the admin panel.
