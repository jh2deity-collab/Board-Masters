import { useEffect, useState } from 'react';

/*
 * Progressive Web App helpers: registers the build-generated service worker
 * (offline play after the first visit) and exposes the browser's install prompt.
 */

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: BeforeInstallPromptEvent | null = null;

// A newly downloaded version waits here until the player chooses to update.
let waitingWorker: ServiceWorker | null = null;
let applyingUpdate = false;
const updateListeners = new Set<() => void>();
const notifyUpdate = () => updateListeners.forEach((l) => l());

/** Running inside an installed app: the Android app (Capacitor) or the Windows app (Electron). */
export const isNativeApp = () =>
  typeof window !== 'undefined' &&
  (Boolean((window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()) ||
    /\bElectron\//.test(navigator.userAgent));
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function registerPWA() {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    notify();
  });
  // The Android app ships its files inside the APK, so no service worker there.
  if (import.meta.env.PROD && 'serviceWorker' in navigator && !isNativeApp()) {
    const sw = navigator.serviceWorker;
    window.addEventListener('load', () => {
      sw.register(`${import.meta.env.BASE_URL}sw.js`)
        .then((reg) => {
          // A worker that finished installing while another version controls the page is an update.
          const offer = (worker: ServiceWorker | null) => {
            if (worker && sw.controller) {
              waitingWorker = worker;
              notifyUpdate();
            }
          };
          offer(reg.waiting);
          reg.addEventListener('updatefound', () => {
            const next = reg.installing;
            next?.addEventListener('statechange', () => {
              if (next.state === 'installed') offer(next);
            });
          });
        })
        .catch(() => {
          /* offline support is optional */
        });
    });
    // Reload only after the player chose to update, so a running game is not cut short.
    let reloaded = false;
    sw.addEventListener('controllerchange', () => {
      if (applyingUpdate && !reloaded) {
        reloaded = true;
        window.location.reload();
      }
    });
  }
}

/** Whether a downloaded update is waiting, and a function that applies it (reloads the page). */
export function useAppUpdate() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    updateListeners.add(l);
    return () => {
      updateListeners.delete(l);
    };
  }, []);
  const apply = () => {
    if (!waitingWorker) return;
    applyingUpdate = true;
    waitingWorker.postMessage('SKIP_WAITING');
  };
  return { ready: waitingWorker !== null, apply };
}

const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/**
 * `mode`: 'prompt' — the browser can show its install dialog (Android/Chrome/Edge);
 * 'ios' — Safari needs 공유 → 홈 화면에 추가; null — already installed or not installable.
 */
export function useInstallPrompt() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  const standalone = typeof window !== 'undefined' && (isStandalone() || isNativeApp());
  const mode: 'prompt' | 'ios' | null = standalone ? null : deferred ? 'prompt' : isIOS() ? 'ios' : null;
  const install = async () => {
    if (!deferred) return false;
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    deferred = null;
    notify();
    return outcome === 'accepted';
  };
  return { mode, install };
}
