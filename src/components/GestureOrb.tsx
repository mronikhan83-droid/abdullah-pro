import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { Circle, Path, Svg } from 'react-native-svg';

import { useAnimationFpsProbe, useSimpleAnimations } from '@/lib/perf';
import { colors } from '@/lib/theme';

export type ReleasePhase = 'idle' | 'flying' | 'burst';

/**
 * The glowing sphere that stands for a held video.
 *
 * Purple → lime gradient (theme.ts) with a soft glow ring around it. The
 * same orb appears on the video when a fist grabs it, next to the chat
 * banner while it is held, and flies to the new message when the hand
 * opens. Reanimated only — no new animation library.
 *
 * The orb carries a tiny circular crop of the video thumbnail when one is
 * known (জ), so the held video is recognisable at a glance; otherwise it
 * shows the play mark.
 */
export function Orb({ size = 44, thumbnailUri }: { size?: number; thumbnailUri?: string | null }) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          position: 'absolute',
          width: size * 1.9,
          height: size * 1.9,
          borderRadius: size * 0.95,
          backgroundColor: colors.lime,
          opacity: 0.16,
        }}
      />
      <View
        style={{
          position: 'absolute',
          width: size * 1.45,
          height: size * 1.45,
          borderRadius: size * 0.73,
          backgroundColor: colors.primary,
          opacity: 0.28,
        }}
      />
      <LinearGradient
        colors={[colors.primary, colors.lime]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          alignItems: 'center',
          justifyContent: 'center',
          shadowColor: colors.lime,
          shadowOpacity: 0.55,
          shadowRadius: 14,
          shadowOffset: { width: 0, height: 0 },
          elevation: 6,
        }}
      >
        {thumbnailUri ? (
          <Image
            source={{ uri: thumbnailUri }}
            style={{ width: size - 6, height: size - 6, borderRadius: (size - 6) / 2 }}
            contentFit="cover"
            cachePolicy="memory-disk"
          />
        ) : (
          <Ionicons name="play" size={size * 0.42} color="#FFFFFF" />
        )}
      </LinearGradient>
    </View>
  );
}

/** One sparkle pulled into the orb's centre as the fist closes. */
function Particle({ angle, delay, t, radius }: { angle: number; delay: number; t: SharedValue<number>; radius: number }) {
  const style = useAnimatedStyle(() => {
    const p = Math.max(0, Math.min(1, t.value * 1.25 - delay));
    const r = radius * (1 - p);
    return {
      opacity: (1 - p) * 0.9,
      transform: [
        { translateX: Math.cos(angle) * r },
        { translateY: Math.sin(angle) * r },
        { scale: 1 - 0.4 * p },
      ],
    };
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.particle, style]}>
      <View style={styles.particleDot} />
    </Animated.View>
  );
}

/** 10 sparks (4 in simple mode) flying into the orb — UI thread only. */
function InwardParticles({ count, radius = 64 }: { count: number; radius?: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withTiming(1, { duration: 600, easing: Easing.out(Easing.cubic) });
  }, [t]);
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <Particle key={i} angle={(i / count) * Math.PI * 2} delay={(i % 4) * 0.06} t={t} radius={radius} />
      ))}
    </>
  );
}

/** A light shockwave ring: expands once and fades. */
function Shockwave({ size }: { size: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withTiming(1, { duration: 650, easing: Easing.out(Easing.cubic) });
  }, [t]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.7 * (1 - t.value),
    transform: [{ scale: 0.7 + 1.6 * t.value }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.shockwave,
        { width: size, height: size, borderRadius: size / 2, marginLeft: -size / 2, marginTop: -size / 2 },
        style,
      ]}
    />
  );
}

/**
 * Grab animation on the video screen.
 *
 * Mounts the moment a fist grabs the video: a light ring spreads around
 * the orb, a shockwave ripples out, 10 small sparks are pulled into the
 * centre, and the orb starts big at the video's center (as if the video
 * card shrank into it) and springs down to its dock at the bottom, where
 * it keeps floating and pulsing gently while the video is held. That pulse
 * is the "Video held" indicator.
 *
 * All of it runs on the UI thread (Reanimated shared values, no React
 * state). On a weak phone the first grab's frame times are measured
 * (see perf.ts) and later grabs run the simple variant: 4 sparks, no
 * shockwave. With Reduce motion on, it is a plain fade.
 */
export function GrabOrb({ videoHeight, thumbnailUri }: { videoHeight: number; thumbnailUri?: string | null }) {
  const entry = useSharedValue(0);
  const pulse = useSharedValue(1);
  const float = useSharedValue(0);
  // Start above the dock (video center), shrink into the dock as it arrives.
  const startY = -(videoHeight / 2 - 120);
  const simple = useSimpleAnimations();
  const reduceMotion = useReducedMotion();
  // Measure the real UI-thread frame rate during this first grab; a slow
  // phone switches later grabs to the simple variant for the session.
  useAnimationFpsProbe(true);

  useEffect(() => {
    entry.value = reduceMotion
      ? withTiming(1, { duration: 200 })
      : withSpring(1, { damping: 14, stiffness: 160 });
    if (reduceMotion) {
      pulse.value = 1;
      float.value = 0;
      return;
    }
    pulse.value = withDelay(500, withRepeat(withTiming(1.1, { duration: 800 }), -1, true));
    float.value = withDelay(500, withRepeat(withTiming(-5, { duration: 900 }), -1, true));
  }, [entry, pulse, float, reduceMotion]);

  const style = useAnimatedStyle(() => ({
    opacity: entry.value,
    transform: [
      { translateY: (1 - entry.value) * startY + float.value },
      { scale: (2.5 - 1.5 * entry.value) * pulse.value },
    ],
  }));

  return (
    <Animated.View pointerEvents="none" style={[styles.grabOrb, style]}>
      {!reduceMotion && !simple ? <Shockwave size={64} /> : null}
      {!reduceMotion ? <InwardParticles count={simple ? 4 : 10} /> : null}
      <Orb size={44} thumbnailUri={thumbnailUri} />
    </Animated.View>
  );
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);

/**
 * Optimistic progress ring while a fist is being confirmed.
 *
 * Shown at the video center while the detector is counting stable frames
 * toward FIST: a lime ring fills around a small orb, so the user feels the
 * response before the grab is confirmed. The ring starts spread wide and
 * collapses inward as the fist closes (the trend fills it early, before 3
 * fingers are curled). Hidden once the grab fires (progress 1) or the hand
 * opens again (progress 0).
 *
 * The progress is a shared value (ছ): the ring reads it with
 * useAnimatedProps, so no React re-render happens per frame.
 */
export function GrabProgressRing({ progressSV }: { progressSV: SharedValue<number> }) {
  const R = 34;
  const C = 2 * Math.PI * R;
  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: C * (1 - progressSV.value),
  }));
  const wrapStyle = useAnimatedStyle(() => {
    const p = progressSV.value;
    return {
      opacity: p > 0.02 && p < 1 ? 1 : 0,
      transform: [{ scale: 1.25 - 0.4 * p }],
    };
  });
  const orbStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 0.7 + 0.3 * progressSV.value }],
  }));
  return (
    <Animated.View pointerEvents="none" style={[styles.ringWrap, wrapStyle]}>
      <Svg width={96} height={96} viewBox="0 0 96 96">
        <Circle cx={48} cy={48} r={R} stroke="rgba(255,255,255,0.25)" strokeWidth={4} fill="rgba(11,11,16,0.45)" />
        <AnimatedCircle
          cx={48}
          cy={48}
          r={R}
          stroke={colors.lime}
          strokeWidth={4}
          fill="none"
          strokeDasharray={C}
          strokeLinecap="round"
          rotation={-90}
          origin="48, 48"
          animatedProps={animatedProps}
        />
      </Svg>
      <Animated.View style={[styles.ringOrb, orbStyle]}>
        <Orb size={30} />
      </Animated.View>
    </Animated.View>
  );
}

const TRAIL_LENGTH = 140;

/**
 * Release orb in the chat banner.
 *
 * Idle: a small orb pulsing next to the banner text while a video is held.
 * Flying: when the hand opens (or Send is tapped) it lifts out of the
 * banner toward the new message's place at the bottom of the list,
 * drawing a light trail (svg path) behind it. Burst: once the message is
 * saved it flashes open (scale + fade) with a ripple — the video card
 * then springs in behind it. No "sent" is shown before the save.
 *
 * Simple mode drops the trail; Reduce motion is a plain fade.
 */
export function ReleaseOrb({ phase }: { phase: ReleasePhase }) {
  const fly = useSharedValue(0);
  const burst = useSharedValue(0);
  const pulse = useSharedValue(1);
  const simple = useSimpleAnimations();
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (phase === 'flying') {
      burst.value = 0;
      pulse.value = withTiming(1, { duration: 150 });
      fly.value = withTiming(1, { duration: 450, easing: Easing.out(Easing.cubic) });
    } else if (phase === 'burst') {
      burst.value = withTiming(1, { duration: 260 });
    } else {
      fly.value = 0;
      burst.value = 0;
      pulse.value = withRepeat(withTiming(1.12, { duration: 700 }), -1, true);
    }
  }, [phase, fly, burst, pulse]);

  const trailProps = useAnimatedProps(() => ({
    strokeDashoffset: TRAIL_LENGTH * (1 - fly.value),
  }));
  const trailStyle = useAnimatedStyle(() => ({
    opacity: fly.value > 0.05 && phase !== 'burst' ? 0.8 : 0,
  }));
  const style = useAnimatedStyle(() => ({
    opacity: 1 - burst.value,
    transform: [
      { translateY: reduceMotion ? 0 : -130 * fly.value },
      { scale: (1 + 0.5 * burst.value) * pulse.value },
    ],
  }));

  return (
    <Animated.View style={style}>
      {!simple && !reduceMotion ? (
        <Animated.View pointerEvents="none" style={[styles.trailWrap, trailStyle]}>
          <Svg width={40} height={140} viewBox="0 0 40 140">
            <AnimatedPath
              d="M 20 140 Q 26 70 20 6"
              stroke={colors.lime}
              strokeWidth={2}
              fill="none"
              strokeDasharray={TRAIL_LENGTH}
              strokeLinecap="round"
              animatedProps={trailProps}
            />
          </Svg>
        </Animated.View>
      ) : null}
      <Orb size={30} />
      {phase === 'burst' && !reduceMotion ? <Shockwave size={56} /> : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  grabOrb: { position: 'absolute', bottom: 110, alignSelf: 'center', zIndex: 6 },
  ringWrap: { position: 'absolute', top: '50%', left: '50%', marginLeft: -48, marginTop: -48, zIndex: 6 },
  ringOrb: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  particle: { position: 'absolute', left: '50%', top: '50%', marginLeft: -3, marginTop: -3, alignItems: 'center', justifyContent: 'center' },
  particleDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.lime },
  shockwave: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    borderWidth: 2,
    borderColor: colors.lime,
  },
  trailWrap: { position: 'absolute', bottom: 26, left: -5 },
});
