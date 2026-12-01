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
  /** Frames the worklet received (any frame at all, before the throttle). */
  framesSeen: number;
  /** Frames the detector has processed (plugin.call completed). */
  frames: number;
  /** Processed frames where at least one hand was detected. */
  handsFound: number;
  /** Processed frames where the hand state was OPEN or FIST (not NONE). */
  statesFound: number;
  /** Last error string returned by the native landmarker, if any. */
  lastError: string | null;
};

let state: GestureDiagnostics = {
  plugin: 'unknown',
  permission: 'unknown',
  camera: 'unknown',
  lastHand: 'NONE',
  framesSeen: 0,
  frames: 0,
  handsFound: 0,
  statesFound: 0,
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

/**
 * Which detector instance owns the "mounted" camera row.
 *
 * Several VideoPosts are mounted at once in the feed (windowSize 3), so
 * several HandDetectorNative instances report their camera status into this
 * one store. The active video reports 'mounted' while its neighbours report
 * 'inactive' — without ownership the last writer wins and the row can show
 * 'inactive' while the camera is actually running. Only the owner may clear
 * the row; an inactive sibling's report is ignored while another instance
 * is mounted.
 */
let cameraOwner: string | null = null;

export function reportCameraStatus(owner: string, status: GestureDiagnostics['camera']): void {
  if (status === 'mounted') {
    cameraOwner = owner;
  } else if (cameraOwner !== owner) {
    return;
  } else {
    cameraOwner = null;
  }
  state = { ...state, camera: status };
  emit();
}

/** Clear the camera row when its owner unmounts (only the owner may). */
export function releaseCameraStatus(owner: string): void {
  if (cameraOwner !== owner) return;
  cameraOwner = null;
  state = { ...state, camera: 'inactive' };
  emit();
}

/** Frames the worklet received, reported ~once a second (cumulative). */
export function reportFramesSeen(total: number): void {
  if (total === state.framesSeen) return;
  state = { ...state, framesSeen: total };
  emit();
}

/** Record a worklet/frame-processor error (first one wins per session). */
export function reportGestureError(message: string): void {
  if (state.lastError !== null) return;
  state = { ...state, lastError: message };
  emit();
}

/** Record one processed frame: count it, remember the hand, keep any error. */
export function noteGestureFrame(
  result: { hands?: unknown[]; error?: string } | null | undefined,
  hand: HandState,
): void {
  const hasHand = Array.isArray(result?.hands) && result.hands.length > 0;
  state = {
    ...state,
    frames: state.frames + 1,
    handsFound: state.handsFound + (hasHand ? 1 : 0),
    statesFound: state.statesFound + (hand !== 'NONE' ? 1 : 0),
    lastHand: hand,
    lastError: result?.error ?? state.lastError,
  };
  emit();
}

export function useGestureDiagnostics(): GestureDiagnostics {
  return useSyncExternalStore(subscribe, getSnapshot);
}
