import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, AppState, FlatList, RefreshControl, StyleSheet, Text, View, type ViewToken } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { VideoPost } from '@/components/VideoPost';
import { VideoPreloader } from '@/components/VideoPreloader';
import { fetchFeed, PAGE_SIZE, type FeedSource } from '@/lib/api';
import { on } from '@/lib/events';
import { loadFeedCache, saveFeedCache } from '@/lib/feedCache';
import { useOffline } from '@/lib/net';
import { colors } from '@/lib/theme';
import type { FeedVideo } from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';

type Props = {
  source: FeedSource;
  /** Jump straight to this video (e.g. opened from a profile grid). */
  startAtId?: string;
  /** Extra condition for playback, e.g. the For You tab being the selected one. */
  enabled?: boolean;
  empty?: ReactNode;
};

export function Feed({ source, startAtId, enabled = true, empty }: Props) {
  const { session } = useAuth();
  const focused = useIsFocused();
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const [height, setHeight] = useState(0);
  const [videos, setVideos] = useState<FeedVideo[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  /** The last load failed and there is nothing on screen to show. */
  const [failed, setFailed] = useState(false);
  const done = useRef(false);
  const loadingMore = useRef(false);
  const offline = useOffline();
  /** FlatList ref for auto-advance (scroll to the next video on end). */
  const listRef = useRef<FlatList<FeedVideo> | null>(null);
  /** True while the user's finger (or momentum) is scrolling the list. */
  const draggingRef = useRef(false);
  /** Mirror of `index` for the auto-advance callback (avoids stale closures). */
  const indexRef = useRef(0);
  useEffect(() => {
    indexRef.current = index;
  }, [index]);

  const sourceKey = JSON.stringify(source);

  const load = useCallback(
    async (reset: boolean) => {
      if (loadingMore.current || (!reset && done.current)) return;
      loadingMore.current = true;
      try {
        // When opening a specific video, grab a bigger first page so it is likely included.
        const limit = reset && startAtId ? 60 : PAGE_SIZE;
        const page = await fetchFeed(JSON.parse(sourceKey), reset ? 0 : videos.length, limit);
        done.current = page.length < limit;
        setFailed(false);
        if (reset && startAtId) {
          const i = page.findIndex((v) => v.id === startAtId);
          setIndex(Math.max(0, i));
        }
        if (reset && page.length > 0) {
          // Cache only the first page: it is what the next launch shows instantly.
          saveFeedCache(JSON.parse(sourceKey), page).catch(() => {});
        }
        setVideos((prev) => {
          if (reset) return page;
          const seen = new Set(prev.map((v) => v.id));
          return [...prev, ...page.filter((v) => !seen.has(v.id))];
        });
      } catch {
        // A failed load never clears what is already on screen (cache or an
        // earlier page): the offline banner explains it, and pull-to-refresh
        // retries. The raw error stays out of the UI.
        setFailed((prev) => prev || videos.length === 0);
      } finally {
        loadingMore.current = false;
        setLoading(false);
        setRefreshing(false);
      }
    },
    [sourceKey, startAtId, videos.length],
  );

  // Initial load: the cached first page (if any) shows instantly, then the
  // network refreshes behind it. Callers pass a fixed source per mounted Feed.
  // load() only sets state after its network request resolves, so this cannot cascade renders.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const cached = await loadFeedCache(JSON.parse(sourceKey));
      if (!cancelled && cached && cached.videos.length > 0) {
        setVideos(cached.videos);
        setLoading(false);
        if (startAtId) {
          const i = cached.videos.findIndex((v) => v.id === startAtId);
          if (i >= 0) setIndex(i);
        }
      }
      if (!cancelled) load(true);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // When the network comes back and the screen is empty, retry on its own.
  // load() only sets state after its network request resolves, so this cannot cascade renders.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!offline && videos.length === 0 && failed) load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offline]);

  // Prefetch the next page before the user reaches the end, so swiping
  // never waits on the network for the next video.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (videos.length > 0 && index >= videos.length - 3) load(false);
  }, [index, videos.length, load]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setAppActive(s === 'active'));
    return () => sub.remove();
  }, []);

  // Keep posts in sync with actions taken elsewhere.
  useEffect(() => {
    const offs = [
      on('follow', ({ userId, following }) =>
        setVideos((vs) => vs.map((v) => (v.user_id === userId ? { ...v, following_author: following } : v))),
      ),
      on('commentCount', ({ videoId, delta }) =>
        setVideos((vs) => vs.map((v) => (v.id === videoId ? { ...v, comments_count: Math.max(0, v.comments_count + delta) } : v))),
      ),
      on('videoDeleted', ({ videoId }) => setVideos((vs) => vs.filter((v) => v.id !== videoId))),
      on('videoHidden', ({ videoId }) => setVideos((vs) => vs.filter((v) => v.id !== videoId))),
      on('blocked', ({ userId }) => setVideos((vs) => vs.filter((v) => v.user_id !== userId))),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  // FlatList requires this callback to never change identity.
  const onViewableItemsChanged = useCallback(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const first = viewableItems[0];
    if (first?.index != null) setIndex(first.index);
  }, []);

  const onChange = useCallback((next: FeedVideo) => {
    setVideos((vs) => vs.map((v) => (v.id === next.id ? next : v)));
  }, []);

  // Auto-advance (2026-12-05): when the active video plays to the end,
  // scroll to the next one — TikTok-style, instead of looping forever.
  // Guards: never while the user is dragging (the scroll would fight
  // their finger — the video just loops once and tries again at the next
  // wrap), never past the last video (it keeps looping), and never if
  // the ended video is no longer the one on screen.
  const advance = useCallback(
    (endedVideoId: string) => {
      if (draggingRef.current) return;
      const current = indexRef.current;
      if (current >= videos.length - 1) return;
      if (videos[current]?.id !== endedVideoId) return;
      listRef.current?.scrollToIndex({ index: current + 1, animated: true });
    },
    [videos],
  );

  const screenFocused = focused && appActive && enabled;

  return (
    <View style={styles.container} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      {loading || !height ? (
        <FeedSkeleton />
      ) : videos.length === 0 ? (
        <View style={styles.center}>
          {failed ? (
            <View style={styles.failedBox}>
              <Text style={styles.failedTitle}>Couldn’t load videos</Text>
              <Text style={styles.failedBody}>Check your connection and try again.</Text>
              <Text style={styles.failedRetry} onPress={() => load(true)}>
                Try again
              </Text>
            </View>
          ) : (
            empty
          )}
        </View>
      ) : (
        <FlatList
          ref={listRef}
          data={videos}
          keyExtractor={(v) => v.id}
          renderItem={({ item, index: i }) => (
            <VideoPost
              video={item}
              height={height}
              active={i === index}
              mounted={Math.abs(i - index) <= 1}
              screenFocused={screenFocused}
              meId={session?.user.id}
              onChange={onChange}
              onEnded={advance}
            />
          )}
          initialScrollIndex={index}
          getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
          pagingEnabled
          snapToInterval={height}
          snapToAlignment="start"
          decelerationRate="fast"
          disableIntervalMomentum
          showsVerticalScrollIndicator={false}
          windowSize={3}
          initialNumToRender={2}
          maxToRenderPerBatch={2}
          removeClippedSubviews
          onViewableItemsChanged={onViewableItemsChanged}
          viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
          onScrollBeginDrag={() => {
            draggingRef.current = true;
          }}
          onScrollEndDrag={() => {
            draggingRef.current = false;
          }}
          onMomentumScrollEnd={() => {
            draggingRef.current = false;
          }}
          onEndReached={() => load(false)}
          onEndReachedThreshold={2}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              tintColor={colors.text}
              onRefresh={() => {
                setRefreshing(true);
                done.current = false;
                load(true);
              }}
            />
          }
        />
      )}
      {/* Headless preload (slow-start fix): the two videos beyond the
          mounted ±1 window buffer ahead into the shared disk cache, so
          swiping to them starts from cache instead of the network. The
          mounted window is NOT widened — more mounted posts would mean
          more standby cameras and detectors. Keyed by video id, so a
          preloader survives a swipe that only shifts its slot. */}
      {videos[index + 2] ? <VideoPreloader key={videos[index + 2].id} uri={videos[index + 2].video_url} /> : null}
      {videos[index + 3] ? <VideoPreloader key={videos[index + 3].id} uri={videos[index + 3].video_url} /> : null}
    </View>
  );
}

/**
 * Skeleton shown while the first page loads (and no cache exists): a
 * pulsing video-shaped block with the action rail and caption lines, so
 * the screen never sits blank with only a spinner. Pure Reanimated pulse
 * on the UI thread — no React re-renders.
 */
function FeedSkeleton() {
  const pulse = useSharedValue(0.35);
  useEffect(() => {
    pulse.value = withRepeat(withTiming(0.7, { duration: 900 }), -1, true);
  }, [pulse]);
  const style = useAnimatedStyle(() => ({ opacity: pulse.value }));
  return (
    <Animated.View style={[styles.skeleton, style]}>
      <View style={styles.skeletonRail}>
        {[0, 1, 2, 3, 4].map((i) => (
          <View key={i} style={styles.skeletonDot} />
        ))}
      </View>
      <View style={styles.skeletonMeta}>
        <View style={[styles.skeletonLine, { width: 140 }]} />
        <View style={[styles.skeletonLine, { width: 200 }]} />
        <View style={[styles.skeletonLine, { width: 90 }]} />
      </View>
      <ActivityIndicator color={colors.primary} style={styles.skeletonSpinner} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  failedBox: { alignItems: 'center', gap: 8, paddingHorizontal: 32 },
  failedTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  failedBody: { color: colors.textMuted, fontSize: 14, textAlign: 'center' },
  failedRetry: { color: colors.lime, fontSize: 15, fontWeight: '800', marginTop: 8 },
  skeleton: { flex: 1, backgroundColor: '#0B0B10', justifyContent: 'flex-end' },
  skeletonRail: { position: 'absolute', right: 18, bottom: 120, gap: 16, alignItems: 'center' },
  skeletonDot: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceAlt },
  skeletonMeta: { position: 'absolute', left: 16, bottom: 110, gap: 10 },
  skeletonLine: { height: 14, borderRadius: 7, backgroundColor: colors.surfaceAlt },
  skeletonSpinner: { position: 'absolute', top: '45%', left: 0, right: 0 },
});
