'use client';
import { useSyncExternalStore } from 'react';
import { todayISO } from '@/lib/utils/helpers';

const listeners = new Set<() => void>();
let midnight: ReturnType<typeof setTimeout>;

function refresh() {
  clearTimeout(midnight);
  listeners.forEach((notify) => notify());
  const next = new Date();
  next.setHours(24, 0, 0, 0);
  midnight = setTimeout(refresh, Math.max(1, next.getTime() - Date.now()));
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  if (listeners.size === 1) {
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    refresh();
  }
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      clearTimeout(midnight);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    }
  };
}

export const useLocalDay = () => useSyncExternalStore(subscribe, todayISO, todayISO);
