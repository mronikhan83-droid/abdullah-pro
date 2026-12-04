/**
 * Turn any thrown value into a readable message for an Alert.
 *
 * Supabase does not throw `Error` instances: `throw error` in
 * `src/lib/api.live.ts` throws the raw Postgrest / Auth error object,
 * e.g. `{ message, details, hint, code }`. The old pattern
 * `e instanceof Error ? e.message : String(e)` therefore rendered
 * "[object Object]" for every Supabase failure. This helper reads
 * `message` and `details` off plain error objects instead.
 *
 * It also translates raw technical failures into plain language: a user
 * should never see "Network request failed", a PostgREST code, or a
 * database constraint name on screen.
 */
export function errorMessage(e: unknown): string {
  // Unwrap one level of `{ error: ... }` wrapping, if present.
  let value: unknown = e;
  if (typeof value === 'object' && value !== null && 'error' in value) {
    const inner = (value as { error?: unknown }).error;
    if (inner !== undefined && inner !== null) value = inner;
  }

  const raw = readRawMessage(value);
  return friendlyMessage(raw, value);
}

/** The untranslated message, for callers that need to branch on it. */
function readRawMessage(value: unknown): string {
  if (value instanceof Error) {
    return value.message.trim() || 'Something went wrong.';
  }
  if (typeof value === 'string') {
    return value.trim() || 'Something went wrong.';
  }
  if (typeof value === 'object' && value !== null) {
    const obj = value as Record<string, unknown>;
    const message = typeof obj.message === 'string' ? obj.message.trim() : '';
    const details = typeof obj.details === 'string' ? obj.details.trim() : '';
    const parts = [message, details].filter((p, i, arr) => p !== '' && arr.indexOf(p) === i);
    if (parts.length > 0) return parts.join('\n');
    // An object with no message/details (e.g. `{ code: '...' }`):
    // never fall back to "[object Object]".
    const code = typeof obj.code === 'string' ? obj.code.trim() : '';
    if (code) return `Something went wrong. (${code})`;
    return 'Something went wrong.';
  }
  if (value === null || value === undefined) return 'Something went wrong.';
  return String(value);
}

/**
 * Plain-language version of a raw message. Known technical failures get a
 * short sentence anyone can act on; anything already readable passes
 * through unchanged (except a trailing raw code in parentheses, which is
 * dropped when a friendly sentence replaces it).
 */
function friendlyMessage(raw: string, value: unknown): string {
  const lower = raw.toLowerCase();
  if (/network request failed|failed to fetch|network error|econn|enotfound|socket/.test(lower)) {
    return 'No connection. Check your internet and try again.';
  }
  if (/timed out|timeout/.test(lower)) {
    return 'That took too long. Check your connection and try again.';
  }
  if (/not signed in|not authenticated|jwt expired|invalid.*token|session.*expired/i.test(lower)) {
    return 'Your session ended. Please sign in again.';
  }
  if (/duplicate key|unique constraint|23505/.test(lower)) {
    return 'That’s already saved.';
  }
  if (/violates foreign key|23503/.test(lower)) {
    return 'That’s no longer available.';
  }
  if (/row-level security|42501|permission denied/i.test(lower)) {
    return 'You don’t have permission to do that.';
  }
  // A trailing "(CODE)" from an unknown object error is technical noise.
  const withoutCode = raw.replace(/\s*\([A-Z0-9_]{3,}\)\s*$/, '').trim();
  if (withoutCode) return withoutCode;
  return raw || 'Something went wrong.';
}
