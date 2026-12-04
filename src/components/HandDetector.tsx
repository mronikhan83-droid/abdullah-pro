import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

import type { HandCounts, HandState } from '@/lib/handGesture';

export type HandDetectorProps = {
  /** When true the front camera runs; when false it is fully off. */
  active: boolean;
  /** Called every processed frame with the current hand state (and the
      finger counts, so the caller can react to the closing trend early). */
  onState: (state: HandState, counts?: HandCounts) => void;
  /** Called once when hand tracking is unavailable (unsupported platform, no permission, tracker failure). */
  onUnavailable?: () => void;
  /** Show the camera surface instead of the invisible 1×1 view (Settings test). */
  preview?: boolean;
  /**
   * Preview-only mode: run the camera with no frame processor, no fps and
   * no pixelFormat — the bare `<Camera device isActive />` from the v4
   * troubleshooting guide. If the preview appears here, the camera session
   * works and the problem is the frame processor / worklets; if it stays
   * black, the session itself never starts.
   */
  noProcessor?: boolean;
  /**
   * Keep the camera session warm without running it: the view mounts with
   * isActive=false and the frame processor attached but idle, so switching
   * to this video starts the session instead of building a new one. Used
   * for the feed's neighbouring videos; only the active one ever binds.
   */
  standby?: boolean;
};

/**
 * Front-camera hand tracker.
 *
 * The MediaPipe frame-processor plugin is Android-only, and its native code
 * is not part of the web or iOS bundles. The real implementation lives in
 * `HandDetectorNative.tsx` and is only required on Android, so web and iOS
 * never load `react-native-vision-camera` at all. On those platforms this
 * component renders nothing and reports itself unavailable once, so the
 * camera-less fallback (long-press Share, then Send) keeps working.
 */
export function HandDetector({ active, standby, onState, onUnavailable, preview, noProcessor }: HandDetectorProps) {
  const unavailableReported = useRef(false);

  useEffect(() => {
    if (Platform.OS !== 'android' && !unavailableReported.current) {
      unavailableReported.current = true;
      onUnavailable?.();
    }
  }, [onUnavailable]);

  if (Platform.OS !== 'android') return null;

  // Dynamic require: Metro only evaluates this module on Android. On web the
  // require never runs, so the vision-camera native code is never loaded.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const NativeDetector = require('./HandDetectorNative').default as React.ComponentType<HandDetectorProps>;
  return <NativeDetector active={active} standby={standby} onState={onState} onUnavailable={onUnavailable} preview={preview} noProcessor={noProcessor} />;
}
