import { Router, type IRouter } from "express";

const router: IRouter = Router();

router.post("/notify", async (req, res) => {
  const { title, body } = req.body as { title?: string; body?: string };

  if (!title || !body) {
    res.status(400).json({ error: "title and body are required" });
    return;
  }

  const serviceAccountKey = process.env["FIREBASE_SERVICE_ACCOUNT_KEY"];

  if (!serviceAccountKey) {
    res.status(503).json({
      error: "Push notifications not configured. Set FIREBASE_SERVICE_ACCOUNT_KEY environment variable.",
      setup: "See FCM setup instructions in the admin panel.",
    });
    return;
  }

  try {
    const { default: admin } = await import("firebase-admin");

    if (!admin.apps.length) {
      const serviceAccount = JSON.parse(
        Buffer.from(serviceAccountKey, "base64").toString("utf-8")
      );
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
      });
    }

    const db = admin.firestore();
    const tokensSnap = await db.collection("fcmTokens").get();
    const tokens: string[] = [];
    tokensSnap.forEach(doc => {
      const token = doc.data().token;
      if (token && typeof token === "string") tokens.push(token);
    });

    if (tokens.length === 0) {
      res.json({ ok: true, sent: 0, message: "No registered devices" });
      return;
    }

    const chunkSize = 500;
    let sent = 0, failed = 0;

    for (let i = 0; i < tokens.length; i += chunkSize) {
      const chunk = tokens.slice(i, i + chunkSize);
      try {
        const result = await admin.messaging().sendEachForMulticast({
          tokens: chunk,
          notification: { title: `📢 ${title}`, body },
          webpush: {
            notification: {
              title: `📢 ${title}`,
              body,
              icon: "/favicon.svg",
              badge: "/favicon.svg",
              tag: "ixx-announcement",
              requireInteraction: false,
            },
            fcmOptions: { link: "/" },
          },
          android: {
            notification: {
              title: `📢 ${title}`,
              body,
              icon: "ic_launcher",
              sound: "default",
            },
          },
        });
        sent   += result.successCount;
        failed += result.failureCount;
      } catch {}
    }

    res.json({ ok: true, sent, failed, total: tokens.length });
  } catch (err) {
    console.error("[notify]", err);
    res.status(500).json({ error: "Failed to send notifications", detail: String(err) });
  }
});

export default router;
