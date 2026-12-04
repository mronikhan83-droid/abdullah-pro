import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Feed } from '@/components/Feed';
import { IllustratedEmptyState } from '@/components/Graphics';
import { Button } from '@/components/ui';
import { colors } from '@/lib/theme';

type Tab = 'following' | 'forYou';
const TABS: Tab[] = ['following', 'forYou'];

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>('forYou');
  // Measured tab positions (x/width relative to the top bar) so one
  // underline can slide between them instead of two static ones.
  const [layouts, setLayouts] = useState<{ x: number; width: number }[]>([]);
  const underlineX = useSharedValue(0);
  const underlineOpacity = useSharedValue(0);

  useEffect(() => {
    const i = TABS.indexOf(tab);
    const l = layouts[i];
    if (!l) return;
    underlineX.value = withSpring(l.x + l.width / 2 - 12, { damping: 18, stiffness: 250 });
    underlineOpacity.value = withSpring(1, { damping: 18, stiffness: 250 });
  }, [tab, layouts, underlineX, underlineOpacity]);

  const underlineStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: underlineX.value }],
    opacity: underlineOpacity.value,
  }));

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      {/* Both feeds stay mounted so switching tabs keeps your place. */}
      <View style={[StyleSheet.absoluteFill, tab !== 'forYou' && styles.hidden]}>
        <Feed
          source={{ kind: 'forYou' }}
          enabled={tab === 'forYou'}
          empty={
            <IllustratedEmptyState
              icon="sparkles"
              title="Nothing here yet"
              body="Be the first to post something to VYBE."
              action={<Button title="Record a video" variant="lime" icon="videocam" onPress={() => router.push('/camera')} />}
            />
          }
        />
      </View>
      {tab === 'following' && (
        <View style={StyleSheet.absoluteFill}>
          <Feed
            source={{ kind: 'following' }}
            empty={
              <IllustratedEmptyState
                icon="people"
                title="Follow creators you love"
                body="Videos from people you follow show up here, newest first."
                action={<Button title="Discover creators" icon="compass" onPress={() => router.navigate('/discover')} />}
              />
            }
          />
        </View>
      )}

      <View style={[styles.topBar, { top: insets.top + 6 }]} pointerEvents="box-none">
        {TABS.map((t, i) => (
          <Pressable
            key={t}
            onPress={() => setTab(t)}
            hitSlop={10}
            style={styles.topTab}
            onLayout={(e) => {
              const { x, width } = e.nativeEvent.layout;
              setLayouts((prev) => {
                if (prev[i]?.x === x && prev[i]?.width === width) return prev;
                const next = [...prev];
                next[i] = { x, width };
                return next;
              });
            }}
          >
            <Text style={[styles.topTabText, tab === t && styles.topTabActive]}>{t === 'forYou' ? 'For You' : 'Following'}</Text>
          </Pressable>
        ))}
        <Animated.View style={[styles.underline, underlineStyle]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: { opacity: 0, pointerEvents: 'none' },
  topBar: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 28 },
  topTab: { alignItems: 'center', gap: 6 },
  topTabText: { color: 'rgba(255,255,255,0.6)', fontSize: 17, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.4)', textShadowRadius: 6 },
  topTabActive: { color: colors.text },
  // One sliding underline (ঝ): positioned under the active tab's text
  // (text ≈ 22 px tall + 6 px gap), slides with a spring on tab change.
  underline: { position: 'absolute', top: 28, left: 0, width: 24, height: 3, borderRadius: 2, backgroundColor: colors.lime },
});
