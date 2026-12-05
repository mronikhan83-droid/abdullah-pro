import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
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
import { Circle, Defs, Path, RadialGradient, Rect, Stop, Svg, LinearGradient as SvgLinearGradient } from 'react-native-svg';

import { useAnimationFpsProbe, useSimpleAnimations } from '@/lib/perf';
import { HELD_TTL_MS, heldRemainingMs, useGestureShare } from '@/lib/gestureShare';
import { colors } from '@/lib/theme';

export type ReleasePhase = 'idle' | 'flying' | 'burst';

/**
 * The glowing sphere that stands for a held video.
 *
 * Purple → lime gradient (theme.ts) with layered halos, a soft inner
 * highlight, a glassy white arc, and a slow rotating dashed ring around
 * it. The same orb appears on the video when a fist grabs it, next to
 * the chat banner while it is held, and flies to the new message when
 * the hand opens. Reanimated only — no new animation library.
 *
 * The orb carries a tiny circular crop of the video thumbnail when one is
 * known (জ), so the held video is recognisable at a glance; otherwise it
 * shows the play mark.
 */
export function Orb({ size = 44, thumbnailUri, haloPulse }: { size?: number; thumbnailUri?: string | null; haloPulse?: SharedValue<number> }) {
  const spin = useSharedValue(0);
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    if (reduceMotion) return;
    spin.value = withRepeat(withTiming(360, { duration: 14000, easing: Easing.linear }), -1);
  }, [spin, reduceMotion]);
  const spinStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }));
  // Stronger glow pulse while held: the outer halo breathes with the
  // dock pulse (haloPulse 1 → 1.1). Without it the halo stays static.
  const haloStyle = useAnimatedStyle(() => {
    if (!haloPulse) return {};
    const p = haloPulse.value - 1;
    return { transform: [{ scale: 1 + p * 2 }], opacity: 0.13 + p * 1.2 };
  });
  const ringSize = size * 1.3;
  const ringR = ringSize / 2 - 1;
  const ringC = 2 * Math.PI * ringR;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {/* Layered glow: lime halo, purple halo, lime halo. */}
      <Animated.View
        style={[
          {
            position: 'absolute',
            width: size * 2.1,
            height: size * 2.1,
            borderRadius: size * 1.05,
            backgroundColor: colors.lime,
            opacity: 0.13,
          },
          haloStyle,
        ]}
      />
      <View
        style={{
          position: 'absolute',
          width: size * 1.6,
          height: size * 1.6,
          borderRadius: size * 0.8,
          backgroundColor: colors.primary,
          opacity: 0.3,
        }}
      />
      <View
        style={{
          position: 'absolute',
          width: size * 1.25,
          height: size * 1.25,
          borderRadius: size * 0.63,
          backgroundColor: colors.lime,
          opacity: 0.16,
        }}
      />
      {/* Slow rotating dashed ring around the orb (static with Reduce motion),
          with a purple → lime gradient arc sweeping over it. */}
      <Animated.View
        pointerEvents="none"
        style={[{ position: 'absolute', width: ringSize, height: ringSize }, spinStyle]}
      >
        <Svg width={ringSize} height={ringSize} viewBox={`0 0 ${ringSize} ${ringSize}`}>
          <Defs>
            <SvgLinearGradient id="orbSweepGrad" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={colors.primary} />
              <Stop offset="1" stopColor={colors.lime} />
            </SvgLinearGradient>
          </Defs>
          <Circle
            cx={ringSize / 2}
            cy={ringSize / 2}
            r={ringR}
            stroke={colors.primary}
            strokeWidth={1.5}
            fill="none"
            strokeDasharray="3 7"
            opacity={0.8}
          />
          <Circle
            cx={ringSize / 2}
            cy={ringSize / 2}
            r={ringR}
            stroke="url(#orbSweepGrad)"
            strokeWidth={2.5}
            fill="none"
            strokeDasharray={`30 ${ringC - 30}`}
            strokeLinecap="round"
            opacity={0.95}
          />
        </Svg>
      </Animated.View>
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
          shadowOpacity: 0.7,
          shadowRadius: 18,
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
        {/* Soft inner highlight, top-left. */}
        <View
          style={{
            position: 'absolute',
            top: size * 0.1,
            left: size * 0.14,
            width: size * 0.42,
            height: size * 0.24,
            borderRadius: size * 0.21,
            backgroundColor: '#FFFFFF',
            opacity: 0.22,
            transform: [{ rotate: '-18deg' }],
          }}
        />
        {/* Glassy arc across the top of the orb. */}
        <Svg width={size} height={size} viewBox="0 0 100 100" style={{ position: 'absolute' }}>
          <Path
            d="M 26 36 A 34 34 0 0 1 74 36"
            stroke="#FFFFFF"
            strokeOpacity={0.35}
            strokeWidth={5}
            strokeLinecap="round"
            fill="none"
          />
        </Svg>
      </LinearGradient>
    </View>
  );
}

const PARTICLE_COLORS = [colors.lime, colors.primary, '#FFFFFF'];
const PARTICLE_SIZES = [8, 5, 6];

/** One sparkle: pulled into the orb's centre on grab, or flying out on release. */
function Particle({
  angle,
  delay,
  t,
  radius,
  color,
  size,
  outward = false,
}: {
  angle: number;
  delay: number;
  t: SharedValue<number>;
  radius: number;
  color: string;
  size: number;
  outward?: boolean;
}) {
  const style = useAnimatedStyle(() => {
    const p = Math.max(0, Math.min(1, t.value * 1.25 - delay));
    const r = outward ? radius * p : radius * (1 - p);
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
    <Animated.View
      pointerEvents="none"
      style={[styles.particle, { marginLeft: -size / 2, marginTop: -size / 2 }, style]}
    >
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
    </Animated.View>
  );
}

/** Sparks flying into the orb — UI thread only. Varied sizes and colors (lime + purple + white). */
function InwardParticles({ count, radius = 64 }: { count: number; radius?: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withTiming(1, { duration: 600, easing: Easing.out(Easing.cubic) });
  }, [t]);
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <Particle
          key={i}
          angle={(i / count) * Math.PI * 2}
          delay={(i % 4) * 0.06}
          t={t}
          radius={radius}
          color={PARTICLE_COLORS[i % PARTICLE_COLORS.length]}
          size={PARTICLE_SIZES[i % PARTICLE_SIZES.length]}
        />
      ))}
    </>
  );
}

/** Sparks bursting out of the orb — UI thread only. */
function BurstParticles({ count, radius = 52 }: { count: number; radius?: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withTiming(1, { duration: 550, easing: Easing.out(Easing.cubic) });
  }, [t]);
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <Particle
          key={i}
          angle={(i / count) * Math.PI * 2 + 0.3}
          delay={(i % 4) * 0.05}
          t={t}
          radius={radius}
          color={PARTICLE_COLORS[i % PARTICLE_COLORS.length]}
          size={PARTICLE_SIZES[i % PARTICLE_SIZES.length]}
          outward
        />
      ))}
    </>
  );
}

/** A light shockwave ring: expands once and fades. `delay` staggers a second ring. */
function Shockwave({ size, delay = 0 }: { size: number; delay?: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(delay, withTiming(1, { duration: 650, easing: Easing.out(Easing.cubic) }));
  }, [t, delay]);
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

/** Soft white/lime flash at the grab moment: quick fade, never touchable. */
function Flash() {
  const o = useSharedValue(0.55);
  useEffect(() => {
    o.value = withTiming(0, { duration: 400, easing: Easing.out(Easing.cubic) });
  }, [o]);
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View pointerEvents="none" style={[styles.flash, style]} />;
}

/**
 * Soft purple vignette flash across the whole video at the grab moment:
 * a radial gradient (clear centre, violet edges) fading out over ~600 ms.
 * Mounts with the grab and never replays until the next grab.
 */
export function GrabVignette() {
  const reduceMotion = useReducedMotion();
  const o = useSharedValue(1);
  useEffect(() => {
    o.value = withTiming(0, { duration: 600, easing: Easing.out(Easing.cubic) });
  }, [o]);
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  if (reduceMotion) return null;
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id="grabVignette" cx="50%" cy="50%" r="75%">
            <Stop offset="0%" stopColor={colors.primary} stopOpacity={0} />
            <Stop offset="60%" stopColor={colors.primary} stopOpacity={0.06} />
            <Stop offset="100%" stopColor={colors.primary} stopOpacity={0.32} />
          </RadialGradient>
        </Defs>
        <Rect x={0} y={0} width="100%" height="100%" fill="url(#grabVignette)" />
      </Svg>
    </Animated.View>
  );
}

/** One expanding ripple ring across the video at the grab moment. */
export function GrabRipple() {
  const reduceMotion = useReducedMotion();
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withTiming(1, { duration: 850, easing: Easing.out(Easing.cubic) });
  }, [t]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.85 * (1 - t.value),
    transform: [{ scale: 0.25 + 2.75 * t.value }],
  }));
  if (reduceMotion) return null;
  return <Animated.View pointerEvents="none" style={[styles.ripple, style]} />;
}

/**
 * Comet trail streaming behind the orb as it docks: five sparks above the
 * orb that converge on the dock and fade as the entry completes. Rendered
 * as a sibling of the orb (not a child), so the orb's own scale does not
 * blow the sparks up mid-flight. `entry` is the GrabOrb entry progress
 * (0 at the video centre, 1 docked); `startY` is the dock-to-centre
 * distance (negative). UI thread only.
 */
function CometTrail({ entry, startY }: { entry: SharedValue<number>; startY: number }) {
  return (
    <>
      {[0, 1, 2, 3, 4].map((i) => (
        <TrailDot key={i} i={i} entry={entry} startY={startY} />
      ))}
    </>
  );
}

function TrailDot({ i, entry, startY }: { i: number; entry: SharedValue<number>; startY: number }) {
  const size = 7 - i;
  const color = i % 2 === 0 ? colors.lime : colors.primary;
  const style = useAnimatedStyle(() => ({
    opacity: Math.max(0, (1 - entry.value) * (0.85 - i * 0.16)),
    transform: [{ translateY: (1 - entry.value) * startY - (12 + i * 16) }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.trailDot,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: color, marginLeft: -size / 2, marginTop: -size / 2 },
        style,
      ]}
    />
  );
}

/**
 * Countdown ring around a held orb: depletes from the grab time over the
 * 60-second hold, with the remaining seconds as small text when asked.
 * Ticks once per second (plain setInterval, no worklet). When nothing is
 * held (expired, sent, or cleared) it renders only its children, so the
 * orb outlives the ring instead of the other way round.
 *
 * `labelPosition`: 'below' (chat banner, where the banner padding absorbs
 * it) or 'above' (docked orb on the video — the label used to sit 18 px
 * below the dock, where it could collide with the caption block; above it
 * is open video). In the last 10 seconds the whole ring pulses gently
 * and the seconds go bigger and bolder.
 */
export function HoldCountdownRing({
  size,
  strokeWidth = 3,
  showSeconds = false,
  labelPosition = 'below',
  children,
}: {
  size: number;
  strokeWidth?: number;
  showSeconds?: boolean;
  labelPosition?: 'above' | 'below';
  children: ReactNode;
}) {
  const { heldAt } = useGestureShare();
  // Re-render once a second so the ring and the seconds label tick down.
  // The remaining time is derived during render (never set in an effect),
  // so a new grab shows the fresh value at once instead of a stale one.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (heldAt === null) return undefined;
    const timer = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, [heldAt]);
  const remainingMs = heldRemainingMs();
  const urgent = remainingMs > 0 && remainingMs <= 10_000;
  const urgentPulse = useSharedValue(0);
  useEffect(() => {
    urgentPulse.value = urgent
      ? withRepeat(withTiming(1, { duration: 500 }), -1, true)
      : withTiming(0, { duration: 200 });
  }, [urgent, urgentPulse]);
  const urgentStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.06 * urgentPulse.value }] }));
  const total = size + 12;
  const r = total / 2 - strokeWidth / 2;
  const c = 2 * Math.PI * r;
  if (heldAt === null) return <>{children}</>;
  const fraction = Math.max(0, Math.min(1, remainingMs / HELD_TTL_MS));
  return (
    <Animated.View style={[{ width: total, height: total, alignItems: 'center', justifyContent: 'center' }, urgentStyle]}>
      <Svg width={total} height={total} viewBox={`0 0 ${total} ${total}`} style={{ position: 'absolute' }}>
        <Circle
          cx={total / 2}
          cy={total / 2}
          r={r}
          stroke="rgba(255,255,255,0.22)"
          strokeWidth={strokeWidth}
          fill="none"
        />
        <Circle
          cx={total / 2}
          cy={total / 2}
          r={r}
          stroke={colors.lime}
          strokeWidth={strokeWidth}
          fill="none"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - fraction)}
          strokeLinecap="round"
          rotation={-90}
          origin={`${total / 2}, ${total / 2}`}
        />
      </Svg>
      {children}
      {showSeconds ? (
        <Text
          style={[
            styles.countdownText,
            labelPosition === 'above' ? styles.countdownTextAbove : styles.countdownTextBelow,
            urgent && styles.countdownTextUrgent,
          ]}
        >
          {Math.ceil(remainingMs / 1000)}s
        </Text>
      ) : null}
    </Animated.View>
  );
}

/**
 * Grab animation on the video screen.
 *
 * Mounts the moment a fist grabs the video: a double shockwave ripples
 * out, a soft flash fades, 14 sparks (lime + purple + white) are pulled
 * into the centre, and the orb starts big at the video's center (as if
 * the video card shrank into it) and springs down to its dock at the
 * bottom, where it keeps floating and pulsing gently while the video is
 * held — ringed by the 60-second countdown. That pulse is the "Video
 * held" indicator.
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
      : withSpring(1, { damping: 13, stiffness: 170 });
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
      { scale: (3.2 - 2.2 * entry.value) * pulse.value },
    ],
  }));

  return (
    <View pointerEvents="none" style={styles.grabOrb}>
      {!reduceMotion ? <CometTrail entry={entry} startY={startY} /> : null}
      <Animated.View pointerEvents="none" style={[styles.grabOrbInner, style]}>
        {!reduceMotion && !simple ? (
          <>
            <Shockwave size={64} />
            <Shockwave size={88} delay={180} />
          </>
        ) : null}
        {!reduceMotion ? <Flash /> : null}
        {!reduceMotion ? <InwardParticles count={simple ? 4 : 14} /> : null}
        <HoldCountdownRing size={44} showSeconds labelPosition="above">
          <Orb size={44} thumbnailUri={thumbnailUri} haloPulse={pulse} />
        </HoldCountdownRing>
      </Animated.View>
    </View>
  );
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);

/**
 * Optimistic progress ring while a fist is being confirmed.
 *
 * Shown at the video center while the detector is counting stable frames
 * toward FIST: a purple → lime gradient ring fills around a small orb, so
 * the user feels the response before the grab is confirmed. A soft glow
 * copy sits behind the ring, and the fill is eased (smoothstep) so it
 * moves smoothly rather than in steps. The ring starts spread wide and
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
  const animatedProps = useAnimatedProps(() => {
    const p = progressSV.value;
    const eased = p * p * (3 - 2 * p);
    return { strokeDashoffset: C * (1 - eased) };
  });
  const glowProps = useAnimatedProps(() => {
    const p = progressSV.value;
    const eased = p * p * (3 - 2 * p);
    return { strokeDashoffset: C * (1 - eased) };
  });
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
        <Defs>
          <SvgLinearGradient id="grabRingGrad" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={colors.primary} />
            <Stop offset="1" stopColor={colors.lime} />
          </SvgLinearGradient>
        </Defs>
        <Circle cx={48} cy={48} r={R} stroke="rgba(255,255,255,0.25)" strokeWidth={4} fill="rgba(11,11,16,0.45)" />
        <AnimatedCircle
          cx={48}
          cy={48}
          r={R}
          stroke={colors.lime}
          strokeWidth={9}
          fill="none"
          strokeDasharray={C}
          strokeLinecap="round"
          rotation={-90}
          origin="48, 48"
          opacity={0.35}
          animatedProps={glowProps}
        />
        <AnimatedCircle
          cx={48}
          cy={48}
          r={R}
          stroke="url(#grabRingGrad)"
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

/**
 * Trailing sparks along the release flight path: each spark appears as
 * the orb passes its point on the curve and fades behind it. Siblings of
 * the moving orb (not children), so they stay where the orb was instead
 * of travelling with it. UI thread only.
 */
function FlightParticles({ fly }: { fly: SharedValue<number> }) {
  return (
    <>
      {[0, 1, 2, 3, 4].map((i) => (
        <FlightParticle key={i} i={i} fly={fly} />
      ))}
    </>
  );
}

function FlightParticle({ i, fly }: { i: number; fly: SharedValue<number> }) {
  const size = 6 - i;
  const style = useAnimatedStyle(() => {
    const p = Math.max(0, Math.min(1, fly.value * 1.6 - i * 0.22));
    return {
      opacity: (1 - p) * 0.75,
      transform: [
        { translateX: Math.sin(p * Math.PI) * 26 },
        { translateY: -130 * p },
        { scale: 1 - p * 0.3 },
      ],
    };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.flightParticle,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: PARTICLE_COLORS[i % PARTICLE_COLORS.length], marginLeft: -size / 2, marginTop: -size / 2 },
        style,
      ]}
    />
  );
}

const TRAIL_LENGTH = 140;

/**
 * Release orb in the chat banner.
 *
 * Idle: a small orb pulsing next to the banner text while a video is held,
 * showing the held video's thumbnail from the store (kept through the
 * flight, so it never pops to the play mark mid-send). Flying: when the
 * hand opens (or Send is tapped) it lifts out of the banner toward the
 * new message's place at the bottom of the list along a gentle curve
 * (bowing out to the side, with sparks trailing behind it), drawing a
 * purple → lime gradient trail behind it. Burst: once the message is
 * saved it flashes open (scale + fade) with a ripple, a ring, and 12
 * sparks bursting outward — the video card then springs in behind it.
 * No "sent" is shown before the save.
 *
 * Simple mode drops the trail and the flight sparks; Reduce motion is a
 * plain fade.
 */
export function ReleaseOrb({ phase }: { phase: ReleasePhase }) {
  const fly = useSharedValue(0);
  const burst = useSharedValue(0);
  const pulse = useSharedValue(1);
  const simple = useSimpleAnimations();
  const reduceMotion = useReducedMotion();
  const { heldVideoId, heldThumbnailUri } = useGestureShare();
  // Last-known thumbnail: while a video is held it tracks the store; once
  // released (flying/burst) the store clears, but the orb keeps showing
  // the video it is sending. (State adjusted during render, per React
  // docs — same pattern as VideoPost's pause reset.)
  const [thumb, setThumb] = useState<string | null>(null);
  if (heldVideoId && thumb !== heldThumbnailUri) {
    setThumb(heldThumbnailUri);
  }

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
      // Gentle curve: the orb bows out to the side mid-flight and tilts
      // slightly, instead of rising in a straight line.
      { translateX: reduceMotion ? 0 : Math.sin(fly.value * Math.PI) * 26 },
      { translateY: reduceMotion ? 0 : -130 * fly.value },
      { rotate: reduceMotion ? '0deg' : `${-6 * fly.value}deg` },
      { scale: (1 + 0.5 * burst.value) * pulse.value },
    ],
  }));

  return (
    <View style={styles.releaseWrap}>
      {!simple && !reduceMotion && phase === 'flying' ? <FlightParticles fly={fly} /> : null}
      <Animated.View style={style}>
        {!simple && !reduceMotion ? (
          <Animated.View pointerEvents="none" style={[styles.trailWrap, trailStyle]}>
            <Svg width={40} height={140} viewBox="0 0 40 140">
              <Defs>
                <SvgLinearGradient id="releaseTrailGrad" x1="0" y1="1" x2="0" y2="0">
                  <Stop offset="0" stopColor={colors.primary} />
                  <Stop offset="1" stopColor={colors.lime} />
                </SvgLinearGradient>
              </Defs>
              <AnimatedPath
                d="M 20 140 Q 26 70 20 6"
                stroke="url(#releaseTrailGrad)"
                strokeWidth={2}
                fill="none"
                strokeDasharray={TRAIL_LENGTH}
                strokeLinecap="round"
                animatedProps={trailProps}
              />
            </Svg>
          </Animated.View>
        ) : null}
        <Orb size={30} thumbnailUri={thumb} />
        {phase === 'burst' && !reduceMotion ? (
          simple ? (
            <Shockwave size={56} />
          ) : (
            <>
              <Shockwave size={56} />
              <Shockwave size={84} delay={100} />
              <Shockwave size={110} delay={200} />
              <BurstParticles count={12} />
            </>
          )
        ) : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  grabOrb: { position: 'absolute', bottom: 110, alignSelf: 'center', zIndex: 6 },
  grabOrbInner: { alignItems: 'center', justifyContent: 'center' },
  ringWrap: { position: 'absolute', top: '50%', left: '50%', marginLeft: -48, marginTop: -48, zIndex: 6 },
  ringOrb: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  particle: { position: 'absolute', left: '50%', top: '50%', alignItems: 'center', justifyContent: 'center' },
  shockwave: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    borderWidth: 2,
    borderColor: colors.lime,
  },
  flash: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: 120,
    height: 120,
    marginLeft: -60,
    marginTop: -60,
    borderRadius: 60,
    backgroundColor: '#FFFFFF',
    shadowColor: colors.lime,
    shadowOpacity: 0.8,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 0 },
    elevation: 8,
  },
  countdownText: {
    position: 'absolute',
    fontSize: 11,
    fontWeight: '800',
    color: colors.lime,
    backgroundColor: 'rgba(11, 11, 16, 0.75)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: 'hidden',
  },
  countdownTextBelow: { bottom: -18 },
  countdownTextAbove: { top: -18 },
  countdownTextUrgent: { fontSize: 13, fontWeight: '900' },
  trailWrap: { position: 'absolute', bottom: 26, left: -5 },
  releaseWrap: { alignItems: 'center', justifyContent: 'center' },
  trailDot: { position: 'absolute', left: '50%', top: '50%' },
  flightParticle: { position: 'absolute', left: 15, top: 15 },
  ripple: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: 320,
    height: 320,
    marginLeft: -160,
    marginTop: -160,
    borderRadius: 160,
    borderWidth: 2,
    borderColor: colors.lime,
  },
});
