import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

/**
 * Gesture share store — the video currently "held" by a closed fist.
 *
 * A tiny global store built on `useSyncExternalStore`, so any screen can read
 * the held video without prop-drilling. No new packages: the setting is
 * persisted with AsyncStorage, which the app already depends on.
 */

export type GestureSensitivity = 'fast' | 'balanced' | 'careful';

/**
 * How many stable frames a fist/open must hold before it counts, per
 * sensitivity. Fast (2) feels instant but flickers more; Balanced (3) is
 * the default; Careful (5) rarely misfires but takes a beat longer.
 * At ~30 fps processing: Fast ≈ 66 ms, Balanced ≈ 100 ms, Careful ≈ 165 ms.
 */
export function stableFramesFor(sensitivity: GestureSensitivity): number {
  switch (sensitivity) {
    case 'fast':
      return 2;
    case 'careful':
      return 5;
    default:
      return 3;
  }
}

export type GestureShareState = {
  /** The video grabbed by a fist (or a long-press on Share), if any. */
  heldVideoId: string | null;
  /** When the current hold started (ms since epoch), or null if nothing held. */
  heldAt: number | null;
  /** Thumbnail of the held video, so the hold is recognisable at a glance. */
  heldThumbnailUri: string | null;
  /** Master switch from Settings. Off means the camera never starts. */
  enabled: boolean;
  /** How eager the fist/open detector is (Settings → Gesture sensitivity). */
  sensitivity: GestureSensitivity;
  /** The first-time "open your hand, then make a fist" tip has been shown. */
  tipSeen: boolean;
};

const STORAGE_KEY = 'vybe:gestureShareEnabled';
const SENSITIVITY_KEY = 'vybe:gestureSensitivity';
const TIP_KEY = 'vybe:gestureTipSeen';
/** A held video expires on its own after 60 seconds. */
export const HELD_TTL_MS = 60_000;

let state: GestureShareState = {
  heldVideoId: null,
  heldAt: null,
  heldThumbnailUri: null,
  enabled: true,
  sensitivity: 'balanced',
  tipSeen: false,
};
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

/** Load the persisted settings once at startup; subscribers are notified. */
Promise.all([
  AsyncStorage.getItem(STORAGE_KEY),
  AsyncStorage.getItem(SENSITIVITY_KEY),
  AsyncStorage.getItem(TIP_KEY),
])
  .then(([enabledValue, sensitivityValue, tipValue]) => {
    let next = state;
    if (enabledValue !== null) {
      const enabled = enabledValue === '1';
      next = { ...next, enabled };
      if (!enabled) next = { ...next, heldVideoId: null, heldAt: null, heldThumbnailUri: null };
    }
    if (sensitivityValue === 'fast' || sensitivityValue === 'balanced' || sensitivityValue === 'careful') {
      next = { ...next, sensitivity: sensitivityValue };
    }
    if (tipValue === '1') next = { ...next, tipSeen: true };
    if (next !== state) {
      if (!next.enabled) clearHeldTimer();
      state = next;
      emit();
    }
  })
  .catch(() => {});

/**
 * Hold a video. It clears itself after 60 seconds if never sent.
 *
 * `thumbnailUri` is the video's thumbnail for the hold UI (orb, toast,
 * banner). When omitted (`undefined`) for the video already held — the
 * useHeldRelease failure re-grab — the previous thumbnail is kept instead
 * of being cleared; an explicit `null` means the video has no thumbnail.
 */
export function grabVideo(id: string, thumbnailUri?: string | null) {
  if (!state.enabled) return;
  clearHeldTimer();
  const keepThumbnail = thumbnailUri === undefined && id === state.heldVideoId;
  state = {
    ...state,
    heldVideoId: id,
    heldAt: Date.now(),
    heldThumbnailUri: keepThumbnail ? state.heldThumbnailUri : (thumbnailUri ?? null),
  };
  heldTimer = setTimeout(() => {
    heldTimer = null;
    state = { ...state, heldVideoId: null, heldAt: null, heldThumbnailUri: null };
    emit();
  }, HELD_TTL_MS);
  emit();
}

/** Drop the held video, if any. */
export function clearHeld() {
  clearHeldTimer();
  if (state.heldVideoId === null && state.heldAt === null && state.heldThumbnailUri === null) return;
  state = { ...state, heldVideoId: null, heldAt: null, heldThumbnailUri: null };
  emit();
}

/** Milliseconds left on the current hold (0 when nothing is held). */
export function heldRemainingMs(): number {
  if (state.heldAt === null) return 0;
  return Math.max(0, HELD_TTL_MS - (Date.now() - state.heldAt));
}

/**
 * Turn gesture share on or off. Turning it off also drops any held video.
 * The choice is persisted in AsyncStorage (default on).
 */
export async function setGestureShareEnabled(enabled: boolean): Promise<void> {
  state = { ...state, enabled };
  if (!enabled) {
    clearHeldTimer();
    state = { ...state, heldVideoId: null, heldAt: null, heldThumbnailUri: null };
  }
  emit();
  try {
    await AsyncStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Persistence is best-effort; the in-memory setting still applies.
  }
}

/** Change the detector sensitivity (Settings). Persisted; default balanced. */
export async function setGestureSensitivity(sensitivity: GestureSensitivity): Promise<void> {
  if (sensitivity === state.sensitivity) return;
  state = { ...state, sensitivity };
  emit();
  try {
    await AsyncStorage.setItem(SENSITIVITY_KEY, sensitivity);
  } catch {
    // Persistence is best-effort; the in-memory setting still applies.
  }
}

/** Remember that the first-time gesture tip has been shown (once ever). */
export async function markGestureTipSeen(): Promise<void> {
  if (state.tipSeen) return;
  state = { ...state, tipSeen: true };
  emit();
  try {
    await AsyncStorage.setItem(TIP_KEY, '1');
  } catch {
    // Persistence is best-effort; the in-memory setting still applies.
  }
}

export function useGestureShare(): GestureShareState {
  return useSyncExternalStore(subscribe, getSnapshot);
}

/** Current sensitivity, for code that reads it outside React (e.g. the frame detector). */
export function getGestureSensitivity(): GestureSensitivity {
  return state.sensitivity;
}
