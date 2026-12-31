'use client';

import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

/** `matrix` maps the phone's axes to magnetic east, north and up. `declination` turns magnetic into true north. */
export interface CompassSample {
  matrix: number[];
  declination: number;
  accuracy: number;
  field: number;
}

const Compass = registerPlugin<{
  start(options: { latitude: number; longitude: number }): Promise<{ available: boolean }>;
  stop(): Promise<void>;
  addListener(event: 'reading', listener: (sample: CompassSample) => void): Promise<PluginListenerHandle>;
}>('Compass');

export function isNativeCompassSupported() {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Compass');
}

/** Returns a function that turns the sensors off. `onUnavailable` runs when the phone has no usable compass. */
export function watchNativeCompass(place: { latitude: number; longitude: number }, onSample: (sample: CompassSample) => void, onUnavailable: () => void) {
  let live = true;
  let listener: PluginListenerHandle | undefined;
  void (async () => {
    const added = await Compass.addListener('reading', sample => { if (live) onSample(sample); });
    if (!live) { void added.remove(); return; }
    listener = added;
    const { available } = await Compass.start(place);
    if (live && !available) onUnavailable();
  })().catch(() => { if (live) onUnavailable(); });
  return () => {
    live = false;
    void listener?.remove();
    void Compass.stop().catch(() => undefined);
  };
}
