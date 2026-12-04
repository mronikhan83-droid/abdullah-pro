import { useSyncExternalStore } from 'react';
import { useFrameCallback } from 'react-native-reanimated';

/**
 * Simple-animation mode for weaker phones (2026-12-04, share animation).
 *
 * The grab/release effects are capped at 10 particles and run on the UI
 * thread, but a weak phone can still drop frames. There is no reliable
 * on-device frame-rate signal without a native probe, so the app measures
 * the real thing instead: the first grab/release animation samples its own
 * UI-thread frame times, and if the average frame takes longer than ~22 ms
 * (≈45 fps) the app permanently switches to the simple variant for the
 * rest of the session (4 particles, no trail). Reduce motion (the OS
 * accessibility setting) always takes the simple path too — see GestureOrb.
 */

let simple = false;
let probed = false;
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

export function useSimpleAnimations(): boolean {
  return useSyncExternalStore(subscribe, () => simple);
}

/** Current value, for code that reads it outside React. */
export function isSimpleAnimations(): boolean {
  return simple;
}

export function setSimpleAnimations(on: boolean): void {
  if (simple === on) return;
  simple = on;
  emit();
}

/**
 * Sample UI-thread frame times while `active`, once per app session.
 * Call it from the grab/release animation: if the phone can't hold ~45 fps
 * during the effect, later effects run the simple variant instead.
 */
export function useAnimationFpsProbe(active: boolean): void {
  useFrameCallback((frameInfo) => {
    if (!active || probed) return;
    const dt = frameInfo.timeSincePreviousFrame ?? 0;
    if (dt > 0 && dt < 250) probeSamples.push(dt);
    if (probeSamples.length >= 40) {
      probed = true;
      const avg = probeSamples.reduce((a, b) => a + b, 0) / probeSamples.length;
      if (avg > 22) setSimpleAnimations(true);
    }
  }, active);
}

/** Frame-time samples for the one probe run (module-level: the callback must survive re-renders). */
const probeSamples: number[] = [];
