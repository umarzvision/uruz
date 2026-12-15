// Подключается в Service Worker (vite.config.ts → workbox.importScripts).
// Работает, даже когда uRuz закрыт: принимает push и показывает уведомление.
self.addEventListener('push', (event) => {
  let msg = {};
  try {
    msg = event.data ? event.data.json() : {};
  } catch {
    // показываем общее уведомление ниже
  }
  event.waitUntil(
    self.registration.showNotification(msg.title || 'uRuz', {
      body: msg.body || '',
      tag: msg.tag,
      icon: 'icon-192.png',
      vibrate: [200, 100, 200],
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((all) => {
      const open = all.find((c) => c.url.startsWith(self.registration.scope));
      return open ? open.focus() : self.clients.openWindow(self.registration.scope);
    })
  );
});
