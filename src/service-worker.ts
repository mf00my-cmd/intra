/// <reference lib="webworker" />
import { build, files, version } from '$service-worker';

const worker = self as unknown as ServiceWorkerGlobalScope;
const prefix = 'intra-static-';
const cacheName = prefix + version;
const assets = new Set([...build, ...files].map((path) => new URL(path, worker.location.origin).href));

worker.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll([...assets])));
});
worker.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((key) => key.startsWith(prefix) && key !== cacheName)
    .map((key) => caches.delete(key)))));
});
worker.addEventListener('fetch', (event) => {
  if (event.request.method === 'GET' && assets.has(event.request.url)) {
    event.respondWith(caches.match(event.request).then((response) => response ?? fetch(event.request)));
  }
});
