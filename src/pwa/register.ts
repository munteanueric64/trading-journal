import { signal } from '@preact/signals';

/** True when a new version has been downloaded and waits for the user to reload. */
export const updateAvailable = signal(false);
let waiting: ServiceWorker | null = null;

/** Registers the service worker (production builds only) and watches for new versions. */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const base = import.meta.env.BASE_URL;
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${base}sw.js`, { scope: base })
      .then((registration) => {
        const offer = (worker: ServiceWorker | null) => {
          // Only an update: on the first install there is no controller yet.
          if (worker && navigator.serviceWorker.controller) {
            waiting = worker;
            updateAvailable.value = true;
          }
        };
        offer(registration.waiting);
        registration.addEventListener('updatefound', () => {
          const worker = registration.installing;
          worker?.addEventListener('statechange', () => {
            if (worker.state === 'installed') offer(worker);
          });
        });
        // Check for a new version when the app comes back to the foreground.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') void registration.update();
        });
      })
      .catch((error: unknown) => console.warn('Service worker registration failed', error));
  });
}

/** Activates the waiting version and reloads the page once it has taken over. */
export function applyUpdate(): void {
  if (!waiting) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), {
    once: true,
  });
  waiting.postMessage('skip-waiting');
}
