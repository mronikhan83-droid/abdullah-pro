import { useSyncExternalStore } from 'react';
import { runOnJS, useFrameCallback, useSharedValue } from 'react-native-reanimated';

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
 * Sample UI-thread frame times while `active`, once per probe run.
 * Call it from the grab/release animation: if the phone can't hold ~45 fps
 * during the effect, later effects run the simple variant instead.
 *
 * NOTE (2026-12-04, crash fix): the probe state MUST live in shared
 * values. The first version kept it in module-level `let` variables and
 * assigned `probed = true` inside the `useFrameCallback` worklet. The
 * worklets Babel plugin captures closure variables as
 * `const {...} = this.__closure`, so that assignment made the generated
 * worklet code unparseable for Hermes ("invalid assignment left-hand
 * side") — the UI runtime threw a CppException the moment GrabOrb mounted
 * (first fist grab) and the app was killed. Proven locally by
 * Hermes-parsing every worklet code string in the app (20 in total): this
 * was the only one that failed. The verdict now crosses to JS via `runOnJS` —
 * a plain JS call from a worklet would also have failed at runtime.
 * See scripts/check-worklets.cjs, which guards against a repeat.
 */
export function useAnimationFpsProbe(active: boolean): void {
  const probedSV = useSharedValue(false);
  const samplesSV = useSharedValue<number[]>([]);
  useFrameCallback((frameInfo) => {
    if (!active || probedSV.value) return;
    const dt = frameInfo.timeSincePreviousFrame ?? 0;
    if (dt <= 0 || dt >= 250) return;
    const next = [...samplesSV.value, dt];
    samplesSV.value = next;
    if (next.length >= 40) {
      probedSV.value = true;
      const avg = next.reduce((a, b) => a + b, 0) / next.length;
      if (avg > 22) runOnJS(setSimpleAnimations)(true);
    }
  }, active);
}
