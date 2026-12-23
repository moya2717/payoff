// Network first, so you always get the latest version when online.
// Falls back to the last good copy we saw, so the app works in airplane mode.
// "no-cache" asks whether each file changed, so an update never arrives half done.

const CACHE = "payoff"

self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()))

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET" || !event.request.url.startsWith(self.location.origin)) return

  event.respondWith(
    fetch(event.request, { cache: "no-cache" })
      .then(response => {
        if (!response.ok) throw new Error(`${response.status} from the server`)
        const copy = response.clone()
        caches.open(CACHE).then(cache => cache.put(event.request, copy))
        return response
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  )
})
