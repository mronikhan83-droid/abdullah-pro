import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

/**
 * Developer mode — the hidden diagnostics drawer.
 *
 * The "Hand tracker status" card, Test camera / Preview only buttons and
 * the on-video debug line are developer tools, not user UI. They stay in
 * the app but are hidden until the user taps "About VYBE" in Settings 7
 * times. Persisted, so a developer doesn't have to re-tap every launch.
 */

const STORAGE_KEY = 'vybe:devMode';

let dev = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  return () => {
    listeners.delete(onStoreChange);
  };
}

AsyncStorage.getItem(STORAGE_KEY)
  .then((v) => {
    if (v === '1' && !dev) {
      dev = true;
      emit();
    }
  })
  .catch(() => {});

export function useDevMode(): boolean {
  return useSyncExternalStore(subscribe, () => dev);
}

/** Current value, for code that reads it outside React. */
export function isDevMode(): boolean {
  return dev;
}

export function setDevMode(on: boolean): void {
  if (dev === on) return;
  dev = on;
  emit();
  AsyncStorage.setItem(STORAGE_KEY, on ? '1' : '0').catch(() => {});
}
