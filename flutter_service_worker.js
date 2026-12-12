// Retire the previous Flutter worker for returning users.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(self.registration.unregister()),
);
