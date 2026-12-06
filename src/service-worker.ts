/// <reference lib="webworker" />
import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { self as worker } from '$app/service-worker';

const prefix = 'intra-static-';
const cacheName = prefix + version;
const absolute = ({ path }: { path: string }) => new URL(path, worker.location.origin).href;
const shell = assets.map(absolute);
const staticUrls = new Set([...immutable.map(absolute), ...shell]);

worker.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(shell)));
});
worker.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((key) => key.startsWith(prefix) && key !== cacheName)
    .map((key) => caches.delete(key)))));
});
worker.addEventListener('fetch', (event) => {
  if (event.request.method === 'GET' && staticUrls.has(event.request.url)) {
    event.respondWith((async () => {
      const cache = await caches.open(cacheName);
      const cached = await cache.match(event.request);
      if (cached) return cached;
      const response = await fetch(event.request);
      if (response.ok) await cache.put(event.request, response.clone()).catch(() => undefined);
      return response;
    })());
  }
});
