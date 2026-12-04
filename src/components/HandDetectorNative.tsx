import { useEffect, useId, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Camera,
  VisionCameraProxy,
  useCameraDevice,
  useCameraFormat,
  useCameraPermission,
  useFrameProcessor,
  type Frame,
} from 'react-native-vision-camera';
import { Worklets } from 'react-native-worklets-core';
import { useSharedValue } from 'react-native-reanimated';

import { analyzeHand, createLandmarkSmoother, type HandCounts } from '@/lib/handGesture';
import {
  noteGestureFrame,
  releaseCameraStatus,
  reportCameraError,
  reportCameraStatus,
  reportFramesSeenDelta,
  reportGestureError,
  updateGestureDiagnostics,
} from '@/lib/gestureDiagnostics';
import type { HandDetectionResult } from 'expo-vision-camera-v4-mediapipe';
import type { HandDetectorProps } from './HandDetector';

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
 *
 * NOTE (2026-11-30): the mediapipe package's README claims
 * `detectHandLandmarks(frame)` is a global inside worklets, but that is
 * wrong for VisionCamera v4. In v4 a native plugin is only reachable through
 * `VisionCameraProxy.initFrameProcessorPlugin(name, options)` — the native
 * side registers this plugin under the name "handLandmarker" and never
 * injects a `detectHandLandmarks` global, so calling the bare global threw
 * `ReferenceError: Property 'detectHandLandmarks' doesn't exist` and killed
 * the app a few seconds after launch. The plugin is therefore created once
 * here and invoked with `plugin.call(frame)` inside the worklet, which is
 * the documented v4 API. The plugin's numHands/confidences are baked into
 * the generated Kotlin at prebuild time (app.json), so the init options are
 * empty.
 */
/**
 * Adaptive frame-processing rate. The camera itself runs at up to 30 fps,
 * but the expensive part (the MediaPipe plugin call) is throttled: while no
 * hand is in view it runs at 10 fps to save battery, and the moment a hand
 * appears it runs at full speed (~30 fps) so a fist is confirmed fast.
 * The rate is a shared value so the worklet reads the current one.
 */
const FRAME_INTERVAL_IDLE_MS = 100;
const FRAME_INTERVAL_ACTIVE_MS = 33;

/** Last time a worklet error was reported (module-level throttle, see below). */
let lastWorkletErrorAt = 0;

export default function HandDetectorNative({ active, standby, onState, onUnavailable, preview, noProcessor }: HandDetectorProps) {
  const device = useCameraDevice('front');
  const { hasPermission, requestPermission } = useCameraPermission();
  const [failed, setFailed] = useState(false);
  const lastProcessed = useSharedValue(0);
  const frameInterval = useSharedValue(FRAME_INTERVAL_IDLE_MS);
  // Small format for the hand tracker (~640x480, up to 30 fps): the
  // detector only needs small frames, and a small format keeps detection
  // fast. The fps target is 30 so a fist is confirmed in ~100 ms with the
  // Balanced sensitivity (3 stable frames); Math.min clamps it to what the
  // phone's format actually supports.
  //
  // NOTE (2026-12-01): this format is REQUIRED, not optional. The Camera
  // used to pass fps={30} with no format, and the session died on launch
  // with "format/format-required: The prop \"fps\" requires a format to be
  // set, but format was null!" — verified in VisionCamera 4.7.2 source:
  // CameraSession+Configuration.kt calls assertFormatRequirement("fps", ...)
  // whenever fps is set, and CameraError.kt:91 builds exactly that message.
  // fps is the only format-required prop we pass (videoStabilizationMode,
  // videoHdr and videoBitRate are not used). When no format matches, fps
  // is not sent either, so the Camera falls back to its default format
  // instead of throwing.
  const format = useCameraFormat(device, [{ videoResolution: { width: 640, height: 480 } }, { fps: 30 }]);
  // Frames the worklet received (any frame at all). Reported to the
  // diagnostics ~once a second so the Settings test can tell "the worklet
  // never runs" (seen 0) from "the plugin call fails" (seen grows, processed 0).
  // Delta-based (2026-12-04, counter fix): the old code reported the
  // per-instance total only when it hit a multiple of 30 — every swipe
  // mounts a fresh detector whose counter restarts at 0, so if no single
  // instance ever reached 30 received frames the global "seen" stayed 0
  // while "proc" (cumulative) climbed to 912. Now each instance reports
  // the frames since its last report, and the store adds them up.
  const seenTotal = useSharedValue(0);
  const lastReportedSeen = useSharedValue(0);
  // Instance id for the camera-status ownership in gestureDiagnostics: the
  // feed mounts several detectors at once, and only the mounted one's row
  // may stand.
  const instanceId = useId();

  // The native plugin instance, created once. initFrameProcessorPlugin
  // returns undefined when the native plugin was not registered (or throws
  // when frame processors are unavailable), so a missing plugin is a normal
  // failure, not a crash — see the effect below.
  const [plugin] = useState(() => {
    try {
      return VisionCameraProxy.initFrameProcessorPlugin('handLandmarker', {});
    } catch {
      return undefined;
    }
  });

  // The worklet bridge is created once (lazy useState init). It closes over
  // the first-render `onState`, which is safe here: the caller (GestureShare)
  // passes a stable callback, so the first-render one stays current.
  // Landmarks are smoothed over the last 3 frames before classification
  // (see handGesture.ts), and the processing rate adapts: a hand in view
  // means full speed, no hand means the slow idle rate.
  const [smoother] = useState(() => createLandmarkSmoother(3));
  const [handleResult] = useState(() =>
    Worklets.createRunOnJS((result: HandDetectionResult | null | undefined) => {
      const hand = result?.hands?.[0];
      frameInterval.value = hand ? FRAME_INTERVAL_ACTIVE_MS : FRAME_INTERVAL_IDLE_MS;
      const smoothed = smoother(hand ?? null);
      const analysis = smoothed ? analyzeHand(smoothed) : null;
      const handState = analysis?.state ?? 'NONE';
      // Phone-only diagnostics (see gestureDiagnostics.ts): no adb here.
      noteGestureFrame(result, handState);
      // The finger counts ride along so the transition detector can start
      // the orb's shrink early (trend), before 3 fingers are curled.
      const counts: HandCounts | undefined = analysis
        ? { curled: analysis.curled, straight: analysis.straight }
        : undefined;
      onState(handState, counts);
    }),
  );

  // A missing plugin means hand tracking can never run on this build.
  // (Derived, not an effect, so no cascading render: lint forbids setState
  // synchronously inside an effect.)
  const unavailable = failed || plugin == null;

  // Reports worklet errors to the on-screen diagnostics. Throttled in plain
  // JS (at most one report every 2 s) so a per-frame failure can't spam the
  // bridge; the diagnostics keep the first error, which is the root cause.
  const [reportWorkletError] = useState(() =>
    Worklets.createRunOnJS((message: string) => {
      const now = Date.now();
      if (now - lastWorkletErrorAt < 2000) return;
      lastWorkletErrorAt = now;
      reportGestureError(message);
    }),
  );

  // Report the plugin state for the on-screen diagnostics in Settings.
  useEffect(() => {
    updateGestureDiagnostics({ plugin: plugin ? 'ready' : 'missing' });
  }, [plugin]);

  // List every camera VisionCamera sees, and its own permission status
  // (not expo-camera's). Runs once per mount; the list is what the v4
  // troubleshooting guide asks to inspect (id, hardwareLevel).
  useEffect(() => {
    try {
      const all = Camera.getAvailableCameraDevices();
      updateGestureDiagnostics({
        devicesInfo:
          all.length === 0
            ? '0 devices'
            : `${all.length} device(s): ${all.map((d) => `${d.name} (${d.id}, ${d.position})`).join(', ')}`,
      });
    } catch (e) {
      updateGestureDiagnostics({
        devicesInfo: `list failed: ${e instanceof Error ? e.message : 'unknown error'}`,
      });
    }
    updateGestureDiagnostics({ visionPermission: Camera.getCameraPermissionStatus() });
  }, []);

  // Report the chosen front device and its formats (the v4 guide asks for
  // id and hardwareLevel when a preview stays black).
  useEffect(() => {
    if (device == null) {
      updateGestureDiagnostics({ deviceInfo: 'none', formatInfo: null });
      return;
    }
    const best = device.formats.reduce(
      (m, f) => Math.max(m, f.photoWidth * f.photoHeight),
      0,
    );
    const bestFormat = device.formats.find((f) => f.photoWidth * f.photoHeight === best);
    updateGestureDiagnostics({
      deviceInfo: `${device.name} (${device.id}) · ${device.position} · ${device.hardwareLevel}`,
      formatInfo:
        device.formats.length === 0
          ? '0 formats'
          : `${device.formats.length} formats · max photo ${bestFormat?.photoWidth ?? 0}x${bestFormat?.photoHeight ?? 0}`,
    });
  }, [device]);

  // Report whether the camera view is actually mounted, and why not.
  // "Frames processed: 0" with plugin ready + permission granted means the
  // camera never mounted (no front device found, or the video is not the
  // active one) or the worklet dies before the plugin call — this row tells
  // which one, on the phone, without adb. Ownership matters: the feed
  // mounts several detectors at once, so an inactive neighbour must not
  // overwrite the active one's 'mounted' row.
  useEffect(() => {
    reportCameraStatus(
      instanceId,
      !active ? 'inactive' : device == null ? 'no-device' : plugin == null && !noProcessor ? 'no-plugin' : 'mounted',
    );
    // Only the active instance may claim the camera is running: a standby
    // neighbour setting cameraActive=false would overwrite the active
    // one's true. The cleanup below (releaseCameraStatus) clears it when
    // the owner goes away.
    if (active) updateGestureDiagnostics({ cameraActive: true });
    return () => releaseCameraStatus(instanceId);
  }, [active, device, plugin, noProcessor, instanceId]);

  // Ask for permission once, when the detector becomes active.
  useEffect(() => {
    updateGestureDiagnostics({ visionPermission: Camera.getCameraPermissionStatus() });
    if (hasPermission) {
      updateGestureDiagnostics({ permission: 'granted' });
      return;
    }
    if (!active) return;
    let cancelled = false;
    requestPermission()
      .then((granted) => {
        if (cancelled) return;
        updateGestureDiagnostics({
          visionPermission: Camera.getCameraPermissionStatus(),
          permission: granted ? 'granted' : 'denied',
        });
        if (!granted) setFailed(true);
      })
      .catch(() => {
        if (cancelled) return;
        updateGestureDiagnostics({
          visionPermission: Camera.getCameraPermissionStatus(),
          permission: 'denied',
        });
        setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [active, hasPermission, requestPermission]);

  // Report unavailability once (no plugin, permission denied, or a camera
  // runtime error). Either way the component stays silent and the
  // long-press fallback keeps working.
  useEffect(() => {
    if (unavailable) onUnavailable?.();
  }, [unavailable, onUnavailable]);

  // Reports how many frames the worklet received since the last report
  // (cumulative across instances — see the delta note above). Called from
  // the worklet about once a second (every 30th frame), so the bridge stays
  // quiet while the count still proves the worklet is alive. The remainder
  // is flushed when this detector unmounts, so no frames are ever lost.
  const [reportSeenDelta] = useState(() =>
    Worklets.createRunOnJS((delta: number) => {
      reportFramesSeenDelta(delta);
    }),
  );
  useEffect(
    () => () => {
      const remainder = seenTotal.value - lastReportedSeen.value;
      if (remainder > 0) reportFramesSeenDelta(remainder);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const frameProcessor = useFrameProcessor(
    (frame: Frame) => {
      'worklet';
      // The whole body is guarded: previously only the plugin call was in
      // try/catch, so a failure before it (e.g. reading the throttle shared
      // value) died silently and "Frames processed" stayed 0 with no error
      // shown anywhere. Any failure is now reported to the on-screen
      // diagnostics instead of vanishing.
      try {
        // Count every frame first, before the plugin check and the throttle:
        // this is the step that separates "the worklet never runs" (seen 0)
        // from "the plugin call fails" (seen grows, processed stays 0).
        seenTotal.value += 1;
        if (seenTotal.value - lastReportedSeen.value >= 30) {
          reportSeenDelta(seenTotal.value - lastReportedSeen.value);
          lastReportedSeen.value = seenTotal.value;
        }
        if (plugin == null) return;
        // Adaptive throttle (see FRAME_INTERVAL_* above): slow while no
        // hand is in view, full speed once one appears.
        if (frame.timestamp - lastProcessed.value < frameInterval.value) return;
        lastProcessed.value = frame.timestamp;
        const result = plugin.call(frame) as HandDetectionResult | null | undefined;
        handleResult(result);
      } catch (e) {
        const message =
          typeof e === 'object' && e !== null && 'message' in e
            ? String((e as { message: unknown }).message)
            : 'Frame processor error';
        reportWorkletError(message);
      }
    },
    [plugin, handleResult, reportWorkletError, reportSeenDelta, frameInterval, lastReportedSeen],
  );

  // Full camera-session error for the on-screen diagnostics. Previously
  // onError only set a flag, so a session failure (e.g.
  // session/cannot-create-session) vanished without a trace — the preview
  // stayed black and no Error line ever appeared.
  const handleCameraError = (error: unknown) => {
    const err = error as { code?: unknown; message?: unknown; cause?: { message?: unknown; code?: unknown } };
    const detail = `${String(err.code ?? 'unknown')}: ${String(err.message ?? '')}${
      err.cause != null ? ` (cause: ${String(err.cause.message ?? err.cause.code ?? '')})` : ''
    }`;
    reportCameraError(detail);
    setFailed(true);
  };

  // A standby neighbour still mounts its Camera (isActive=false, processor
  // attached but idle) so switching to it only starts the session instead
  // of building a new one. Only an active instance binds the camera.
  if ((!active && !standby) || !hasPermission || !device || (!noProcessor && plugin == null)) return null;

  return (
    <View pointerEvents="none" style={preview ? styles.preview : styles.hidden}>
      <Camera
        device={device}
        isActive={active}
        style={StyleSheet.absoluteFill}
        onInitialized={() => updateGestureDiagnostics({ initialized: true })}
        onError={handleCameraError}
        {...(noProcessor
          ? {}
          : {
              format,
              fps: format ? Math.min(30, format.maxFps) : undefined,
              pixelFormat: 'rgb' as const,
              frameProcessor,
              photo: false,
              video: false,
              audio: false,
            })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // Invisible 1×1 surface: frames still flow, nothing is shown.
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' },
  // Visible preview used by the Settings camera test: same camera and frame
  // processor, only the surface is shown.
  preview: { width: '100%', height: 220, borderRadius: 12, overflow: 'hidden', backgroundColor: '#000' },
});
