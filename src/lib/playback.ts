import { useSyncExternalStore } from 'react';

/**
 * Which video (by id) currently owns audible playback, if any.
 *
 * Why this exists (2026-12-04, sound-overlap bug): every VideoPost used
 * to manage its own player in isolation. `player.play()` / `player.pause()`
 * are fire-and-forget native calls, and the play/pause effect had no
 * cleanup and early-returned when `mounted` flipped false — so on a fast
 * swipe a play issued for an intermediate video could land after its pause,
 * and nothing ever told the old player to stop. One global id makes the
 * rule deterministic: starting a video claims the id, and every other
 * mounted player pauses + mutes the moment the claim changes.
 */

let currentId: string | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  return () => {
    listeners.delete(onStoreChange);
  };
}

/** Claim audible playback for a video (no-op when it already owns it). */
export function claimPlaying(id: string): void {
  if (currentId === id) return;
  currentId = id;
  emit();
}

/** Release the claim, but only if this video still owns it. */
export function releasePlaying(id: string): void {
  if (currentId !== id) return;
  currentId = null;
  emit();
}

/** Current owner, for code that reads it outside React. */
export function getCurrentlyPlayingId(): string | null {
  return currentId;
}

export function useCurrentlyPlayingId(): string | null {
  return useSyncExternalStore(subscribe, () => currentId);
}
