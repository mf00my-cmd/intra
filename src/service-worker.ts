/// <reference lib="webworker" />
import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { self as worker } from '$app/service-worker';

const prefix = 'intra-static-';
const cacheName = prefix + version;
const staticUrls = new Set([...immutable, ...assets].map(({ path }) => new URL(path, worker.location.origin).href));

worker.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll([...staticUrls])));
});
worker.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((key) => key.startsWith(prefix) && key !== cacheName)
    .map((key) => caches.delete(key)))));
});
worker.addEventListener('fetch', (event) => {
  if (event.request.method === 'GET' && staticUrls.has(event.request.url)) {
    event.respondWith(caches.match(event.request).then((response) => response ?? fetch(event.request)));
  }
});
