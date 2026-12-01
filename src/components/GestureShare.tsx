import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { HandDetector } from './HandDetector';
import { clearHeld, useGestureShare } from '@/lib/gestureShare';
import { useGestureDiagnostics } from '@/lib/gestureDiagnostics';
import { createTransitionDetector, type HandState } from '@/lib/handGesture';
import { colors, radius } from '@/lib/theme';

/**
 * Listens for the grab/release gestures and translates them into callbacks.
 *
 * OPEN → FIST (held steady) grabs, FIST → OPEN releases. The camera only
 * runs when the parent says `active` AND the gesture-share setting is on, so
 * turning the feature off in Settings guarantees the camera never starts.
 * Only one listener is ever active at a time (the active video, or the open
 * chat while a video is held), so only one camera runs at once.
 */
export function HandGestureListener({
  active,
  onGrab,
  onRelease,
}: {
  active: boolean;
  onGrab?: () => void;
  onRelease?: () => void;
}) {
  const { enabled } = useGestureShare();
  // The transition detector is created once (lazy useState init) so its
  // frame-streak state survives re-renders. It closes over the first-render
  // callbacks, which is safe here: the video grab only needs the video id
  // (stable per post), and the chat release is guarded by the 3-second
  // timer in useHeldRelease, so a stale call cannot double-send.
  const [detector] = useState(() =>
    // 3 stable frames (~150 ms at 20 fps) before a transition fires: fast
    // enough to feel instant, still guarded against a one-frame flicker.
    createTransitionDetector((from, to) => {
      if (from === 'OPEN' && to === 'FIST') onGrab?.();
      else if (from === 'FIST' && to === 'OPEN') onRelease?.();
    }, 3),
  );

  const handleState = useCallback(
    (state: HandState) => {
      detector(state);
    },
    [detector],
  );

  if (!enabled) return null;
  return <HandDetector active={active} onState={handleState} />;
}

/** Small lime pill over a video while that video is held. */
export function GrabToast({ videoId }: { videoId: string }) {
  const { heldVideoId } = useGestureShare();
  if (heldVideoId !== videoId) return null;
  return (
    <View pointerEvents="none" style={styles.toastWrap}>
      <View style={styles.toast}>
        <Ionicons name="hand-left-outline" size={14} color={colors.limeText} />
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
 * Tiny debug line on the active video: camera state and the per-step frame
 * counters. Unlike the HandSeenIndicator (hidden until a hand is seen),
 * this always shows while the camera should be running, so a dead tracker
 * is visible on the video itself — "cam: inactive · 0 seen · 0 proc" means
 * the camera never started, "30 seen · 0 proc" means frames arrive but the
 * plugin call fails.
 */
export function CameraDebugBadge({ active }: { active: boolean }) {
  const { enabled } = useGestureShare();
  const { camera, framesSeen, frames } = useGestureDiagnostics();
  if (!active || !enabled) return null;
  return (
    <View pointerEvents="none" style={styles.debugWrap}>
      <Text style={styles.debugText}>
        cam: {camera} · {framesSeen} seen · {frames} proc
      </Text>
    </View>
  );
}

/**
 * The 3-second "Sending…" window after a release.
 *
 * Call `release()` to start it; `undo()` cancels it. If the window runs out,
 * `send(videoId)` is called and the held video is cleared. If sending fails,
 * the video stays held so the user can try again.
 */
export function useHeldRelease(send: (videoId: string) => Promise<void>) {
  const { heldVideoId } = useGestureShare();
  const [sending, setSending] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sendRef = useRef(send);
  const heldRef = useRef(heldVideoId);

  useEffect(() => {
    sendRef.current = send;
    heldRef.current = heldVideoId;
  });

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  const release = useCallback(() => {
    const videoId = heldRef.current;
    if (!videoId || sending || timer.current !== null) return;
    setSending(true);
    timer.current = setTimeout(async () => {
      timer.current = null;
      // The hold may have expired (60 s) while the window was open.
      if (heldRef.current !== videoId) {
        setSending(false);
        return;
      }
      try {
        await sendRef.current(videoId);
        clearHeld();
      } catch {
        // send() already surfaced the error; keep the video held.
      } finally {
        setSending(false);
      }
    }, 3000);
  }, [sending]);

  const undo = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    setSending(false);
  }, []);

  return { sending, release, undo };
}

/** Banner above the chat composer while a video is held. */
export function HeldBanner({
  heldVideoId,
  sending,
  onSend,
  onClose,
  onUndo,
}: {
  heldVideoId: string | null;
  sending: boolean;
  onSend: () => void;
  onClose: () => void;
  onUndo: () => void;
}) {
  if (!heldVideoId && !sending) return null;
  return (
    <View style={styles.banner}>
      <Ionicons name="hand-left-outline" size={18} color={colors.lime} />
      {sending ? (
        <>
          <Text style={styles.bannerText}>Sending…</Text>
          <Pressable onPress={onUndo} hitSlop={8} style={styles.undoBtn}>
            <Text style={styles.undoText}>Undo</Text>
          </Pressable>
        </>
      ) : (
        <>
          <Text style={[styles.bannerText, { flex: 1 }]}>Video held — open your hand to send</Text>
          <Pressable onPress={onSend} style={styles.sendBtn}>
            <Text style={styles.sendText}>Send</Text>
          </Pressable>
          <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn}>
            <Ionicons name="close" size={18} color={colors.textMuted} />
          </Pressable>
        </>
      )}
    </View>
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
  seenWrap: { position: 'absolute', top: 118, left: 0, right: 0, alignItems: 'center', zIndex: 5 },
  seenPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(11, 11, 16, 0.75)',
    borderWidth: 1,
    borderColor: colors.lime,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  seenText: { color: colors.lime, fontSize: 12, fontWeight: '700' },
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
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 12,
    marginTop: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  bannerText: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '600' },
  sendBtn: { backgroundColor: colors.lime, borderRadius: radius.pill, paddingHorizontal: 16, paddingVertical: 8 },
  sendText: { color: colors.limeText, fontSize: 14, fontWeight: '800' },
  undoBtn: { paddingHorizontal: 8, paddingVertical: 6 },
  undoText: { color: colors.lime, fontSize: 14, fontWeight: '700' },
  closeBtn: { padding: 2 },
});
