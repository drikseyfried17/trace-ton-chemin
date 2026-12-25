const CACHE='trace-calendar-online-shell-1';
const BASE=new URL('./',self.location.href);
const FILES=['index.html','sync-queue.mjs','activity-operation.mjs','activity-controller.mjs','form-operations.mjs','carnet-reconstruction.mjs','remote-carnet.mjs','../banner-v36.png','../icon-180.png','../icon-192.png'].map(p=>new URL(p,BASE).href);
self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll(FILES.map(u=>new Request(u,{cache:'reload'})));await self.skipWaiting();})()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==BASE.origin)return;const nav=e.request.mode==='navigate'&&(u.pathname===BASE.pathname||u.pathname===BASE.pathname+'index.html');const key=nav?FILES[0]:u.origin+u.pathname;if(!FILES.includes(key))return;e.respondWith((async()=>{const c=await caches.open(CACHE);try{const r=await fetch(e.request,{cache:'no-store'});if(r.ok)await c.put(key,r.clone());return r;}catch(err){const r=await c.match(key);if(r)return r;throw err;}})());});
