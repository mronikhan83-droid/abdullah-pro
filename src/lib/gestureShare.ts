import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

/**
 * Gesture share store — the video currently "held" by a closed fist.
 *
 * A tiny global store built on `useSyncExternalStore`, so any screen can read
 * the held video without prop-drilling. No new packages: the setting is
 * persisted with AsyncStorage, which the app already depends on.
 */

export type GestureShareState = {
  /** The video grabbed by a fist (or a long-press on Share), if any. */
  heldVideoId: string | null;
  /** Master switch from Settings. Off means the camera never starts. */
  enabled: boolean;
};

const STORAGE_KEY = 'vybe:gestureShareEnabled';
/** A held video expires on its own after 60 seconds. */
const HELD_TTL_MS = 60_000;

let state: GestureShareState = { heldVideoId: null, enabled: true };
const listeners = new Set<() => void>();
let heldTimer: ReturnType<typeof setTimeout> | null = null;

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  return () => {
    listeners.delete(onStoreChange);
  };
}

function getSnapshot(): GestureShareState {
  return state;
}

function clearHeldTimer() {
  if (heldTimer !== null) {
    clearTimeout(heldTimer);
    heldTimer = null;
  }
}

/** Load the persisted setting once at startup; subscribers are notified. */
AsyncStorage.getItem(STORAGE_KEY)
  .then((value) => {
    if (value === null) return;
    const enabled = value === '1';
    if (enabled === state.enabled) return;
    state = { ...state, enabled };
    if (!enabled) {
      clearHeldTimer();
      state = { ...state, heldVideoId: null };
    }
    emit();
  })
  .catch(() => {});

/** Hold a video. It clears itself after 60 seconds if never sent. */
export function grabVideo(id: string) {
  if (!state.enabled) return;
  clearHeldTimer();
  state = { ...state, heldVideoId: id };
  heldTimer = setTimeout(() => {
    heldTimer = null;
    state = { ...state, heldVideoId: null };
    emit();
  }, HELD_TTL_MS);
  emit();
}

/** Drop the held video, if any. */
export function clearHeld() {
  clearHeldTimer();
  if (state.heldVideoId === null) return;
  state = { ...state, heldVideoId: null };
  emit();
}

/**
 * Turn gesture share on or off. Turning it off also drops any held video.
 * The choice is persisted in AsyncStorage (default on).
 */
export async function setGestureShareEnabled(enabled: boolean): Promise<void> {
  state = { ...state, enabled };
  if (!enabled) {
    clearHeldTimer();
    state = { ...state, heldVideoId: null };
  }
  emit();
  try {
    await AsyncStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Persistence is best-effort; the in-memory setting still applies.
  }
}

export function useGestureShare(): GestureShareState {
  return useSyncExternalStore(subscribe, getSnapshot);
}
