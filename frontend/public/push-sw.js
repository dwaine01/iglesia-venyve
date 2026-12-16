/* Service worker SOLO para notificaciones push (Fase 6B). Se registra únicamente
   cuando el servidor tiene el push activado y la persona lo permite. */
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (error) { data = { title: 'Ven y Ve 360', body: event.data && event.data.text() }; }
  // El número sobre el ícono (avisos sin leer) y un aviso que vibra fuerte y se queda en pantalla hasta tocarlo.
  const badge = Number(data.badge || 0);
  const setBadge = (self.navigator && self.navigator.setAppBadge) ? (badge > 0 ? self.navigator.setAppBadge(badge) : self.navigator.clearAppBadge()).catch(() => {}) : Promise.resolve();
  event.waitUntil(Promise.all([setBadge, self.registration.showNotification(data.title || 'Ven y Ve 360', {
    body: data.body || '', data: { url: data.url || '/' },
    icon: '/logo-iglesia.png', badge: '/logo-iglesia.png',
    vibrate: data.urgent ? [500, 150, 500, 150, 500, 150, 900] : [300, 120, 300, 120, 600],
    requireInteraction: true, renotify: true, tag: data.urgent ? 'urgente' : `aviso-${Date.now()}`, silent: false,
  })]));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
    const existing = clients.find((client) => 'focus' in client);
    if (existing) { existing.navigate(url); return existing.focus(); }
    return self.clients.openWindow(url);
  }));
});
