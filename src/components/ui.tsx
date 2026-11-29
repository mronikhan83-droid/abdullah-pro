import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import type { ComponentProps, ReactNode } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import { Avatar as GluestackAvatar, AvatarImage } from '@/components/gluestack/avatar';
import { Badge, BadgeText } from '@/components/gluestack/badge';
import { Button as GluestackButton, ButtonText } from '@/components/gluestack/button';
import { Card } from '@/components/gluestack/card';
import { Input, InputField } from '@/components/gluestack/input';
import { colors } from '@/lib/theme';

/**
 * Shared VYBE UI — same exported API as before (Avatar, Button, Field,
 * IconButton, Header, EmptyState, Logo), now built on Gluestack UI v5
 * (UniWind) primitives with the VYBE dark theme tokens from global.css.
 * No screen logic lives here; only presentation changed.
 */
export type IconName = ComponentProps<typeof Ionicons>['name'];

/** Violet → pink gradient used for primary surfaces (buttons, logo, hero art). */
export const GRADIENT_PRIMARY = ['#8B5CF6', '#C026D3', '#EC4899'] as const;
export const GRADIENT_LIME = ['#C6F432', '#8FD400'] as const;

export function Avatar({ uri, size = 40, ring = false }: { uri?: string | null; size?: number; ring?: boolean }) {
  const avatar = uri ? (
    <GluestackAvatar className="bg-secondary" style={{ width: size, height: size, borderRadius: size / 2 }}>
      <AvatarImage source={{ uri }} style={{ width: size, height: size }} />
    </GluestackAvatar>
  ) : (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: colors.surfaceAlt,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Ionicons name="person" size={size * 0.5} color={colors.textFaint} />
    </View>
  );
  if (!ring) return avatar;
  return (
    <View
      style={{
        padding: 3,
        borderRadius: size + 6,
        borderWidth: 2,
        borderColor: colors.primary,
        shadowColor: colors.primary,
        shadowOpacity: 0.45,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 2 },
        elevation: 4,
      }}
    >
      {avatar}
    </View>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'lime' | 'ghost';

const BUTTON_HEIGHT = 52;

export function Button({
  title,
  onPress,
  variant = 'primary',
  icon,
  loading,
  disabled,
  style,
  small,
}: {
  title: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
}) {
  const fg = variant === 'lime' ? colors.limeText : colors.text;
  const height = small ? 36 : BUTTON_HEIGHT;
  return (
    <GluestackButton
      onPress={onPress}
      isDisabled={disabled || loading}
      size={small ? 'sm' : 'lg'}
      variant={variant === 'ghost' ? 'ghost' : variant === 'secondary' ? 'secondary' : 'default'}
      className={
        variant === 'lime'
          ? 'rounded-2xl bg-lime px-5 shadow-lg shadow-lime/25 overflow-hidden'
          : variant === 'secondary'
            ? 'rounded-2xl bg-secondary border border-border px-5'
            : variant === 'ghost'
              ? 'rounded-2xl border border-border px-5'
              : 'rounded-2xl px-5 overflow-hidden shadow-lg shadow-violet-500/40'
      }
      style={[{ height, opacity: disabled ? 0.45 : 1 }, style]}
    >
      {variant === 'primary' && (
        <LinearGradient
          colors={[...GRADIENT_PRIMARY]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[StyleSheet.absoluteFill, { borderRadius: 16 }]}
        />
      )}
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={small ? 15 : 18} color={fg} />}
          <ButtonText
            className="font-bold"
            style={{ color: fg, fontSize: small ? 13 : 16, lineHeight: small ? 18 : 22 }}
          >
            {title}
          </ButtonText>
        </>
      )}
    </GluestackButton>
  );
}

export function Field({ icon, ...props }: TextInputProps & { icon?: IconName }) {
  return (
    <Input
      className="h-[52px] rounded-2xl bg-card border-border px-4 gap-2.5 shadow-sm data-[focus=true]:border-primary"
      style={{ borderWidth: 1 }}
    >
      {icon && <Ionicons name={icon} size={18} color={colors.textMuted} />}
      <InputField
        placeholderTextColor={colors.textFaint}
        selectionColor={colors.primary}
        className="text-foreground text-base"
        {...props}
      />
    </Input>
  );
}

export function IconButton({ name, onPress, size = 22, style }: { name: IconName; onPress?: () => void; size?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <GluestackButton
      onPress={onPress}
      size="icon"
      variant="ghost"
      className="rounded-full bg-card/80 border border-border/60 w-10 h-10"
      style={style}
    >
      <Ionicons name={name} size={size} color={colors.text} />
    </GluestackButton>
  );
}

export function Header({ title, left, right }: { title: string; left?: ReactNode; right?: ReactNode }) {
  return (
    <View style={styles.header}>
      <View style={styles.headerSide}>{left}</View>
      <Text style={styles.headerTitle} numberOfLines={1}>
        {title}
      </Text>
      <View style={[styles.headerSide, { alignItems: 'flex-end' }]}>{right}</View>
    </View>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: IconName; title: string; body?: string; action?: ReactNode }) {
  return (
    <Card className="rounded-3xl bg-card border-border items-center p-8 mx-4 gap-2.5 shadow-lg" size="default">
      <LinearGradient
        colors={['rgba(139,92,246,0.35)', 'rgba(236,72,153,0.18)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.emptyIconGradient}
      >
        <Ionicons name={icon} size={28} color={colors.primary} />
      </LinearGradient>
      <Text style={styles.emptyTitle}>{title}</Text>
      {body && <Text style={styles.emptyBody}>{body}</Text>}
      {action}
    </Card>
  );
}

/** Small pill badge (GlueStack Badge) for counts / tags. */
export function Pill({ label, tone = 'primary' }: { label: string; tone?: 'primary' | 'lime' | 'secondary' }) {
  return (
    <Badge
      variant={tone === 'secondary' ? 'secondary' : 'default'}
      className={tone === 'lime' ? 'rounded-full bg-lime px-2.5 py-1' : 'rounded-full px-2.5 py-1'}
    >
      <BadgeText style={tone === 'lime' ? { color: colors.limeText } : undefined}>{label}</BadgeText>
    </Badge>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <LinearGradient
        colors={[...GRADIENT_PRIMARY]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ width: size, height: size, borderRadius: size * 0.32, alignItems: 'center', justifyContent: 'center', shadowColor: colors.primary, shadowOpacity: 0.5, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 6 }}
      >
        <Text style={{ color: colors.lime, fontWeight: '900', fontSize: size * 0.6 }}>V</Text>
      </LinearGradient>
      <Text style={{ color: colors.text, fontWeight: '900', fontSize: size * 0.75, letterSpacing: 1 }}>VYBE</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  headerSide: { width: 72 },
  headerTitle: { flex: 1, textAlign: 'center', color: colors.text, fontSize: 18, fontWeight: '700' },
  emptyIconGradient: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  emptyBody: { color: colors.textMuted, fontSize: 14, textAlign: 'center', lineHeight: 20, marginBottom: 8 },
});
