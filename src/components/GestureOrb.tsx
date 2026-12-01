import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Circle, Svg } from 'react-native-svg';

import { colors } from '@/lib/theme';

export type ReleasePhase = 'idle' | 'flying' | 'burst';

/**
 * The glowing sphere that stands for a held video.
 *
 * Purple → lime gradient (theme.ts) with a soft glow ring around it. The
 * same orb appears on the video when a fist grabs it, next to the chat
 * banner while it is held, and flies to the new message when the hand
 * opens. Reanimated only — no new animation library.
 */
export function Orb({ size = 44 }: { size?: number }) {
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
        <Ionicons name="play" size={size * 0.42} color="#FFFFFF" />
      </LinearGradient>
    </View>
  );
}

/**
 * Grab animation on the video screen.
 *
 * Mounts the moment a fist grabs the video: the orb starts big at the
 * video's center (as if the video card shrank into it) and springs down
 * to its dock at the bottom, where it keeps pulsing gently while the video
 * is held. That pulse is the "Video held" indicator.
 */
export function GrabOrb({ videoHeight }: { videoHeight: number }) {
  const entry = useSharedValue(0);
  const pulse = useSharedValue(1);
  // Start above the dock (video center), shrink into the dock as it arrives.
  const startY = -(videoHeight / 2 - 120);

  useEffect(() => {
    entry.value = withSpring(1, { damping: 14, stiffness: 160 });
    pulse.value = withDelay(500, withRepeat(withTiming(1.1, { duration: 800 }), -1, true));
  }, [entry, pulse]);

  const style = useAnimatedStyle(() => ({
    opacity: entry.value,
    transform: [
      { translateY: (1 - entry.value) * startY },
      { scale: (2.5 - 1.5 * entry.value) * pulse.value },
    ],
  }));

  return (
    <Animated.View pointerEvents="none" style={[styles.grabOrb, style]}>
      <Orb size={44} />
    </Animated.View>
  );
}

/**
 * Optimistic progress ring while a fist is being confirmed.
 *
 * Shown at the video center while the detector is counting stable frames
 * toward FIST (progress 0..1): a lime ring fills around a small orb, so
 * the user feels the response before the grab is confirmed. Hidden once
 * the grab fires (progress 1) or the hand opens again (progress 0).
 */
export function GrabProgressRing({ progress }: { progress: number }) {
  if (progress <= 0 || progress >= 1) return null;
  const R = 34;
  const C = 2 * Math.PI * R;
  return (
    <View pointerEvents="none" style={styles.ringWrap}>
      <Svg width={96} height={96} viewBox="0 0 96 96">
        <Circle cx={48} cy={48} r={R} stroke="rgba(255,255,255,0.25)" strokeWidth={4} fill="rgba(11,11,16,0.45)" />
        <Circle
          cx={48}
          cy={48}
          r={R}
          stroke={colors.lime}
          strokeWidth={4}
          fill="none"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - progress)}
          strokeLinecap="round"
          rotation={-90}
          origin="48, 48"
        />
      </Svg>
      <View style={[styles.ringOrb, { transform: [{ scale: 0.7 + 0.3 * progress }] }]}>
        <Orb size={30} />
      </View>
    </View>
  );
}

/**
 * Release orb in the chat banner.
 *
 * Idle: a small orb pulsing next to the banner text while a video is held.
 * Flying: when the hand opens (or Send is tapped) it lifts out of the
 * banner toward the new message's place at the bottom of the list.
 * Burst: once the message is saved it flashes open (scale + fade) — the
 * video card then springs in behind it. No "sent" is shown before the save.
 */
export function ReleaseOrb({ phase }: { phase: ReleasePhase }) {
  const fly = useSharedValue(0);
  const burst = useSharedValue(0);
  const pulse = useSharedValue(1);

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

  const style = useAnimatedStyle(() => ({
    opacity: 1 - burst.value,
    transform: [
      { translateY: -130 * fly.value },
      { scale: (1 + 0.5 * burst.value) * pulse.value },
    ],
  }));

  return (
    <Animated.View style={style}>
      <Orb size={30} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  grabOrb: { position: 'absolute', bottom: 110, alignSelf: 'center', zIndex: 6 },
  ringWrap: { position: 'absolute', top: '50%', left: '50%', marginLeft: -48, marginTop: -48, zIndex: 6 },
  ringOrb: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
