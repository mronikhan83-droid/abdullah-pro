/**
 * Hand-state logic for gesture share.
 *
 * Two inputs feed the same `HandState`:
 * - MediaPipe Hand Landmarker gives 21 3D points per hand; `classifyHand`
 *   decides from finger curl.
 * - MediaPipe Gesture Recognizer gives a label; `fromGestureLabel` maps it.
 * `createTransitionDetector` debounces the raw per-frame state so a flicker
 * never triggers a grab or a release by accident.
 *
 * Speed and robustness (2026-12-01): the classifier works on distances
 * normalized by hand size (wrist → middle-finger base), so a hand far from
 * the camera, close to it, or tilted gives the same answer — no Y-axis
 * comparison, so rotation doesn't break it. Each finger has a dead band
 * between "curled" and "straight": a half-curled finger is ambiguous and
 * returns NONE, which never changes the last stable state (hysteresis).
 * `createLandmarkSmoother` averages the last 3 landmark sets to calm
 * per-frame jitter without adding a vote delay.
 */

export type HandState = 'OPEN' | 'FIST' | 'NONE';

/** One MediaPipe hand landmark point (coordinates normalized to [0, 1]). */
export type HandLandmarkPoint = { x: number; y: number; z?: number };

/** Finger tips and bases (MediaPipe hand landmark indices). */
const FINGERS = [
  { tip: 8, base: 5 }, // index
  { tip: 12, base: 9 }, // middle
  { tip: 16, base: 13 }, // ring
  { tip: 20, base: 17 }, // pinky
] as const;

function distance(a: HandLandmarkPoint, b: HandLandmarkPoint): number {
  'worklet';
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Curl of one finger, from tip/base distances to the wrist, normalized by
 * hand size (wrist → middle-finger base, landmark 0 → 9). A straight finger
 * has its tip roughly twice as far from the wrist as its base
 * (tip ≈ base + finger length, both ≈ one palm length); a curled finger's
 * tip folds back to about the base's distance or less. The ratio is
 * scale-invariant, so the same thresholds hold near or far.
 *
 * - ratio < 0.95: curled (tip closer than its base, with a 5% margin).
 * - ratio > 1.25: straight (well clear of a loose curl).
 * - in between: ambiguous — counts as neither, so a half-closed hand
 *   returns NONE and the transition detector keeps the last stable state.
 */
function fingerCurl(
  landmarks: readonly HandLandmarkPoint[],
  tip: number,
  base: number,
  handScale: number,
): 'curled' | 'straight' | 'ambiguous' {
  'worklet';
  const wrist = landmarks[0];
  const tipPoint = landmarks[tip];
  const basePoint = landmarks[base];
  if (!wrist || !tipPoint || !basePoint) return 'ambiguous';
  const tipNorm = distance(tipPoint, wrist) / handScale;
  const baseNorm = distance(basePoint, wrist) / handScale;
  if (baseNorm <= 0) return 'ambiguous';
  const ratio = tipNorm / baseNorm;
  if (ratio < 0.95) return 'curled';
  if (ratio > 1.25) return 'straight';
  return 'ambiguous';
}

/**
 * Whether the thumb is lying across the fingers (a fist's thumb).
 *
 * The thumb is judged by its own rule: in a fist it folds across the
 * index/middle finger bases, so its tip ends up close to landmark 5 or 9
 * (within 0.6 palm lengths). An open palm's thumb sticks out sideways, far
 * from both. Mirroring doesn't matter here — both tests are distances, and
 * distances are mirror-invariant.
 */
function thumbAcrossFingers(landmarks: readonly HandLandmarkPoint[], handScale: number): boolean {
  'worklet';
  const tip = landmarks[4];
  const indexBase = landmarks[5];
  const middleBase = landmarks[9];
  if (!tip || !indexBase || !middleBase) return false;
  return (
    Math.min(distance(tip, indexBase), distance(tip, middleBase)) / handScale < 0.6
  );
}

/**
 * Classify a hand from its 21 MediaPipe landmarks, with finger counts.
 *
 * - FIST: 3+ of the four fingers curled (the thumb is not counted — a fist
 *   with the thumb sticking out is still a fist).
 * - OPEN: 3+ fingers straight AND the thumb not lying across the fingers.
 * - Anything else (a half-closed hand, a tucked thumb, a partial view):
 *   NONE — the transition detector keeps the last stable state, so an
 *   in-between pose can neither grab nor release by accident.
 * Missing or short landmark arrays => NONE.
 *
 * The counts are returned too: the grab ring can start shrinking as soon
 * as fingers *start* closing (2+ curled, before the 3-frame confirmation),
 * so the grab feels instant while the confirmation still guards against
 * false triggers. The function is worklet-marked (pure math, no closures):
 * it can run inside the frame processor — the smoother's closure buffer
 * is the part that cannot, which is why smoothing still runs in JS.
 */
export function analyzeHand(landmarks: readonly HandLandmarkPoint[]): {
  state: HandState;
  curled: number;
  straight: number;
} {
  'worklet';
  const none = { state: 'NONE' as HandState, curled: 0, straight: 0 };
  if (!landmarks || landmarks.length < 21) return none;
  const wrist = landmarks[0];
  const middleBase = landmarks[9];
  if (!wrist || !middleBase) return none;
  const handScale = distance(wrist, middleBase);
  if (handScale <= 0) return none;

  let curled = 0;
  let straight = 0;
  for (const { tip, base } of FINGERS) {
    const curl = fingerCurl(landmarks, tip, base, handScale);
    if (curl === 'curled') curled += 1;
    else if (curl === 'straight') straight += 1;
  }

  if (curled >= 3) return { state: 'FIST', curled, straight };
  if (straight >= 3 && !thumbAcrossFingers(landmarks, handScale)) return { state: 'OPEN', curled, straight };
  return { state: 'NONE', curled, straight };
}

/** Classify a hand from its 21 MediaPipe landmarks (see `analyzeHand`). */
export function classifyHand(landmarks: readonly HandLandmarkPoint[]): HandState {
  'worklet';
  return analyzeHand(landmarks).state;
}

/** Map a MediaPipe Gesture Recognizer label to a hand state. */
export function fromGestureLabel(label: string | null | undefined): HandState {
  if (label === 'Closed_Fist') return 'FIST';
  if (label === 'Open_Palm') return 'OPEN';
  return 'NONE';
}

/**
 * Running average of the last few landmark sets (default 3).
 *
 * MediaPipe already tracks between frames, but the raw landmarks still
 * jitter by a pixel or two, which can flip a finger's ratio across a
 * threshold for one frame. Averaging 3 frames calms that without a
 * majority-vote delay: the output lags the newest frame by about one frame
 * (~33 ms at 30 fps). A frame with no hand clears the buffer, so a stale
 * hand can never linger after the hand leaves the view.
 */
export function createLandmarkSmoother(window = 3) {
  let buffer: HandLandmarkPoint[][] = [];
  return (landmarks: readonly HandLandmarkPoint[] | null | undefined): HandLandmarkPoint[] | null => {
    if (!landmarks || landmarks.length < 21) {
      buffer = [];
      return null;
    }
    buffer = [...buffer.slice(-(window - 1)), landmarks as HandLandmarkPoint[]];
    const n = buffer.length;
    return landmarks.map((_, i) => {
      let x = 0;
      let y = 0;
      let z = 0;
      for (const set of buffer) {
        const p = set[i];
        if (!p) continue;
        x += p.x;
        y += p.y;
        z += p.z ?? 0;
      }
      return { x: x / n, y: y / n, z: z / n };
    });
  };
}

export type HandTransition = (from: HandState, to: HandState, streakStartedAt: number | null) => void;

export type TransitionDetectorOptions = {
  /**
   * Fired when the stable state changes. `streakStartedAt` is the time
   * (Date.now()) of the first frame of the streak that confirmed the new
   * state, so the caller can measure e.g. fist-start → grab in ms.
   */
  onTransition: HandTransition;
  /**
   * Current stable-frames target, read fresh on every frame — so a
   * sensitivity change in Settings applies immediately, without recreating
   * the detector. Defaults to 4 when not given.
   */
  getStableFrames?: () => number;
  /**
   * Pending progress: called while a new state is being confirmed
   * (progress 0..1), and with ('NONE', 0) when nothing is pending. Used
   * for the optimistic progress ring around the grab orb.
   */
  onProgress?: (state: HandState, progress: number) => void;
  /**
   * Early-closing trend, called on every frame with the finger counts from
   * the classifier: the grab ring can start shrinking while the fingers
   * are still closing (2+ curled), before the confirmation finishes. A
   * false start rolls back gently because the ring is driven by a shared
   * value that decays when the counts drop again.
   */
  onTrend?: (curled: number, straight: number) => void;
  /**
   * Quiet window after a grab or a release, in ms (default 800): a new
   * trigger inside it is ignored, so one wobble of the hand can never
   * fire a second grab or release right after the first.
   */
  cooldownMs?: number;
};

/** Per-frame finger counts from `analyzeHand`, for the trend callback. */
export type HandCounts = { curled: number; straight: number };

/**
 * Debounce raw per-frame states into stable transitions.
 *
 * A new non-NONE state only becomes "stable" after it repeats for the
 * current `stableFrames` consecutive frames. When the stable state changes,
 * `onTransition(from, to)` fires. NONE only resets the pending count — it
 * never changes the last stable state, so a dropped or ambiguous frame
 * can't cancel a fist that is still held. That, plus the classifier's dead
 * band, is the hysteresis: entering FIST needs 3+ curled fingers, leaving
 * it needs 3+ straight ones, and anything in between holds the last state.
 */
export function createTransitionDetector(
  options: TransitionDetectorOptions,
): (state: HandState, counts?: HandCounts) => void {
  const { onTransition, getStableFrames, onProgress, onTrend, cooldownMs = 800 } = options;
  let stable: HandState = 'NONE';
  let pending: HandState = 'NONE';
  let pendingCount = 0;
  let streakStartedAt: number | null = null;
  let lastTransitionAt = 0;

  const reportProgress = () => {
    if (!onProgress) return;
    if (pending === 'NONE') onProgress('NONE', 0);
    else onProgress(pending, Math.min(1, pendingCount / Math.max(1, getStableFrames?.() ?? 4)));
  };

  const clearPending = () => {
    pending = 'NONE';
    pendingCount = 0;
    streakStartedAt = null;
    reportProgress();
  };

  return (state: HandState, counts?: HandCounts) => {
    if (counts) onTrend?.(counts.curled, counts.straight);
    if (state === 'NONE') {
      if (pending !== 'NONE') clearPending();
      return;
    }
    if (state === stable) {
      if (pending !== 'NONE') clearPending();
      return;
    }
    if (state !== pending) {
      pending = state;
      pendingCount = 1;
      streakStartedAt = Date.now();
    } else {
      pendingCount += 1;
    }
    reportProgress();
    const target = Math.max(1, getStableFrames?.() ?? 4);
    if (pendingCount >= target) {
      // Cooldown: a trigger inside the quiet window after the previous
      // one is ignored — one wobble must never double-grab or double-send.
      if (Date.now() - lastTransitionAt < cooldownMs) {
        clearPending();
        return;
      }
      const from = stable;
      const startedAt = streakStartedAt;
      stable = pending;
      pending = 'NONE';
      pendingCount = 0;
      streakStartedAt = null;
      lastTransitionAt = Date.now();
      reportProgress();
      onTransition(from, stable, startedAt);
    }
  };
}
