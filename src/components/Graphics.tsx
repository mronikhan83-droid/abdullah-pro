import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/gluestack/card';
import { GRADIENT_PRIMARY, type IconName } from '@/components/ui';
import { colors } from '@/lib/theme';

/**
 * Code-only decorative graphics — no binary image files.
 * Built from expo-linear-gradient + Ionicons so the APK stays light
 * and the art always matches the VYBE theme tokens.
 */

/** Soft aurora blobs that sit behind a screen's content. */
export function AuroraBackground({ children }: { children?: ReactNode }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={['rgba(139,92,246,0.5)', 'rgba(139,92,246,0)']}
        style={[styles.blob, { width: 340, height: 340, top: -110, left: -90 }]}
      />
      <LinearGradient
        colors={['rgba(236,72,153,0.32)', 'rgba(236,72,153,0)']}
        style={[styles.blob, { width: 280, height: 280, top: 120, right: -110 }]}
      />
      <LinearGradient
        colors={['rgba(198,244,50,0.16)', 'rgba(198,244,50,0)']}
        style={[styles.blob, { width: 220, height: 220, bottom: -60, left: '30%' }]}
      />
      {children}
    </View>
  );
}

/** Gradient band for screen headers (Discover, profile, tag pages). */
export function GradientHeaderBand({ height = 120 }: { height?: number }) {
  return (
    <LinearGradient
      colors={['rgba(139,92,246,0.45)', 'rgba(192,38,211,0.22)', 'transparent']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ position: 'absolute', top: 0, left: 0, right: 0, height }}
      pointerEvents="none"
    />
  );
}

/** Hero art for the sign-in screen: a glowing gradient orb with sparkles. */
export function HeroArt() {
  return (
    <View style={styles.hero} pointerEvents="none">
      <LinearGradient colors={[...GRADIENT_PRIMARY]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.orb}>
        <Text style={styles.orbLetter}>V</Text>
      </LinearGradient>
      <View style={[styles.sparkle, { top: 6, right: 34 }]}>
        <Ionicons name="sparkles" size={20} color={colors.lime} />
      </View>
      <View style={[styles.sparkle, { bottom: 10, left: 26 }]}>
        <Ionicons name="musical-note" size={18} color={colors.primary} />
      </View>
      <View style={[styles.sparkle, { top: 44, left: 4 }]}>
        <Ionicons name="heart" size={16} color={colors.like} />
      </View>
    </View>
  );
}

/** Illustrated empty state: aurora card, gradient icon medallion, dotted orbit. */
export function IllustratedEmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: IconName;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <Card className="rounded-[28px] bg-card border-border items-center p-8 mx-4 gap-2 shadow-xl overflow-hidden" size="default">
      <AuroraBackground />
      <View style={styles.medallionWrap}>
        <View style={styles.orbitDot} />
        <View style={[styles.orbitDot, styles.orbitDot2]} />
        <LinearGradient
          colors={[...GRADIENT_PRIMARY]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.medallion}
        >
          <Ionicons name={icon} size={34} color="#FFFFFF" />
        </LinearGradient>
      </View>
      <Text style={styles.title}>{title}</Text>
      {body ? <Text style={styles.body}>{body}</Text> : null}
      {action}
    </Card>
  );
}

const styles = StyleSheet.create({
  blob: { position: 'absolute', borderRadius: 9999 },
  hero: { width: 148, height: 148, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  orb: {
    width: 112,
    height: 112,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.primary,
    shadowOpacity: 0.6,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
    transform: [{ rotate: '-6deg' }],
  },
  orbLetter: { color: colors.lime, fontWeight: '900', fontSize: 58 },
  sparkle: {
    position: 'absolute',
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  medallionWrap: { width: 120, height: 120, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  medallion: {
    width: 88,
    height: 88,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.primary,
    shadowOpacity: 0.55,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  orbitDot: { position: 'absolute', top: 8, right: 14, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.lime },
  orbitDot2: { top: 'auto', right: 'auto', bottom: 12, left: 10, backgroundColor: colors.like },
  title: { color: colors.text, fontSize: 19, fontWeight: '800', textAlign: 'center' },
  body: { color: colors.textMuted, fontSize: 14, textAlign: 'center', lineHeight: 20, marginBottom: 8 },
});
