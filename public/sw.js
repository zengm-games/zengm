import { registerQuotaErrorCallback } from "workbox-core/registerQuotaErrorCallback.js";
import { clientsClaim } from "workbox-core";
import { createHandlerBoundToURL, precacheAndRoute } from "workbox-precaching";
import { CacheFirst } from "workbox-strategies";
import { NavigationRoute, registerRoute } from "workbox-routing";

// Why this rather than ExpirationPlugin with maxEntries? It's smaller code, but more importantly, ExpirationPlugin adds to cache before checking maxEntries. With maxEntries of 1 and several MB per resource, that could prematurely trigger a quota error.
// Why this rather than normal precaching? Because on mobile we don't use real player stats by default, so it saves space if we never have to download that file. And if user plays only random players, that saves even more space. On the downside, this means real player data won't be cached until it's used, which could be confusing if you're offline.
class CacheOnlyOneItemPlugin {
	constructor(cacheName) {
		this._cacheName = cacheName;

		registerQuotaErrorCallback(() => this.deleteCache());
	}

	async cacheWillUpdate({ response }) {
		// Only cache successful response
		if (response.status === 200) {
			// Since we're only storing one item in the cache, just delete all old items
			const cache = await self.caches.open(this._cacheName);
			const keys = await cache.keys();
			for (const key of keys) {
				await cache.delete(key);
			}
			return response;
		}
		return null;
	}

	async deleteCache() {
		await self.caches.delete(this._cacheName);
	}
}

// Past seasons are in separate files from the current season, so that when only the current season is updated, past seasons are still cached. Each file needs its own cache because of CacheOnlyOneItemPlugin.
const realPlayerCaches = [
	// These two cache names are from when there was only one file for all seasons. Keeping the same names means those old files get deleted from the cache when the new ones are added.
	{
		cacheName: "real-player-data",
		regex: /\/gen\/real-player-data-past-/,
	},
	{
		cacheName: "real-player-stats",
		regex: /\/gen\/real-player-stats-past-/,
	},

	{
		cacheName: "real-player-data-current",
		regex: /\/gen\/real-player-data-current-/,
	},
	{
		cacheName: "real-player-stats-current",
		regex: /\/gen\/real-player-stats-current-/,
	},
];
for (const { cacheName, regex } of realPlayerCaches) {
	registerRoute(
		regex,
		new CacheFirst({
			cacheName,
			plugins: [new CacheOnlyOneItemPlugin(cacheName)],
		}),
	);
}

// Will be filled in by tools/build/buildSw.ts
precacheAndRoute(self.__WB_MANIFEST);

const handler = createHandlerBoundToURL("/index.html");
const navigationRoute = new NavigationRoute(handler, {
	denylist: [
		new RegExp("^/files"),
		new RegExp("^/fonts"),
		new RegExp("^/gen"),
		new RegExp("^/ico"),
		new RegExp("^/img"),
		new RegExp("^/manifest"),
		new RegExp("^/robots.txt"),
		new RegExp("^/sw.js"),
		new RegExp("^/upgrade-"),
	],
});
registerRoute(navigationRoute);

self.addEventListener("message", (event) => {
	if (event.data?.type === "SKIP_WAITING") {
		self.skipWaiting();
	}
});

// Without this, can get into weird situations with the update checking logic in initServiceWorker, where a service worker has activated but is not yet controlling the page, so we can't use the service worker to trigger refreshes
clientsClaim();
