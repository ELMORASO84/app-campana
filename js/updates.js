import { VERSION } from './version.js';

const HOUR = 3600e3;

export function isNewer(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

async function fetchLatest() {
  const res = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`version.json: ${res.status}`);
  return res.json();
}

const until = (test, limit) => new Promise((resolve) => {
  const started = Date.now();
  const timer = setInterval(() => {
    const value = test();
    if (value || Date.now() - started > limit) {
      clearInterval(timer);
      resolve(value);
    }
  }, 150);
});

// Camino normal: instala el service worker nuevo, que borra la caché vieja al activarse.
// Si no aparece a tiempo, se borra la caché de esta app a mano y se recarga desde la red.
async function applyUpdate() {
  await fetchLatest(); // confirma que hay internet antes de tocar la caché
  const reg = await navigator.serviceWorker?.getRegistration();
  if (reg) {
    await reg.update().catch(() => {});
    const waiting = await until(() => reg.waiting, 20000);
    if (waiting) {
      const changed = new Promise((resolve) => {
        navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true });
        setTimeout(resolve, 5000);
      });
      waiting.postMessage('ACTUALIZAR');
      await changed;
      location.reload();
      return;
    }
    await reg.unregister();
  }
  // Solo las cachés de Campana: el dominio puede alojar otras apps.
  for (const key of (await globalThis.caches?.keys()) ?? []) {
    if (key.startsWith('campana-')) await caches.delete(key);
  }
  location.reload();
}

export function initUpdates($) {
  $('v-local').textContent = `v${VERSION}`;
  let lastCheck = 0;

  async function check() {
    lastCheck = Date.now();
    $('v-remote').textContent = 'Buscando la última versión…';
    try {
      const latest = await fetchLatest();
      if (isNewer(latest.version, VERSION)) {
        $('v-remote').textContent = `Última versión: v${latest.version}`;
        $('update-title').textContent = `Hay una versión nueva: v${latest.version}.`;
        $('update-notes').textContent = latest.novedades ?? '';
        $('update').hidden = false;
      } else {
        $('v-remote').textContent = `Última versión: v${latest.version}. Estás al día.`;
        $('update').hidden = true;
      }
    } catch {
      $('v-remote').textContent = 'Sin conexión: no pude consultar la última versión.';
    }
  }

  $('check').onclick = check;
  $('update-now').onclick = async () => {
    const button = $('update-now');
    button.disabled = true;
    button.textContent = 'Actualizando…';
    try {
      await applyUpdate();
    } catch {
      button.disabled = false;
      button.textContent = 'Actualizar ahora';
      $('update-notes').textContent = 'No pude descargarla. Revisa tu conexión e inténtalo otra vez.';
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - lastCheck > HOUR / 4) check();
  });
  setInterval(() => { if (!document.hidden) check(); }, HOUR);

  navigator.serviceWorker?.register('service-worker.js', { updateViaCache: 'none' }).catch(console.error);
  check();
}
