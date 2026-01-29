/* sw.js */
const CACHE_NAME = 'chrono-v5';
const ASSETS = [
    './',
    './index.html',
    './styles.css',
    './js/app.js',
    './js/worker.js',
    './js/sound.js',
    './manifest.json',       // <-- Añadido
    './assets/icon-192.png', // <-- Añadido
    './assets/icon-512.png', // <-- Añadido   
    './assets/apple-touch-icon.png', // <-- Añadido
    'https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@48,400,0,0'
];

// 1. INSTALACIÓN: Cacheamos los recursos críticos
self.addEventListener('install', (e) => {
    e.waitUntil(
        caches.open(CACHE_NAME).then((cache) => {
            return cache.addAll(ASSETS);
        })
    );
});

// 2. ACTIVACIÓN: Limpiamos cachés viejas si actualizamos la versión
self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys().then((keys) => {
            return Promise.all(
                keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
            );
        })
    );
});

// 2b. MENSAJE: Permitir skip waiting para actualizaciones
self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
});

// 3. FETCH: Interceptamos peticiones
self.addEventListener('fetch', (e) => {
    e.respondWith(
        caches.match(e.request).then((cachedResponse) => {
            // Si está en caché, lo devolvemos
            if (cachedResponse) {
                return cachedResponse;
            }
            // Si no, vamos a la red
            return fetch(e.request).catch((error) => {
                // Manejo de errores silencioso para recursos externos (ej: Google Fonts)
                // que pueden fallar en desarrollo con Live Server
                console.warn('Fetch failed para:', e.request.url, error);
                // Si es una navegación, podríamos devolver una página offline
                // Para otros recursos, simplemente fallamos silenciosamente
                return new Response('Offline', {
                    status: 503,
                    statusText: 'Service Unavailable'
                });
            });
        })
    );
});