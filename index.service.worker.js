// Replaces the game's service worker at the old address: clears its caches and retires
// itself, so the next visit reaches the forwarding page. Doesn't interrupt an open game.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
	event.waitUntil(caches.keys()
		.then((keys) => Promise.all(keys
			.filter((k) => /^(Childhood Games-sw-cache-|The Games Tin-sw-cache-|cg-engine-)/.test(k))
			.map((k) => caches.delete(k))))
		.then(() => self.registration.unregister()));
});
