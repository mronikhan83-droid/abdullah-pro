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
  /** Whether the Camera's onInitialized fired (the session actually started). */
  initialized: boolean;
  /** Full onError payload (code + message), if the camera reported one. */
  cameraError: string | null;
  /** What isActive was set to on the mounted Camera. */
  cameraActive: boolean;
  /** Chosen front device: name (id) · position · hardwareLevel. */
  deviceInfo: string | null;
  /** Every device VisionCamera sees (count + names). */
  devicesInfo: string | null;
  /** Format info of the chosen device (count + best photo size). */
  formatInfo: string | null;
  /** Camera permission status straight from VisionCamera (not expo-camera). */
  visionPermission: string;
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
  /** Processed frames per second, averaged over this run (0 until measured). */
  avgFps: number;
  /** Last fist-start → grab time in ms (how long a grab took to confirm). */
  grabMs: number | null;
};

let state: GestureDiagnostics = {
  plugin: 'unknown',
  permission: 'unknown',
  camera: 'unknown',
  lastHand: 'NONE',
  initialized: false,
  cameraError: null,
  cameraActive: false,
  deviceInfo: null,
  devicesInfo: null,
  formatInfo: null,
  visionPermission: 'unknown',
  framesSeen: 0,
  frames: 0,
  handsFound: 0,
  statesFound: 0,
  lastError: null,
  avgFps: 0,
  grabMs: null,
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
  state = { ...state, camera: 'inactive', cameraActive: false };
  emit();
}

/** Record a camera session error (first one wins per run). */
export function reportCameraError(message: string): void {
  if (state.cameraError !== null) return;
  state = { ...state, cameraError: message };
  emit();
}

/** Timestamp of the first processed frame in this run (for avgFps). */
let firstFrameAt: number | null = null;

/** Reset the per-run session fields so each camera test starts from zero. */
export function resetGestureSession(): void {
  firstFrameAt = null;
  state = {
    ...state,
    lastHand: 'NONE',
    initialized: false,
    cameraError: null,
    cameraActive: false,
    framesSeen: 0,
    frames: 0,
    handsFound: 0,
    statesFound: 0,
    lastError: null,
    avgFps: 0,
    grabMs: null,
  };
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
  const now = Date.now();
  if (firstFrameAt === null) firstFrameAt = now;
  const frames = state.frames + 1;
  // Average processed fps over the run; only trust it after half a second,
  // so the first few frames don't show a wild number.
  const elapsedSec = (now - firstFrameAt) / 1000;
  const avgFps = elapsedSec >= 0.5 ? frames / elapsedSec : state.avgFps;
  state = {
    ...state,
    frames,
    handsFound: state.handsFound + (hasHand ? 1 : 0),
    statesFound: state.statesFound + (hand !== 'NONE' ? 1 : 0),
    lastHand: hand,
    lastError: result?.error ?? state.lastError,
    avgFps: Math.round(avgFps * 10) / 10,
  };
  emit();
}

/** Record how long a grab took, fist-start → confirmed grab, in ms. */
export function reportGrabLatency(ms: number): void {
  state = { ...state, grabMs: Math.max(0, Math.round(ms)) };
  emit();
}

export function useGestureDiagnostics(): GestureDiagnostics {
  return useSyncExternalStore(subscribe, getSnapshot);
}
