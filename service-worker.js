const CACHE_VERSION = "v1";
const STATIC_CACHE = `jm-frota-static-${CACHE_VERSION}`;
const RUNTIME_CACHE = `jm-frota-runtime-${CACHE_VERSION}`;
const BASE_PATH = "/Agenda_Veiculos_JM";

const PRECACHE_ASSETS = [
  `${BASE_PATH}/`,
  `${BASE_PATH}/index.html`,
  `${BASE_PATH}/financeiro.html`,
  `${BASE_PATH}/banner_jm.jpg`,
  `${BASE_PATH}/manifest.json`,
  `${BASE_PATH}/icons/icon-192x192.png`,
  `${BASE_PATH}/icons/icon-512x512.png`,
  `${BASE_PATH}/icons/icon-maskable-512x512.png`,
  `${BASE_PATH}/icons/apple-touch-icon.png`
];

const CDN_HOSTS = [
  "cdn.tailwindcss.com",
  "unpkg.com",
  "cdn.jsdelivr.net",
  "fonts.googleapis.com",
  "fonts.gstatic.com"
];

const SHEETS_HOSTS = [
  "script.google.com",
  "script.googleusercontent.com"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  const validCaches = new Set([STATIC_CACHE, RUNTIME_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !validCaches.has(key))
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isHtmlPageRequest(request, url) {
  if (request.mode === "navigate") return true;
  if (url.origin !== self.location.origin) return false;
  return (
    url.pathname === `${BASE_PATH}` ||
    url.pathname === `${BASE_PATH}/` ||
    url.pathname.endsWith("/index.html") ||
    url.pathname.endsWith("/financeiro.html")
  );
}

function isCacheFirstAsset(url) {
  if (url.origin !== self.location.origin) return false;
  return (
    url.pathname.includes("/icons/") ||
    url.pathname.endsWith("/banner_jm.jpg") ||
    url.pathname.endsWith("/manifest.json")
  );
}

function isGoogleSheetsRequest(url) {
  return SHEETS_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
}

function isCdnAsset(url) {
  return CDN_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
}

async function networkFirstHtml(request, url) {
  const cache = await caches.open(STATIC_CACHE);
  try {
    const networkResponse = await fetch(request);
    if (networkResponse && networkResponse.ok) {
      cache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch (err) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;

    if (url.pathname.endsWith("/financeiro.html")) {
      const cachedFin = await cache.match(`${BASE_PATH}/financeiro.html`);
      if (cachedFin) return cachedFin;
    }

    const fallbackIndex = await cache.match(`${BASE_PATH}/index.html`);
    if (fallbackIndex) return fallbackIndex;

    throw err;
  }
}

async function networkFirstSheets(request, url) {
  const cache = await caches.open(RUNTIME_CACHE);
  // Normaliza a chave ignorando o timestamp (?t=...) para permitir fallback offline
  const normalizedKey = new Request(`${url.origin}${url.pathname}`);

  try {
    const networkResponse = await fetch(request);
    if (networkResponse && networkResponse.ok) {
      cache.put(normalizedKey, networkResponse.clone());
    }
    return networkResponse;
  } catch (err) {
    const cached = await cache.match(normalizedKey);
    if (cached) return cached;
    throw err;
  }
}

async function cacheFirstStatic(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;

  const networkResponse = await fetch(request);
  if (networkResponse && networkResponse.ok) {
    cache.put(request, networkResponse.clone());
  }
  return networkResponse;
}

async function staleWhileRevalidateCdn(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(request);

  const networkPromise = fetch(request)
    .then((networkResponse) => {
      if (networkResponse && (networkResponse.ok || networkResponse.type === "opaque")) {
        cache.put(request, networkResponse.clone());
      }
      return networkResponse;
    })
    .catch(() => cached);

  return cached || networkPromise;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Apenas intercepta requisições GET (mantém POST/escritas do Google Sheets direto na rede)
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  // 1. Network-First: HTMLs principais (index.html, financeiro.html, navegações)
  if (isHtmlPageRequest(request, url)) {
    event.respondWith(networkFirstHtml(request, url));
    return;
  }

  // 2. Network-First: chamadas GET ao Google Sheets / Apps Script
  if (isGoogleSheetsRequest(url)) {
    event.respondWith(networkFirstSheets(request, url));
    return;
  }

  // 3. Cache-First: ícones do PWA, banner_jm.jpg e manifest.json
  if (isCacheFirstAsset(url)) {
    event.respondWith(cacheFirstStatic(request));
    return;
  }

  // 4. Stale-While-Revalidate: recursos de CDN (Tailwind, Phosphor, Chart.js, Google Fonts)
  if (isCdnAsset(url)) {
    event.respondWith(staleWhileRevalidateCdn(request));
  }
});
