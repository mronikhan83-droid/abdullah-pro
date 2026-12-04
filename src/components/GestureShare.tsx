import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { HandDetector } from './HandDetector';
import { HoldCountdownRing, ReleaseOrb, type ReleasePhase } from './GestureOrb';
import { clearHeld, getGestureSensitivity, grabVideo, stableFramesFor, useGestureShare } from '@/lib/gestureShare';
import { reportGrabLatency, useGestureDiagnostics } from '@/lib/gestureDiagnostics';
import { useDevMode } from '@/lib/devMode';
import { createTransitionDetector, type HandCounts, type HandState } from '@/lib/handGesture';
import { colors, radius } from '@/lib/theme';
import type { Message } from '@/lib/types';

/**
 * Listens for the grab/release gestures and translates them into callbacks.
 *
 * OPEN → FIST (held steady) grabs, FIST → OPEN releases. The camera only
 * runs when the parent says `active` AND the gesture-share setting is on, so
 * turning the feature off in Settings guarantees the camera never starts.
 * Only one listener is ever active at a time (the active video, or the open
 * chat while a video is held), so only one camera runs at once.
 *
 * `standby` keeps the camera session warm on a neighbouring video
 * (mounted, not active) so switching videos doesn't stop and restart the
 * session — the camera only binds while `active`, so this never runs two
 * cameras at once.
 *
 * Progress lives in a shared value (ছ): the detector writes it and the
 * ring reads it on the UI thread — no React state per frame. The trend
 * callback fills it early (fingers closing → the ring starts moving before
 * 3 fingers are curled), so the grab feels fast; the confirmed transition
 * still needs the stable frames.
 */
export function HandGestureListener({
  active,
  standby,
  onGrab,
  onRelease,
  progressSV,
}: {
  active: boolean;
  standby?: boolean;
  onGrab?: () => void;
  onRelease?: () => void;
  /** Fist-confirmation progress 0..1, written by the detector (UI thread).
      Optional: the chat listener has no ring to fill. */
  progressSV?: SharedValue<number>;
}) {
  const { enabled } = useGestureShare();
  // The transition detector is created once (lazy useState init) so its
  // frame-streak state survives re-renders. It closes over the first-render
  // callbacks, which is safe here: onGrab only needs the video id (stable
  // per post), and onRelease is the ref-guarded release below, so a stale
  // call cannot double-send.
  // Sensitivity is read through the store (getGestureSensitivity), not a
  // ref, so a change in Settings applies on the very next frame.
  const [detector] = useState(() =>
    createTransitionDetector({
      onTransition: (from, to, streakStartedAt) => {
        if (from === 'OPEN' && to === 'FIST') {
          if (streakStartedAt != null) {
            reportGrabLatency(Date.now() - streakStartedAt);
          }
          if (progressSV) progressSV.value = 1;
          onGrab?.();
        } else if (from === 'FIST' && to === 'OPEN') {
          if (progressSV) progressSV.value = 0;
          onRelease?.();
        }
      },
      getStableFrames: () => stableFramesFor(getGestureSensitivity()),
      onProgress: (state, progress) => {
        if (!progressSV) return;
        if (state === 'FIST') progressSV.value = Math.max(progressSV.value, progress);
        else if (state === 'NONE') progressSV.value = 0;
      },
      onTrend: (curled, _straight) => {
        // Early prediction (ছ.4): as soon as fingers start closing, the
        // ring starts moving — up to 70% of the way from the trend alone,
        // the rest only from confirmed stable frames. A false start rolls
        // back gently: the next OPEN/NONE frame zeroes the trend part.
        if (progressSV && curled > 0) progressSV.value = Math.max(progressSV.value, (curled / 3) * 0.7);
      },
      cooldownMs: 800,
    }),
  );

  const handleState = useCallback(
    (state: HandState, counts?: HandCounts) => {
      detector(state, counts);
    },
    [detector],
  );

  if (!enabled) return null;
  return <HandDetector active={active} standby={standby} onState={handleState} />;
}

/** Small lime pill over a video while that video is held, with its thumbnail. */
export function GrabToast({ videoId }: { videoId: string }) {
  const { heldVideoId, heldThumbnailUri } = useGestureShare();
  if (heldVideoId !== videoId) return null;
  return (
    <View pointerEvents="none" style={styles.toastWrap}>
      <View style={styles.toast}>
        {heldThumbnailUri ? (
          <Image
            source={{ uri: heldThumbnailUri }}
            style={styles.toastThumb}
            contentFit="cover"
            cachePolicy="memory-disk"
          />
        ) : (
          <Ionicons name="hand-left-outline" size={14} color={colors.limeText} />
        )}
        <Text style={styles.toastText}>Video held · open a chat to send</Text>
      </View>
    </View>
  );
}

/**
 * Live feedback that the tracker sees a hand, shown on the active video
 * while the camera runs. Without this, a silent tracker looks identical to
 * a working one until the fist actually grabs — this pill tells the user
 * (and the diagnostics in Settings) in the moment whether their hand is
 * being seen at all. Hidden when no frames have been processed yet or no
 * hand is in view.
 */
export function HandSeenIndicator({ active }: { active: boolean }) {
  const { lastHand, frames } = useGestureDiagnostics();
  if (!active || frames === 0 || lastHand === 'NONE') return null;
  return (
    <View pointerEvents="none" style={styles.seenWrap}>
      <View style={styles.seenPill}>
        <Ionicons name="hand-left-outline" size={12} color={colors.lime} />
        <Text style={styles.seenText}>{lastHand === 'FIST' ? 'Fist held' : 'Hand seen'}</Text>
      </View>
    </View>
  );
}

/**
 * Gentle expanding ring around the status dot while a hand is in view
 * (UI thread only: scale + opacity repeat, no React state per frame).
 */
function DotPulseRing() {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(withTiming(1, { duration: 1300, easing: Easing.out(Easing.cubic) }), -1);
  }, [t]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.55 * (1 - t.value),
    transform: [{ scale: 1 + 0.55 * t.value }],
  }));
  return <Animated.View pointerEvents="none" style={[styles.dotPulse, style]} />;
}

/**
 * Corner dot that says the tracker sees the user, on the video and in the
 * chat. Dimmed while the camera runs with no hand in view, a lime ring
 * when a hand is found, filled lime when it's a fist. Small and always in
 * the same corner, so the user can tell at a glance whether they are
 * being tracked.
 *
 * Tapping it toggles Gesture share on/off (ছ.7): off means the camera
 * stops at once — no green indicator, no battery drain. The Settings
 * switch does the same thing.
 */
export function HandStatusDot({ active, style, onToggle }: { active: boolean; style?: ViewStyle; onToggle?: () => void }) {
  const { enabled } = useGestureShare();
  const { lastHand } = useGestureDiagnostics();
  if (!active || !enabled) return null;
  const fist = lastHand === 'FIST';
  const seen = lastHand !== 'NONE';
  return (
    <Pressable
      onPress={onToggle}
      hitSlop={10}
      style={[styles.dotWrap, style]}
      accessibilityLabel="Gesture share on or off"
      accessibilityRole="button"
    >
      {seen ? <DotPulseRing /> : null}
      <View style={[styles.dot, fist ? styles.dotFist : seen ? styles.dotSeen : styles.dotIdle]}>
        <Ionicons
          name="hand-left-outline"
          size={15}
          color={fist ? colors.limeText : seen ? colors.lime : colors.textMuted}
        />
      </View>
    </Pressable>
  );
}

/**
 * Tiny debug line on the active video: camera state and the per-step frame
 * counters. Unlike the HandSeenIndicator (hidden until a hand is seen),
 * this always shows while the camera should be running, so a dead tracker
 * is visible on the video itself — "cam: inactive · 0 seen · 0 proc" means
 * the camera never started, "30 seen · 0 proc" means frames arrive but the
 * plugin call fails.
 *
 * Developer menu only (ঘ/চ): normal users never see it. Enable it from
 * Settings by tapping "About VYBE" 7 times.
 */
export function CameraDebugBadge({ active }: { active: boolean }) {
  const { enabled } = useGestureShare();
  const devMode = useDevMode();
  const { camera, framesSeen, frames } = useGestureDiagnostics();
  if (!active || !enabled || !devMode) return null;
  return (
    <View pointerEvents="none" style={styles.debugWrap}>
      <Text style={styles.debugText}>
        cam: {camera} · {framesSeen} seen · {frames} proc
      </Text>
    </View>
  );
}

/**
 * Send the held video immediately when the hand opens (or Send is tapped).
 *
 * No waiting window: the moment `release()` runs, the held video is
 * cleared and the message is sent. A second release while one is in
 * flight is ignored (sendingRef), so the video can never be sent twice.
 * If sending fails, the video is held again so the user can try again —
 * `send()` itself already shows the error, so this hook never throws.
 *
 * `phase` drives the release orb in the banner: 'flying' while the send
 * is in flight, 'burst' once the message is saved (the card springs in
 * behind the burst), back to 'idle' after.
 */
export function useHeldRelease(
  send: (videoId: string) => Promise<Message | null>,
  onSent: (saved: Message) => void,
) {
  const { heldVideoId, heldThumbnailUri } = useGestureShare();
  const [phase, setPhase] = useState<ReleasePhase>('idle');
  const sendingRef = useRef(false);
  const heldRef = useRef(heldVideoId);
  const thumbRef = useRef(heldThumbnailUri);
  const sendRef = useRef(send);
  const onSentRef = useRef(onSent);
  const burstTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    sendRef.current = send;
    onSentRef.current = onSent;
    heldRef.current = heldVideoId;
    thumbRef.current = heldThumbnailUri;
  });

  useEffect(
    () => () => {
      if (burstTimer.current !== null) clearTimeout(burstTimer.current);
    },
    [],
  );

  const release = useCallback(async () => {
    const videoId = heldRef.current;
    if (!videoId || sendingRef.current) return;
    // Capture the thumbnail before clearHeld() drops it, so a failed send
    // can hold the video again with its thumbnail intact.
    const thumbnailUri = thumbRef.current;
    sendingRef.current = true;
    setPhase('flying');
    // The hold clears the moment sending starts — not after a wait.
    clearHeld();
    // Two-step release haptic (জ): a soft tap as the orb starts flying,
    // the Success buzz only when the burst lands (below).
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      const saved = await sendRef.current(videoId);
      if (!saved) {
        // send() already showed the error; hold the video again.
        setPhase('idle');
        grabVideo(videoId, thumbnailUri);
        return;
      }
      onSentRef.current(saved);
      setPhase('burst');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      burstTimer.current = setTimeout(() => setPhase('idle'), 400);
    } catch {
      // Unexpected failure (send() itself never throws): keep the hold.
      setPhase('idle');
      grabVideo(videoId, thumbnailUri);
    } finally {
      sendingRef.current = false;
    }
  }, []);

  return { phase, release };
}

/**
 * Banner above the chat composer while a video is held.
 *
 * A purple → lime gradient border (RN has no gradient borders, so an
 * expo-linear-gradient wrapper with ~1.5 padding around the surface
 * view). The glowing orb sits at the left — thumbnail crop from the
 * store, ringed by the 60-second countdown while held; when the hand
 * opens (or Send is tapped) it flies up toward the new message and bursts
 * once the message is saved. Send also sends immediately. The buttons hide
 * while a send is in flight.
 */
export function HeldBanner({
  heldVideoId,
  phase,
  onSend,
  onClose,
}: {
  heldVideoId: string | null;
  phase: ReleasePhase;
  onSend: () => void;
  onClose: () => void;
}) {
  if (!heldVideoId && phase === 'idle') return null;
  return (
    <LinearGradient
      colors={[colors.primary, colors.lime]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 0 }}
      style={styles.bannerGradient}
    >
      <View style={styles.bannerInner}>
        <HoldCountdownRing size={30}>
          <ReleaseOrb phase={phase} />
        </HoldCountdownRing>
        <Text style={[styles.bannerText, { flex: 1 }]}>Video held — open your hand to send</Text>
        {phase === 'idle' ? (
          <>
            <Pressable onPress={onSend} style={styles.sendBtn}>
              <Ionicons name="send" size={15} color={colors.limeText} />
              <Text style={styles.sendText}>Send</Text>
            </Pressable>
            <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn}>
              <Ionicons name="close" size={18} color={colors.textMuted} />
            </Pressable>
          </>
        ) : null}
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  toastWrap: { position: 'absolute', top: 76, left: 0, right: 0, alignItems: 'center', zIndex: 5 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.lime,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 8,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  toastText: { color: colors.limeText, fontSize: 13, fontWeight: '700' },
  toastThumb: { width: 28, height: 28, borderRadius: 14 },
  seenWrap: { position: 'absolute', top: 118, left: 0, right: 0, alignItems: 'center', zIndex: 5 },
  seenPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(21, 21, 28, 0.85)',
    borderWidth: 1,
    borderColor: colors.lime,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
    shadowColor: colors.lime,
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
    elevation: 4,
  },
  seenText: { color: colors.lime, fontSize: 12, fontWeight: '700' },
  dotWrap: { position: 'absolute', top: 56, right: 12, zIndex: 5 },
  dot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    backgroundColor: 'rgba(11, 11, 16, 0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotIdle: { borderColor: colors.textMuted, opacity: 0.6 },
  dotSeen: { borderColor: colors.lime },
  dotFist: { backgroundColor: colors.lime, borderColor: colors.lime },
  dotPulse: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: colors.lime,
  },
  debugWrap: { position: 'absolute', top: 152, left: 0, right: 0, alignItems: 'center', zIndex: 5 },
  debugText: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 11,
    fontWeight: '600',
    backgroundColor: 'rgba(0,0,0,0.5)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: 'hidden',
  },
  bannerGradient: {
    marginHorizontal: 12,
    marginTop: 10,
    padding: 1.5,
    borderRadius: radius.lg + 1.5,
  },
  bannerInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
  },
  bannerText: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '600' },
  sendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.lime,
    borderRadius: radius.pill,
    paddingHorizontal: 16,
    paddingVertical: 8,
    shadowColor: colors.lime,
    shadowOpacity: 0.45,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  sendText: { color: colors.limeText, fontSize: 14, fontWeight: '800' },
  closeBtn: { padding: 2 },
});
