import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Camera, useCameraDevice, useCameraPermission, useFrameProcessor, type Frame } from 'react-native-vision-camera';
import { Worklets } from 'react-native-worklets-core';
import { useSharedValue } from 'react-native-reanimated';

import { classifyHand } from '@/lib/handGesture';
import type { HandDetectionResult } from 'expo-vision-camera-v4-mediapipe';
import type { HandDetectorProps } from './HandDetector';

// Injected natively by the expo-vision-camera-v4-mediapipe frame processor
// plugin. It only exists inside a frame-processor worklet on Android.
declare const detectHandLandmarks: (frame: Frame) => HandDetectionResult | null | undefined;

/** Process at most one frame every 80 ms (~12.5 fps) to save battery. */
const FRAME_INTERVAL_MS = 80;

/**
 * Android-only hand tracker (loaded solely from HandDetector.tsx on Android).
 *
 * Runs the front camera with the MediaPipe Hand Landmarker frame processor
 * (`pixelFormat="rgb"` — the plugin needs RGBA_8888 and fails on YUV) and
 * reports the hand state for every processed frame. The camera view itself
 * is 1×1 px and invisible: only the frames are needed.
 *
 * Any failure — no permission, no front camera, tracker error — fails
 * silently: the component renders nothing and calls `onUnavailable` once,
 * so the camera-less fallback keeps working.
 */
export default function HandDetectorNative({ active, onState, onUnavailable }: HandDetectorProps) {
  const device = useCameraDevice('front');
  const { hasPermission, requestPermission } = useCameraPermission();
  const [failed, setFailed] = useState(false);
  const lastProcessed = useSharedValue(0);

  // The worklet bridge is created once (lazy useState init). It closes over
  // the first-render `onState`, which is safe here: the caller (GestureShare)
  // passes a stable callback, so the first-render one stays current.
  const [handleResult] = useState(() =>
    Worklets.createRunOnJS((result: HandDetectionResult | null | undefined) => {
      const hand = result?.hands?.[0];
      onState(hand ? classifyHand(hand) : 'NONE');
    }),
  );

  // Ask for permission once, when the detector becomes active.
  useEffect(() => {
    if (!active || hasPermission) return;
    let cancelled = false;
    requestPermission()
      .then((granted) => {
        if (!cancelled && !granted) setFailed(true);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [active, hasPermission, requestPermission]);

  // Report unavailability once (permission denied, or a camera runtime
  // error). Either way the component stays silent and the long-press
  // fallback keeps working.
  useEffect(() => {
    if (failed) onUnavailable?.();
  }, [failed, onUnavailable]);

  const frameProcessor = useFrameProcessor(
    (frame) => {
      'worklet';
      if (frame.timestamp - lastProcessed.value < FRAME_INTERVAL_MS) return;
      lastProcessed.value = frame.timestamp;
      try {
        const result = detectHandLandmarks(frame);
        handleResult(result);
      } catch {
        // Tracker hiccup on this frame: ignore it silently. A persistent
        // failure surfaces through the camera's onError instead.
      }
    },
    [handleResult],
  );

  if (!active || !hasPermission || !device) return null;

  return (
    <View pointerEvents="none" style={styles.hidden}>
      <Camera
        device={device}
        isActive={active}
        pixelFormat="rgb"
        fps={15}
        frameProcessor={frameProcessor}
        photo={false}
        video={false}
        audio={false}
        style={StyleSheet.absoluteFill}
        onError={() => setFailed(true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // Invisible 1×1 surface: frames still flow, nothing is shown.
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' },
});
