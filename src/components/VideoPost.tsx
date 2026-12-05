import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Platform, Pressable, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import { useEvent, useEventListener } from 'expo';
import AnimatedRe, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { Avatar, type IconName } from '@/components/ui';
import { GrabToast, CameraDebugBadge, HandGestureListener, HandSeenIndicator, HandStatusDot } from '@/components/GestureShare';
import { GrabOrb, GrabProgressRing, GrabRipple, GrabVignette } from '@/components/GestureOrb';
import { grabVideo, markGestureTipSeen, setGestureShareEnabled, useGestureShare } from '@/lib/gestureShare';
import { useDevMode } from '@/lib/devMode';
import { claimPlaying, releasePlaying, useCurrentlyPlayingId } from '@/lib/playback';
import { Alert } from '@/lib/alert';
import { errorMessage } from '@/lib/errors';
import { deleteVideo, registerView, setFollowing, setLiked, setSaved } from '@/lib/api';
import { emit } from '@/lib/events';
import { compact, tokenizeCaption } from '@/lib/format';
import { confirmBlock, openReport } from '@/lib/safety';
import { useActionSheet } from '@/providers/ActionSheetProvider';
import { colors, radius } from '@/lib/theme';
import type { FeedVideo } from '@/lib/types';

type Props = {
  video: FeedVideo;
  height: number;
  /** The post is the one on screen. */
  active: boolean;
  /** Keep a player alive (active post and its neighbours) so swipes start instantly. */
  mounted: boolean;
  /** The screen holding the feed is focused. */
  screenFocused: boolean;
  meId?: string;
  onChange: (video: FeedVideo) => void;
  /** The active video played to the end — the feed may advance to the next one. */
  onEnded?: (videoId: string) => void;
};

const DOUBLE_TAP_MS = 260;

/**
 * Pause/mute/rewind a hook-returned player. Module-level: the hooks
 * immutability rule flags direct property assignments on `player` inside
 * the component (`player.muted = …`), so they live here instead.
 */
function setPlayerPlaying(player: VideoPlayer, playing: boolean, muted: boolean, rewind: boolean) {
  player.muted = muted;
  if (playing) {
    player.play();
  } else {
    player.pause();
    if (rewind) player.currentTime = 0;
  }
}

function VideoPostImpl({ video, height, active, mounted, screenFocused, meId, onChange, onEnded }: Props) {
  const player = useVideoPlayer(
    mounted ? { uri: video.video_url, useCaching: true } : null,
    (p) => {
      p.loop = true;
      p.timeUpdateEventInterval = 0.25;
      // Browsers only allow autoplay without sound.
      p.muted = Platform.OS === 'web';
    },
  );

  // Loading state (slow-start fix): while the player is still buffering
  // the poster overlay below shows the thumbnail + spinner instead of a
  // black screen. 'readyToPlay' means enough data is buffered to start.
  // (useEvent yields null until the first event fires.)
  const statusEvent = useEvent(player, 'statusChange', { status: 'loading' });
  const status = statusEvent?.status ?? 'loading';

  const [userPaused, setUserPaused] = useState(false);
  // Reset a manual pause when the post leaves the screen (state adjusted during render, per React docs).
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active) setUserPaused(false);
  }
  const shouldPlay = active && screenFocused && !userPaused;

  // ── Sound overlap (ক): one global "currently playing id". A player that
  // stops playing pauses AND mutes AND (when it is no longer the active
  // post) rewinds to 0 — immediately, in the effect body and again in the
  // cleanup, so an unmount can never leave sound behind. The old code had
  // no cleanup and returned early when `mounted` flipped false, so the
  // pause was never issued; and expo-video releases the old native player
  // only on a later effect, so the sound kept playing until that landed.
  useEffect(() => {
    if (!mounted) return;
    if (shouldPlay) {
      claimPlaying(video.id);
      // Native only: on web the player stays muted (autoplay policy, as before).
      setPlayerPlaying(player, true, Platform.OS === 'web', false);
    } else {
      setPlayerPlaying(player, false, true, !active);
    }
    return () => {
      setPlayerPlaying(player, false, true, false);
      releasePlaying(video.id);
    };
  }, [player, mounted, shouldPlay, active, video.id]);

  // Belt and braces for a fast swipe: if another video claimed the global
  // slot while this one was still playing, stop at once instead of waiting
  // for this post's own effect to run.
  const claimedId = useCurrentlyPlayingId();
  useEffect(() => {
    if (!mounted || !shouldPlay) return;
    if (claimedId !== null && claimedId !== video.id) {
      setPlayerPlaying(player, false, true, false);
    }
  }, [claimedId, mounted, shouldPlay, video.id, player]);

  // Count a view once someone has watched for 2 seconds.
  const viewed = useRef(false);
  useEffect(() => {
    if (!shouldPlay || viewed.current) return;
    const t = setTimeout(() => {
      viewed.current = true;
      registerView(video.id).catch(() => {});
    }, 2000);
    return () => clearTimeout(t);
  }, [shouldPlay, video.id]);

  const duration = player.duration || video.duration || 0;

  // ── Interactions ──
  const update = (patch: Partial<FeedVideo>) => onChange({ ...video, ...patch });

  const toggleLike = (forceOn = false) => {
    const next = forceOn ? true : !video.liked_by_me;
    if (next === video.liked_by_me) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    update({ liked_by_me: next, likes_count: video.likes_count + (next ? 1 : -1) });
    setLiked(video.id, next).catch(() => update({ liked_by_me: !next }));
  };

  const toggleSave = () => {
    const next = !video.saved_by_me;
    Haptics.selectionAsync().catch(() => {});
    update({ saved_by_me: next, saves_count: video.saves_count + (next ? 1 : -1) });
    setSaved(video.id, next).catch(() => update({ saved_by_me: !next }));
  };

  const follow = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    emit('follow', { userId: video.user_id, following: true });
    setFollowing(video.user_id, true).catch(() => emit('follow', { userId: video.user_id, following: false }));
  };

  const share = () => router.push({ pathname: '/share/[id]', params: { id: video.id } });

  // The video frame shrinks slightly into the orb on grab (জ) — UI thread only.
  // A small tilt joins the shrink, so the card feels like it is being
  // picked up off the screen (graphics, 2026-12-05).
  const videoScale = useSharedValue(1);
  const videoRotate = useSharedValue(0);
  const videoAnimStyle = useAnimatedStyle(() => ({ transform: [{ scale: videoScale.value }, { rotate: `${videoRotate.value}deg` }] }));

  // Grab the video: long-press Share, or close a fist in front of the camera.
  // The thumbnail goes into the store so the docked orb, the toast and the
  // chat banner can show which video is held (graphics overhaul, 2026-12-04).
  const grab = () => {
    grabVideo(video.id, video.thumbnail_url);
    // Reanimated shared values are designed to be assigned from handlers;
    // the hooks immutability rule does not model them.
    // eslint-disable-next-line react-hooks/immutability
    videoScale.value = withSequence(withTiming(0.94, { duration: 150 }), withSpring(1, { damping: 14, stiffness: 220 }));
    // eslint-disable-next-line react-hooks/immutability
    videoRotate.value = withSequence(withTiming(-2, { duration: 150 }), withSpring(0, { damping: 14, stiffness: 220 }));
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
  };

  // Gesture share UI state: which video is held, and the first-time tip (shown once ever).
  const { heldVideoId, enabled: gestureEnabled, tipSeen } = useGestureShare();
  // Fist-confirmation progress lives in a shared value (ছ): the detector
  // writes it from the frame processor path and the ring reads it on the
  // UI thread — no React state, no re-render per frame.
  const grabProgressSV = useSharedValue(0);

  // ── Auto-advance (2026-12-05): when the active video ends, the feed
  // moves to the next one instead of looping forever (loop stays true, so
  // the last video and the guarded cases below keep looping as before).
  //
  // End signal, proven in the installed expo-video native source:
  // - iOS emits `playToEnd` even with loop on (VideoPlayer.swift
  //   onPlayedToEnd emits first, then seeks to zero when looping).
  // - Android implements loop as ExoPlayer REPEAT_MODE_ONE
  //   (VideoModule.kt), which never reaches STATE_ENDED — so `playToEnd`
  //   never fires there while looping. The reliable signal on Android is
  //   the timeUpdate wrap: currentTime jumps back to ~0 when the loop
  //   restarts. Both are listened to (deduped below); the wrap is the one
  //   that actually fires on Abdullah's Xiaomi.
  // The listeners never re-render: useEventListener only calls the
  // callback. Guards live in refs so the once-registered listeners always
  // see the current values.
  const endGuardRef = useRef({ active: false, screenFocused: false, userPaused: false, held: false });
  const onEndedRef = useRef<Props['onEnded']>(undefined);
  const prevTimeRef = useRef(0);
  const lastEndRef = useRef(0);
  useEffect(() => {
    endGuardRef.current = { active, screenFocused, userPaused, held: heldVideoId === video.id };
    onEndedRef.current = onEnded;
  });
  // Restart time tracking whenever this post mounts or becomes
  // (in)active: pausing/rewinding sets currentTime back to 0, and the
  // first tick after a rewind looks exactly like a loop wrap — without
  // this reset the post would auto-advance the moment it is swiped back
  // to. (Effects flush before any native event is processed, so the reset
  // always lands before the next tick.)
  useEffect(() => {
    prevTimeRef.current = 0;
  }, [mounted, active]);
  const handleVideoEnd = useCallback(() => {
    const now = Date.now();
    // One advance per ending: playToEnd and the wrap fire for the same
    // loop, and a 0.25 s tick can report the wrap twice.
    if (now - lastEndRef.current < 1500) return;
    const g = endGuardRef.current;
    if (!g.active || !g.screenFocused || g.userPaused || g.held) return;
    lastEndRef.current = now;
    onEndedRef.current?.(video.id);
  }, [video.id]);
  useEventListener(player, 'playToEnd', handleVideoEnd);
  const handleTimeUpdate = useCallback(
    ({ currentTime }: { currentTime: number }) => {
      const prev = prevTimeRef.current;
      prevTimeRef.current = currentTime;
      // Time only ever jumps backwards at a loop wrap (there is no seek
      // UI): the previous tick was near the end, this one is near 0.
      if (prev > 0.5 && currentTime < prev - 0.5) handleVideoEnd();
    },
    [handleVideoEnd],
  );
  useEventListener(player, 'timeUpdate', handleTimeUpdate);
  const [tipDismissed, setTipDismissed] = useState(false);
  const [tipActive, setTipActive] = useState(false);
  // First-time tip: when the active video first becomes eligible, latch the
  // tip on (state adjusted during render, per React docs — same pattern as
  // the pause reset above). It stays until tapped or 6 s pass, and the
  // stored flag means it never shows again in a later session.
  if (active && screenFocused && gestureEnabled && !tipSeen && !tipDismissed && !tipActive) {
    setTipActive(true);
  }
  useEffect(() => {
    if (!tipActive) return;
    markGestureTipSeen();
    const t = setTimeout(() => {
      setTipActive(false);
      setTipDismissed(true);
    }, 6000);
    return () => clearTimeout(t);
  }, [tipActive]);

  const devMode = useDevMode();

  const confirmDelete = () =>
    Alert.alert('Delete this video?', 'It will be removed from VYBE for everyone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          deleteVideo(video.id)
            .then(() => emit('videoDeleted', { videoId: video.id }))
            .catch((e) => Alert.alert('Couldn’t delete', errorMessage(e))),
      },
    ]);

  const showSheet = useActionSheet();
  const openMore = () =>
    showSheet({
      options: isMe
        ? [{ label: 'Delete video', icon: 'trash-outline', destructive: true, onPress: confirmDelete }]
        : [
            { label: 'Not interested', icon: 'eye-off-outline', onPress: () => emit('videoHidden', { videoId: video.id }) },
            { label: 'Report video', icon: 'flag-outline', onPress: () => openReport(showSheet, { videoId: video.id }) },
            { label: `Block @${video.username}`, icon: 'ban-outline', destructive: true, onPress: () => confirmBlock(video.user_id, video.username) },
          ],
    });

  const openProfile = () => router.push({ pathname: '/user/[id]', params: { id: video.user_id } });

  // Single tap pauses, double tap likes with a burst of hearts where you tapped.
  const lastTap = useRef(0);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hearts, setHearts] = useState<{ id: number; x: number; y: number }[]>([]);

  const onTap = (e: GestureResponderEvent) => {
    const now = Date.now();
    const { locationX: x, locationY: y } = e.nativeEvent;
    if (now - lastTap.current < DOUBLE_TAP_MS) {
      if (tapTimer.current) clearTimeout(tapTimer.current);
      lastTap.current = 0;
      setHearts((h) => [...h, { id: now, x, y }]);
      toggleLike(true);
      return;
    }
    lastTap.current = now;
    tapTimer.current = setTimeout(() => setUserPaused((p) => !p), DOUBLE_TAP_MS);
  };

  const isMe = meId === video.user_id;
  // Short screens (small phones, landscape browser windows) get a tighter action rail so it never overlaps the top bar.
  const dense = height < 640;

  return (
    <View style={{ height, backgroundColor: '#000' }}>
      {mounted && (
        <AnimatedRe.View style={[styles.videoWrap, videoAnimStyle]}>
          <VideoView
            player={player}
            style={styles.video}
            contentFit="cover"
            nativeControls={false}
            surfaceType="textureView"
          />
          <VideoPosterOverlay
            thumbnailUri={video.thumbnail_url}
            ready={status === 'readyToPlay'}
            error={status === 'error'}
          />
        </AnimatedRe.View>
      )}

      <Pressable style={StyleSheet.absoluteFill} onPress={onTap}>
        {userPaused && (
          <View style={styles.pauseIcon} pointerEvents="none">
            <Ionicons name="play" size={64} color="rgba(255,255,255,0.85)" />
          </View>
        )}
        {hearts.map((h) => (
          <HeartBurst key={h.id} x={h.x} y={h.y} onDone={() => setHearts((all) => all.filter((a) => a.id !== h.id))} />
        ))}
      </Pressable>

      <LinearGradient colors={['transparent', 'rgba(0,0,0,0.75)']} style={styles.bottomShade} pointerEvents="none" />

      {/* Right action rail — sizes matched to the TikTok reference
          (2026-12-05, 720×1600 screenshot at ~2.0 density): heart ~32 dp,
          comment ~30, share ~29, bookmark ~27, avatar ~45, counts ~14.
          Vybe keeps its frosted circles (design identity) but enlarged to
          the same visual weight. */}
      <View style={[styles.rail, dense && { gap: 10, bottom: 16 }]}>
        <Pressable onPress={openProfile} style={{ marginBottom: dense ? 6 : 10 }}>
          <Avatar uri={video.avatar_url} size={dense ? 46 : 54} ring />
          {!isMe && !video.following_author && (
            <Pressable onPress={follow} style={styles.followBadge} hitSlop={8}>
              <Ionicons name="add" size={16} color={colors.limeText} />
            </Pressable>
          )}
        </Pressable>
        <BouncyRailButton dense={dense} icon={video.liked_by_me ? 'heart' : 'heart-outline'} tint={video.liked_by_me ? colors.like : undefined} label={compact(video.likes_count)} onPress={() => toggleLike()} />
        <RailButton
          dense={dense}
          icon="chatbubble-ellipses-outline"
          label={compact(video.comments_count)}
          onPress={() => router.push({ pathname: '/comments/[id]', params: { id: video.id } })}
        />
        <RailButton dense={dense} icon={video.saved_by_me ? 'bookmark' : 'bookmark-outline'} tint={video.saved_by_me ? colors.lime : undefined} label={compact(video.saves_count)} onPress={toggleSave} />
        <RailButton dense={dense} icon="arrow-redo-outline" label="Share" onPress={share} onLongPress={grab} />
        <RailButton dense={dense} icon="ellipsis-horizontal" label="More" onPress={openMore} />
      </View>

      {/* Gesture share: only the active video's camera may run. Neighbours
          keep a warm standby camera so switching videos doesn't restart
          the session. */}
      <HandGestureListener
        active={active && screenFocused}
        standby={mounted && screenFocused}
        onGrab={grab}
        progressSV={grabProgressSV}
      />
      <GrabToast videoId={video.id} />
      <HandSeenIndicator active={active && screenFocused} />
      <HandStatusDot
        active={active && screenFocused}
        onToggle={() => setGestureShareEnabled(!gestureEnabled)}
      />
      {devMode ? <CameraDebugBadge active={active && screenFocused} /> : null}
      {heldVideoId === video.id ? (
        <>
          <GrabVignette />
          <GrabRipple />
          <GrabOrb videoHeight={height} thumbnailUri={video.thumbnail_url} />
        </>
      ) : null}
      {active && screenFocused ? <GrabProgressRing progressSV={grabProgressSV} /> : null}
      {tipActive && active && screenFocused ? (
        <Pressable
          onPress={() => {
            setTipActive(false);
            setTipDismissed(true);
          }}
          style={styles.tipWrap}
        >
          <View style={styles.tipPill}>
            <Ionicons name="hand-left-outline" size={13} color={colors.lime} />
            <Text style={styles.tipText}>হাত খুলুন, তারপর মুঠো করুন</Text>
          </View>
        </Pressable>
      ) : null}

      {/* Caption block */}
      <View style={styles.meta} pointerEvents="box-none">
        <View style={styles.authorRow}>
          <Pressable onPress={openProfile}>
            <Text style={styles.username}>@{video.username}</Text>
          </Pressable>
          {!isMe && !video.following_author && (
            <Pressable onPress={follow} style={styles.followPill}>
              <Text style={styles.followPillText}>FOLLOW</Text>
            </Pressable>
          )}
        </View>
        {!!video.caption && (
          <Text style={styles.caption} numberOfLines={3}>
            {tokenizeCaption(video.caption).map((t, i) =>
              t.kind === 'tag' ? (
                <Text key={i} style={styles.tag} onPress={() => router.push({ pathname: '/tag/[tag]', params: { tag: t.text.slice(1) } })}>
                  {t.text}
                </Text>
              ) : (
                <Text key={i} style={t.kind === 'mention' ? styles.mention : undefined}>
                  {t.text}
                </Text>
              ),
            )}
          </Text>
        )}
        <View style={styles.soundRow}>
          <Ionicons name="musical-notes" size={14} color={colors.text} />
          <Text style={styles.sound} numberOfLines={1}>
            {video.sound_name} · @{video.username}
          </Text>
          <Text style={styles.views}>
            <Ionicons name="play" size={11} /> {compact(video.views_count)}
          </Text>
        </View>
      </View>

      {/* Progress bar — its own component, so the 4×/s timeUpdate tick
          re-renders only this thin bar, never the whole VideoPost. */}
      {mounted ? <VideoProgressBar player={player} duration={duration} /> : null}
    </View>
  );
}

export const VideoPost = memo(VideoPostImpl);

/**
 * Poster + loading state (slow-start fix).
 *
 * While the player buffers, the screen used to be pure black — no poster,
 * no spinner — so even a 1–2 s buffer felt like "nothing happens". Now
 * the video's thumbnail shows with a gentle pulse and a small spinner,
 * and fades out the moment the player reports readyToPlay. On error the
 * poster stays (better than black) without the spinner. Unmounts 350 ms
 * after the fade so the thumbnail doesn't sit in memory; remounts fresh
 * if the player ever has to buffer again.
 */
function VideoPosterOverlay({ thumbnailUri, ready, error }: { thumbnailUri: string | null; ready: boolean; error: boolean }) {
  const [gone, setGone] = useState(false);
  const opacity = useSharedValue(1);
  const pulse = useSharedValue(0.55);
  useEffect(() => {
    opacity.value = withTiming(ready ? 0 : 1, { duration: 300 });
  }, [ready, opacity]);
  useEffect(() => {
    if (!ready) return undefined;
    const t = setTimeout(() => setGone(true), 350);
    return () => clearTimeout(t);
  }, [ready]);
  useEffect(() => {
    pulse.value = withRepeat(withTiming(1, { duration: 900 }), -1, true);
  }, [pulse]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  const pulseStyle = useAnimatedStyle(() => ({ opacity: pulse.value }));
  // Show the poster again if the player has to buffer anew (state
  // adjusted during render, per React docs — same pattern as the pause
  // reset in VideoPostImpl).
  if (!ready && gone) {
    setGone(false);
  }
  if (gone) return null;
  return (
    <AnimatedRe.View pointerEvents="none" style={[styles.posterWrap, style]}>
      {thumbnailUri ? (
        <AnimatedRe.View style={[StyleSheet.absoluteFill, pulseStyle]}>
          <Image source={{ uri: thumbnailUri }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" />
        </AnimatedRe.View>
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }]} />
      )}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.35)' }]} />
      {!error ? <ActivityIndicator color={colors.lime} style={styles.posterSpinner} /> : null}
    </AnimatedRe.View>
  );
}

/**
 * The progress bar owns the `timeUpdate` subscription: expo-video exposes
 * playback position only via `useEvent` (React state, 4 ticks/s), so the
 * only way to stop it re-rendering the whole post is to isolate it here.
 */
function VideoProgressBar({ player, duration }: { player: VideoPlayer; duration: number }) {
  const { currentTime } = useEvent(player, 'timeUpdate', { currentTime: 0, currentLiveTimestamp: null, currentOffsetFromLive: null, bufferedPosition: 0 });
  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;
  return (
    <View style={styles.progressTrack} pointerEvents="none">
      <LinearGradient colors={['#8B5CF6', '#C6F432']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.progressFill, { width: `${progress * 100}%` }]} />
    </View>
  );
}

function RailButton({ icon, label, onPress, onLongPress, tint, dense }: { icon: IconName; label: string; onPress: () => void; onLongPress?: () => void; tint?: string; dense?: boolean }) {
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} style={({ pressed }) => [styles.railButton, dense && { gap: 3 }, { transform: [{ scale: pressed ? 0.9 : 1 }] }]} hitSlop={6}>
      <View style={[styles.railIcon, dense && styles.railIconDense]}>
        <Ionicons name={icon} size={dense ? 26 : 32} color={tint ?? colors.text} />
      </View>
      <Text style={[styles.railLabel, dense && { fontSize: 12 }]}>{label}</Text>
    </Pressable>
  );
}

/** The like button pops (scale 1 → 1.35 → 1) on the UI thread (ঝ). */
function BouncyRailButton(props: { icon: IconName; label: string; onPress: () => void; tint?: string; dense?: boolean }) {
  const scale = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const press = () => {
    // Reanimated shared values are designed to be assigned from handlers;
    // the hooks immutability rule does not model them.
    // eslint-disable-next-line react-hooks/immutability
    scale.value = withSequence(withTiming(1.35, { duration: 110 }), withSpring(1, { damping: 8, stiffness: 260 }));
    props.onPress();
  };
  return (
    <AnimatedRe.View style={style}>
      <RailButton {...props} onPress={press} />
    </AnimatedRe.View>
  );
}

function HeartBurst({ x, y, onDone }: { x: number; y: number; onDone: () => void }) {
  const [anim] = useState(() => new Animated.Value(0));
  const [tilt] = useState(() => `${Math.round(Math.random() * 40 - 20)}deg`);
  useEffect(() => {
    Animated.sequence([
      Animated.spring(anim, { toValue: 1, useNativeDriver: true, friction: 4, tension: 160 }),
      Animated.timing(anim, { toValue: 2, duration: 450, delay: 150, useNativeDriver: true }),
    ]).start(onDone);
  }, [anim, onDone]);
  const scale = anim.interpolate({ inputRange: [0, 1, 2], outputRange: [0.4, 1.15, 1.6] });
  const opacity = anim.interpolate({ inputRange: [0, 0.3, 1, 2], outputRange: [0, 1, 1, 0] });
  const translateY = anim.interpolate({ inputRange: [0, 1, 2], outputRange: [0, 0, -90] });
  return (
    <Animated.View
      pointerEvents="none"
      style={{ position: 'absolute', left: x - 50, top: y - 50, opacity, transform: [{ translateY }, { scale }, { rotate: tilt }] }}
    >
      <Ionicons name="heart" size={100} color={colors.like} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Explicit 100% size: on web this lands on a <video> tag, which ignores edge offsets and would keep its own resolution.
  videoWrap: { ...StyleSheet.absoluteFill },
  video: { width: '100%', height: '100%' },
  posterWrap: { ...StyleSheet.absoluteFill },
  posterSpinner: { position: 'absolute', top: '45%', left: 0, right: 0 },
  pauseIcon: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  bottomShade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 280 },
  rail: { position: 'absolute', right: 12, bottom: 28, alignItems: 'center', gap: 18 },
  railButton: { alignItems: 'center', gap: 4 },
  railIcon: { width: 58, height: 58, borderRadius: 29, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  railIconDense: { width: 48, height: 48, borderRadius: 24 },
  railLabel: { color: colors.text, fontSize: 14, fontWeight: '800' },
  followBadge: {
    position: 'absolute',
    bottom: -10,
    alignSelf: 'center',
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  meta: { position: 'absolute', left: 16, right: 84, bottom: 24, gap: 8 },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  username: { color: colors.text, fontSize: 17, fontWeight: '800' },
  followPill: { backgroundColor: colors.lime, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 5, shadowColor: colors.lime, shadowOpacity: 0.4, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  followPillText: { color: colors.limeText, fontWeight: '800', fontSize: 12 },
  caption: { color: colors.text, fontSize: 15, lineHeight: 21 },
  tag: { color: colors.lime, fontWeight: '700' },
  mention: { fontWeight: '700' },
  soundRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sound: { color: colors.text, fontSize: 13, fontWeight: '600', flexShrink: 1 },
  views: { color: colors.textMuted, fontSize: 12, marginLeft: 6 },
  progressTrack: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: 'rgba(255,255,255,0.2)' },
  progressFill: { height: 3 },
  tipWrap: { position: 'absolute', top: 186, left: 0, right: 0, alignItems: 'center', zIndex: 5 },
  tipPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(11, 11, 16, 0.85)',
    borderWidth: 1,
    borderColor: colors.lime,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  tipText: { color: colors.text, fontSize: 13, fontWeight: '600' },
});
