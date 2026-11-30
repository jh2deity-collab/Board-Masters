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

/** Running inside the installed Android app (Capacitor WebView). */
export const isNativeApp = () =>
  typeof window !== 'undefined' && Boolean((window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());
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
    window.addEventListener('load', () => {
      navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
        /* offline support is optional */
      });
    });
  }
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
