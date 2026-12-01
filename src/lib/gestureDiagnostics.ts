import { useSyncExternalStore } from 'react';

import type { HandState } from './handGesture';

/**
 * Hand tracker diagnostics — what the gesture camera is doing right now.
 *
 * Abdullah has no computer (phone only, no adb/logcat), so the tracker cannot
 * be debugged from a terminal. Instead HandDetectorNative reports its state
 * here and Settings shows it on screen, so the failure can be read on the
 * phone itself: a missing plugin, a denied permission, a model error, or
 * simply no hand seen yet.
 *
 * Same tiny `useSyncExternalStore` pattern as gestureShare.ts; nothing is
 * persisted, the values only describe the current session.
 */

export type GestureDiagnostics = {
  /** Native frame-processor plugin: ready, missing, or not checked yet. */
  plugin: 'unknown' | 'ready' | 'missing';
  /** Front-camera permission as the detector sees it. */
  permission: 'unknown' | 'granted' | 'denied';
  /** Whether the invisible camera view is actually mounted. */
  camera: 'unknown' | 'mounted' | 'inactive' | 'no-device' | 'no-plugin';
  /** Last hand state reported by the detector. */
  lastHand: HandState;
  /** Frames the detector has processed in this session. */
  frames: number;
  /** Last error string returned by the native landmarker, if any. */
  lastError: string | null;
};

let state: GestureDiagnostics = {
  plugin: 'unknown',
  permission: 'unknown',
  camera: 'unknown',
  lastHand: 'NONE',
  frames: 0,
  lastError: null,
};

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

function getSnapshot(): GestureDiagnostics {
  return state;
}

export function updateGestureDiagnostics(patch: Partial<GestureDiagnostics>): void {
  state = { ...state, ...patch };
  emit();
}

/** Record a worklet/frame-processor error (first one wins per session). */
export function reportGestureError(message: string): void {
  if (state.lastError !== null) return;
  state = { ...state, lastError: message };
  emit();
}

/** Record one processed frame: count it, remember the hand, keep any error. */
export function noteGestureFrame(result: { error?: string } | null | undefined, hand: HandState): void {
  state = {
    ...state,
    frames: state.frames + 1,
    lastHand: hand,
    lastError: result?.error ?? state.lastError,
  };
  emit();
}

export function useGestureDiagnostics(): GestureDiagnostics {
  return useSyncExternalStore(subscribe, getSnapshot);
}
