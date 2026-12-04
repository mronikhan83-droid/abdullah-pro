import AsyncStorage from '@react-native-async-storage/async-storage';

import type { FeedSource, FeedVideo } from './types';

/**
 * Feed first-page cache (2026-12-04, network work).
 *
 * The feed used to show a spinner until the first page arrived, so a slow
 * connection meant a blank screen on every launch. The first page is now
 * cached locally per feed source and shown instantly on open, while the
 * network refreshes behind it. The cache is a best-effort speed-up, never
 * a source of truth: a failed refresh simply keeps the cached page.
 */

const PREFIX = 'vybe:feedCache:';
/** A cached page older than this is still shown, but always refreshed. */
const MAX_AGE_MS = 24 * 3600 * 1000;

function keyFor(source: FeedSource): string {
  return PREFIX + JSON.stringify(source);
}

export type CachedFeedPage = { videos: FeedVideo[]; savedAt: number };

export async function loadFeedCache(source: FeedSource): Promise<CachedFeedPage | null> {
  try {
    const raw = await AsyncStorage.getItem(keyFor(source));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedFeedPage;
    if (!Array.isArray(parsed.videos) || typeof parsed.savedAt !== 'number') return null;
    if (Date.now() - parsed.savedAt > MAX_AGE_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function saveFeedCache(source: FeedSource, videos: FeedVideo[]): Promise<void> {
  try {
    const page: CachedFeedPage = { videos, savedAt: Date.now() };
    await AsyncStorage.setItem(keyFor(source), JSON.stringify(page));
  } catch {
    // Cache is best-effort; a full disk must never break the feed.
  }
}
