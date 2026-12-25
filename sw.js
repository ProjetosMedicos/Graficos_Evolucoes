'use strict';

var SHELL_CACHE = 'sinais-vitais-shell-v7';
var OCR_CACHE = 'sinais-vitais-ocr-v1';

var SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css?v=7',
  './manifest.webmanifest',
  './vendor/chart.umd.min.js',
  './vendor/tesseract.min.js',
  './js/labs.js?v=7',
  './js/storage.js?v=7',
  './js/parser.js?v=7',
  './js/ocr.js?v=7',
  './js/charts.js?v=7',
  './js/summary.js?v=7',
  './js/app.js?v=7',
  './icons/icon.svg',
  './icons/apple-touch-icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(function (cache) {
      return Promise.all(
        SHELL_ASSETS.map(function (asset) {
          return fetch(new Request(asset, { cache: 'reload' })).then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return cache.put(asset, res);
          });
        })
      );
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  var validCaches = [SHELL_CACHE, OCR_CACHE];
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (key) {
          if (validCaches.indexOf(key) === -1) {
            return caches.delete(key);
          }
          return Promise.resolve();
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

function isOcrCdnRequest(url) {
  if (url.hostname !== 'cdn.jsdelivr.net') return false;
  var path = url.pathname.toLowerCase();
  return (
    path.indexOf('tesseract') !== -1 ||
    path.indexOf('.traineddata') !== -1 ||
    path.indexOf('.wasm') !== -1
  );
}

function isCacheFirstLocalAsset(url) {
  var p = url.pathname.toLowerCase();
  return p.indexOf('/vendor/') !== -1 || p.indexOf('/icons/') !== -1;
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url;
  try {
    url = new URL(req.url);
  } catch (_) {
    return;
  }

  if (isOcrCdnRequest(url)) {
    event.respondWith(
      caches.open(OCR_CACHE).then(function (cache) {
        return cache.match(req).then(function (cached) {
          if (cached) return cached;
          return fetch(req).then(function (response) {
            if (response && response.ok) {
              cache.put(req, response.clone());
            }
            return response;
          });
        });
      })
    );
    return;
  }

  if (url.origin === self.location.origin) {
    if (isCacheFirstLocalAsset(url)) {
      event.respondWith(
        caches.open(SHELL_CACHE).then(function (cache) {
          return cache.match(req).then(function (cached) {
            if (cached) return cached;
            return fetch(req).then(function (response) {
              if (response && response.ok) {
                cache.put(req, response.clone());
              }
              return response;
            });
          });
        })
      );
      return;
    }

    event.respondWith(
      caches.open(SHELL_CACHE).then(function (cache) {
        return fetch(new Request(req, { cache: 'no-cache' })).then(function (response) {
          if (response && response.ok) {
            cache.put(req, response.clone());
          }
          return response;
        }).catch(function () {
          return cache.match(req, { ignoreSearch: true }).then(function (cached) {
            if (cached) return cached;
            if (req.mode === 'navigate') {
              return cache.match('./index.html');
            }
            return new Response('Offline', { status: 503, statusText: 'Offline' });
          });
        });
      })
    );
  }
});
