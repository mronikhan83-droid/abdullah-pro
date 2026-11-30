/**
 * Hand-state logic for gesture share.
 *
 * Two inputs feed the same `HandState`:
 * - MediaPipe Hand Landmarker gives 21 3D points per hand; `classifyHand`
 *   decides from finger curl.
 * - MediaPipe Gesture Recognizer gives a label; `fromGestureLabel` maps it.
 * `createTransitionDetector` debounces the raw per-frame state so a flicker
 * never triggers a grab or a release by accident.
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
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Classify a hand from its 21 MediaPipe landmarks.
 *
 * A finger is curled when its tip is closer to the wrist (point 0) than its
 * base is. 3+ curled fingers => FIST, none curled => OPEN, in between => NONE.
 * Missing or short landmark arrays => NONE.
 */
export function classifyHand(landmarks: readonly HandLandmarkPoint[]): HandState {
  if (!landmarks || landmarks.length < 21) return 'NONE';
  const wrist = landmarks[0];
  if (!wrist) return 'NONE';
  let curled = 0;
  for (const { tip, base } of FINGERS) {
    const tipPoint = landmarks[tip];
    const basePoint = landmarks[base];
    if (!tipPoint || !basePoint) return 'NONE';
    if (distance(tipPoint, wrist) < distance(basePoint, wrist)) curled += 1;
  }
  if (curled >= 3) return 'FIST';
  if (curled === 0) return 'OPEN';
  return 'NONE';
}

/** Map a MediaPipe Gesture Recognizer label to a hand state. */
export function fromGestureLabel(label: string | null | undefined): HandState {
  if (label === 'Closed_Fist') return 'FIST';
  if (label === 'Open_Palm') return 'OPEN';
  return 'NONE';
}

export type HandTransition = (from: HandState, to: HandState) => void;

/**
 * Debounce raw per-frame states into stable transitions.
 *
 * A new non-NONE state only becomes "stable" after it repeats for
 * `stableFrames` consecutive frames (default 4). When the stable state
 * changes, `onTransition(from, to)` fires. NONE only resets the pending
 * count — it never changes the last stable state, so a dropped frame can't
 * cancel a fist that is still held.
 */
export function createTransitionDetector(
  onTransition: HandTransition,
  stableFrames = 4,
): (state: HandState) => void {
  let stable: HandState = 'NONE';
  let pending: HandState = 'NONE';
  let pendingCount = 0;

  return (state: HandState) => {
    if (state === 'NONE') {
      pending = 'NONE';
      pendingCount = 0;
      return;
    }
    if (state === stable) {
      pending = 'NONE';
      pendingCount = 0;
      return;
    }
    if (state !== pending) {
      pending = state;
      pendingCount = 1;
    } else {
      pendingCount += 1;
    }
    if (pendingCount >= stableFrames) {
      const from = stable;
      stable = pending;
      pending = 'NONE';
      pendingCount = 0;
      onTransition(from, stable);
    }
  };
}
