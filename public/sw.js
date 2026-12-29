const CACHE_NAME = 'devswiss-v1'
const BASE_PATH = '/key_generator/'

self.addEventListener('install', (event) => {
  self.skipWaiting()
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll([BASE_PATH, `${BASE_PATH}favicon.svg`, `${BASE_PATH}manifest.webmanifest`]).catch(() => {}))
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // Cache-first for immutable hashed build assets
  if (url.pathname.startsWith(`${BASE_PATH}assets/`)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached
        return fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone()
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy))
          }
          return response
        })
      })
    )
    return
  }

  // Network-first with cache fallback for HTML navigations
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // Só a página do app: outros documentos do site não podem tomar o lugar dela
          if (response.ok && url.pathname === BASE_PATH) {
            const copy = response.clone()
            caches.open(CACHE_NAME).then((cache) => cache.put(BASE_PATH, copy))
          }
          return response
        })
        .catch(() => caches.match(BASE_PATH))
    )
  }
})
