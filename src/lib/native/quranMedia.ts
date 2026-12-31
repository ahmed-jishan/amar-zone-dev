'use client';

import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

type QuranMediaNotificationPlugin = {
  update(options: { playbackId: string; title: string; subtitle?: string; playing: boolean; language: 'en' | 'bn'; hasPrevious: boolean; hasNext: boolean; hasNextSurah: boolean }): Promise<void>;
  hide(): Promise<void>;
  addListener(
    eventName: 'quranMediaAction',
    listenerFunc: (event: { playbackId: string; action: 'playPause' | 'stop' | 'next' | 'previous' | 'nextSurah'; playing?: boolean }) => void
  ): Promise<PluginListenerHandle>;
};

const QuranMediaNotification = registerPlugin<QuranMediaNotificationPlugin>('QuranMediaNotification');

export function isNativeQuranMediaSupported() {
  return typeof window !== 'undefined' && Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function updateQuranMediaNotification(options: Parameters<QuranMediaNotificationPlugin['update']>[0]) {
  if (!isNativeQuranMediaSupported()) return;
  await QuranMediaNotification.update(options);
}

export async function hideQuranMediaNotification() {
  if (!isNativeQuranMediaSupported()) return;
  await QuranMediaNotification.hide();
}

export async function addQuranMediaActionListener(
  listener: Parameters<QuranMediaNotificationPlugin['addListener']>[1]
) {
  if (!isNativeQuranMediaSupported()) return undefined;
  return QuranMediaNotification.addListener('quranMediaAction', listener);
}
