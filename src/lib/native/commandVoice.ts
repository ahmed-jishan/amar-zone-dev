'use client';

import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export type CommandVoiceMode = 'on-device' | 'system';
export type CommandVoicePhase = 'starting' | 'permission' | 'listening' | 'processing' | 'system';
type VoiceState = { requestId: string; phase: CommandVoicePhase };
type CommandVoiceAvailability = { onDevice: boolean; system: boolean };
type CommandVoiceResult = { status: 'ok'; text: string } | {
  status: 'cancelled' | 'unavailable' | 'permission-denied' | 'error';
};

const pluginName = 'CommandVoice';
const CommandVoice = registerPlugin<{
  availability(): Promise<CommandVoiceAvailability>;
  recognize(options: { language: 'bn' | 'en'; mode: CommandVoiceMode; requestId: string }): Promise<CommandVoiceResult>;
  cancel(): Promise<void>;
  addListener(event: 'voiceState', callback: (event: VoiceState) => void): Promise<PluginListenerHandle>;
  openSettings(options: { target: 'microphone' | 'voice' }): Promise<{ opened: boolean }>;
}>(pluginName);

function hasCommandVoice() {
  return typeof window !== 'undefined' && Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable(pluginName);
}

export async function commandVoiceAvailability(): Promise<CommandVoiceAvailability> {
  if (hasCommandVoice()) {
    try {
      return await CommandVoice.availability();
    } catch { /* Text input stays available if the native bridge fails. */ }
  }
  return { onDevice: false, system: false };
}

export async function recognizeCommandVoice(language: 'bn' | 'en', mode: CommandVoiceMode, requestId: string): Promise<CommandVoiceResult> {
  if (!hasCommandVoice()) return { status: 'unavailable' };
  try {
    return await CommandVoice.recognize({ language, mode, requestId });
  } catch {
    return { status: 'error' };
  }
}

export async function listenForCommandVoice(callback: (event: VoiceState) => void) {
  if (!hasCommandVoice()) return;
  try { return await CommandVoice.addListener('voiceState', callback); }
  catch { /* An older bridge can still return a final transcript without phase events. */ }
}

export async function openCommandVoiceSettings(target: 'microphone' | 'voice') {
  if (!hasCommandVoice()) return false;
  try { return (await CommandVoice.openSettings({ target })).opened; }
  catch { return false; }
}

export async function cancelCommandVoice(): Promise<void> {
  if (hasCommandVoice()) {
    try {
      await CommandVoice.cancel();
    } catch { /* Cancellation is safe during teardown. */ }
  }
}
