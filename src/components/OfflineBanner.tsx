import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useOffline } from '@/lib/net';
import { colors, TAB_BAR_HEIGHT } from '@/lib/theme';

/**
 * Small "No connection · Retrying…" pill above the tab bar (2026-12-04,
 * network work). The app used to show a raw error (or a blank feed) the
 * moment a request failed; now a failed request only marks the app offline
 * and this pill appears, cached data stays on screen, and the next
 * successful request clears it by itself. Tapping Retry reloads the feed.
 */
export function OfflineBanner({ onRetry }: { onRetry?: () => void }) {
  const offline = useOffline();
  const insets = useSafeAreaInsets();
  if (!offline) return null;
  return (
    <Animated.View
      entering={FadeIn.duration(200)}
      exiting={FadeOut.duration(200)}
      pointerEvents="box-none"
      style={[styles.wrap, { bottom: TAB_BAR_HEIGHT + insets.bottom + 10 }]}
    >
      <Pressable onPress={onRetry} style={styles.pill}>
        <Ionicons name="cloud-offline-outline" size={14} color={colors.limeText} />
        <Text style={styles.text}>No connection · Retrying…</Text>
        {onRetry ? <Text style={styles.retry}>Retry</Text> : null}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 50 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.lime,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  text: { color: colors.limeText, fontSize: 13, fontWeight: '700' },
  retry: { color: colors.limeText, fontSize: 13, fontWeight: '800', textDecorationLine: 'underline' },
});
