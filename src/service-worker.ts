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

worker.addEventListener('push', (event) => {
  try {
    const value = event.data?.json() as {id?:string;due?:string;type?:string}|undefined;
    if (value?.type==='vector') {
      event.waitUntil(worker.registration.showNotification('INTRA', {
        body:'Есть новое важное сообщение.',tag:'intra-vector',data:{type:'vector'},renotify:false
      }));
      return;
    }
    if (!value?.id || !/^[a-f0-9-]{36}$/.test(value.id) || !value.due || !/^\d{10,16}$/.test(value.due)) return;
    event.waitUntil(worker.registration.showNotification('INTRA', {
      body:'Напоминание о задаче',tag:'intra-task-' + value.id + '-' + value.due,
      data:{id:value.id},renotify:false
    }));
  } catch { /* Ignore invalid messages. */ }
});
worker.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.notification.data?.type==='vector') {
    event.waitUntil(worker.clients.openWindow('/vector'));
    return;
  }
  const id = event.notification.data?.id;
  if (typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id)) {
    event.waitUntil(worker.clients.openWindow('/tasks/' + id));
  }
});
