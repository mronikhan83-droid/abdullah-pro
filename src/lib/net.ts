import { useSyncExternalStore } from 'react';

/**
 * One shared wrapper for every Supabase call (2026-12-04, network work).
 *
 * What the code showed before this file: every query in api.live.ts awaited
 * with no timeout, failed instantly on the first network error, never
 * retried, and never cached — so a slow or flaky connection showed a bare
 * error (or an empty feed) at once. This module adds:
 * - a ~12 s timeout on reads (15 s on writes),
 * - 2–3 backoff retries on SAFE READ calls only (never on writes, so a
 *   retried send can never duplicate a row),
 * - de-duplication of identical reads that are already in flight,
 * - a single offline flag: any network failure marks the app offline, any
 *   success marks it back online, so screens can show one small banner
 *   instead of raw errors and refresh themselves when the network returns.
 *
 * No new native package: connectivity is derived from request outcomes,
 * not from a NetInfo listener.
 */

export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`Request timed out after ${ms} ms`);
    this.name = 'TimeoutError';
  }
}

const READ_TIMEOUT_MS = 12_000;
const WRITE_TIMEOUT_MS = 15_000;

/** Is the app offline right now (derived from request outcomes)? */
let offline = false;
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

export function useOffline(): boolean {
  return useSyncExternalStore(subscribe, () => offline);
}

/** Current value, for code that reads it outside React. */
export function isOffline(): boolean {
  return offline;
}

function setOffline(next: boolean) {
  if (offline === next) return;
  offline = next;
  emit();
}

function withTimeout<T>(promise: Promise<T> | PromiseLike<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(ms)), ms);
  });
  // Promise.resolve normalizes PostgREST builders (thenables, not Promises).
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
}

/**
 * Is this failure a network problem (worth retrying / worth marking the
 * app offline)? Supabase/PostgREST errors carry a `code` (e.g. 23505) or
 * an HTTP status — those are answers from the server, not network failures.
 * A dropped connection surfaces as a TypeError ("Network request failed",
 * "Failed to fetch") or as our TimeoutError.
 */
export function isNetworkError(e: unknown): boolean {
  if (e instanceof TimeoutError) return true;
  if (e instanceof Error) {
    return /network|fetch|timeout|abort|econn|enotfound|socket/i.test(e.message);
  }
  if (typeof e === 'object' && e !== null) {
    const status = (e as { status?: unknown }).status;
    if (typeof status === 'number') return status >= 500 || status === 0;
    const message = (e as { message?: unknown }).message;
    if (typeof message === 'string') return /network|fetch|timeout|abort/i.test(message);
  }
  return false;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Run a safe read with timeout + backoff retries (2 retries ≈ 3 tries). */
async function readWithRetry<T>(fn: () => Promise<T> | PromiseLike<T>, retries = 2): Promise<T> {
  let attempt = 0;
  for (;;) {
    try {
      const result = await withTimeout(fn(), READ_TIMEOUT_MS);
      setOffline(false);
      return result;
    } catch (e) {
      if (isNetworkError(e)) setOffline(true);
      if (!isNetworkError(e) || attempt >= retries) throw e;
      attempt += 1;
      // Backoff: ~0.4 s, ~0.9 s.
      await sleep(400 * attempt + 100 * attempt * attempt);
    }
  }
}

/** Run a write with a timeout but NO retry (a retry could duplicate it). */
async function writeWithTimeout<T>(fn: () => Promise<T> | PromiseLike<T>): Promise<T> {
  try {
    const result = await withTimeout(fn(), WRITE_TIMEOUT_MS);
    setOffline(false);
    return result;
  } catch (e) {
    if (isNetworkError(e)) setOffline(true);
    throw e;
  }
}

/** Identical reads already in flight share one promise. */
const inflight = new Map<string, Promise<unknown>>();

function dedupe<T>(key: string, fn: () => Promise<T> | PromiseLike<T>): Promise<T> {
  const existing = inflight.get(key);
  if (existing) return existing as Promise<T>;
  const p = Promise.resolve(fn()).finally(() => {
    if (inflight.get(key) === p) inflight.delete(key);
  });
  inflight.set(key, p);
  return p;
}

/**
 * Wrap a Supabase READ call: de-duplicated while in flight, 12 s timeout,
 * up to 2 backoff retries on network failures only.
 */
export function supabaseRead<T>(key: string, fn: () => Promise<T> | PromiseLike<T>): Promise<T> {
  return dedupe(key, () => readWithRetry(fn));
}

/** Wrap a Supabase WRITE call: 15 s timeout, never retried. */
export function supabaseWrite<T>(fn: () => Promise<T> | PromiseLike<T>): Promise<T> {
  return writeWithTimeout(fn);
}
