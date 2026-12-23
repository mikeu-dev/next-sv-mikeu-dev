/// <reference types="@sveltejs/kit" />
/// <reference lib="webworker" />

import { self } from '$app/service-worker';
import { version } from '$app/env';
import { immutable, assets } from '$app/manifest';
import { asset, resolve } from '$app/paths';

// Create a unique cache name for this deployment
const CACHE = `cache-${version}`;

const ASSETS = [
	...immutable.map((file) => resolve(file.path)), // the app itself
	...assets.map((file) => asset(file.path)) // everything in `static`
];

self.addEventListener('install', (event: ExtendableEvent) => {
	// Create a new cache and add all files to it
	async function addFilesToCache() {
		const cache = await caches.open(CACHE);
		await cache.addAll(ASSETS);
	}

	event.waitUntil(addFilesToCache());
});

self.addEventListener('activate', (event: ExtendableEvent) => {
	// Delete old caches
	async function deleteOldCaches() {
		for (const key of await caches.keys()) {
			if (key !== CACHE) await caches.delete(key);
		}
	}

	event.waitUntil(deleteOldCaches());
});

self.addEventListener('fetch', (event: FetchEvent) => {
	// ignore POST requests etc
	if (event.request.method !== 'GET') return;

	const url = new URL(event.request.url);

	// Only handle http(s) requests — skip chrome-extension://, etc.
	if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

	async function respond() {
		const cache = await caches.open(CACHE);

		// `build`/`files` can always be served from the cache. A file asked for with
		// a query (like `?v=` after a redraw) goes to the network: the cache is keyed
		// by path alone, so an older worker would otherwise serve the old picture.
		if (ASSETS.includes(url.pathname) && !url.search) {
			const response = await cache.match(url.pathname);
			if (response) return response;
		}

		// for everything else, try the network first, but fall back to the cache if we're offline
		try {
			const response = await fetch(event.request);

			// if we're offline, fetch can return a value that looks like a response but has a 404 status
			if (!(response instanceof Response)) {
				throw new Error('invalid response from fetch');
			}

			if (response.status === 200) {
				const contentType = response.headers.get('content-type');
				const isDataRequest = event.request.url.includes('__data.json');

				// Only cache data requests if they are actually JSON
				if (isDataRequest && contentType && !contentType.includes('json')) {
					// Skip caching this response as it's likely an HTML 404/redirect page
				} else {
					cache.put(event.request, response.clone());
				}
			}

			return response;
		} catch {
			const response = await cache.match(event.request);
			if (response) return response;

			// if there's no cache-hit, we're offline and have no cached version, return a generic error or a custom offline page
			return new Response('Offline - cache miss', { status: 503 });
		}
	}

	event.respondWith(respond());
});

// --- Push Notification Handlers ---

self.addEventListener('push', (event: PushEvent) => {
	const data = event.data ? event.data.json() : {};
	const title = data.title || 'Notifikasi Baru';
	const options: NotificationOptions = {
		body: data.body || 'Ada pesan baru yang masuk',
		icon: '/icons/icon-192x192.png',
		badge: '/icons/icon-192x192.png',
		// @ts-expect-error - vibrate is supported by the Notification API but might be missing in TS lib
		vibrate: [100, 50, 100],
		tag: 'mikeu-dev-notification',
		renotify: true,
		data: {
			url: data.url || '/admin'
		},
		actions: [
			{ action: 'open', title: 'Buka Pesan' },
			{ action: 'close', title: 'Tutup' }
		]
	};

	event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event: NotificationEvent) => {
	event.notification.close();

	if (event.action !== 'close') {
		event.waitUntil(
			self.clients.matchAll({ type: 'window' }).then((windowClients) => {
				for (const client of windowClients) {
					if (client.url === event.notification.data.url && 'focus' in client) {
						return client.focus();
					}
				}
				if (self.clients.openWindow) {
					return self.clients.openWindow(event.notification.data.url);
				}
			})
		);
	}
});
