importScripts("https://www.gstatic.com/firebasejs/10.14.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.14.0/firebase-messaging-compat.js");

// Firebase config is injected via message from the main app OR read from query params.
// For simplicity we embed the non-secret config here (these are public safe values).
const firebaseConfig = {
  apiKey:            "AIzaSyDaB3NG6rU3YVZwQB9JharH6fA6QLDxkZo",
  authDomain:        "ix-x-study-companion.firebaseapp.com",
  projectId:         "ix-x-study-companion",
  storageBucket:     "ix-x-study-companion.firebasestorage.app",
  messagingSenderId: "247955041187",
  appId:             "1:247955041187:web:63f56db982ef35c987c816",
};

firebase.initializeApp(firebaseConfig);
const messaging = firebase.messaging();

messaging.onBackgroundMessage(payload => {
  const notificationTitle = payload.notification?.title ?? "📢 ix:x";
  const notificationOptions = {
    body: payload.notification?.body ?? "You have a new update.",
    icon: "/favicon.svg",
    badge: "/favicon.svg",
    data: payload.data ?? {},
    requireInteraction: false,
    tag: "ixx-announcement",
  };
  self.registration.showNotification(notificationTitle, notificationOptions);
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const url = "/";
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then(clientList => {
      for (const client of clientList) {
        if (client.url.includes(self.location.origin) && "focus" in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) return clients.openWindow(url);
    })
  );
});
