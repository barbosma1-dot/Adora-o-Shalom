// Versão do service worker: mude o valor para forçar a atualização nos aparelhos.
const SW_VERSION = 'adoracao-2026-10-push';
importScripts('/push-sw.js');

self.addEventListener('install', (event) => {
  console.log('Service Worker installed', SW_VERSION);
  self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  // Pass-through
  event.respondWith(fetch(event.request));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});
