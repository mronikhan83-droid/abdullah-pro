/**
 * Turn any thrown value into a readable message for an Alert.
 *
 * Supabase does not throw `Error` instances: `throw error` in
 * `src/lib/api.live.ts` throws the raw Postgrest / Auth error object,
 * e.g. `{ message, details, hint, code }`. The old pattern
 * `e instanceof Error ? e.message : String(e)` therefore rendered
 * "[object Object]" for every Supabase failure. This helper reads
 * `message` and `details` off plain error objects instead.
 */
export function errorMessage(e: unknown): string {
  // Unwrap one level of `{ error: ... }` wrapping, if present.
  let value: unknown = e;
  if (typeof value === 'object' && value !== null && 'error' in value) {
    const inner = (value as { error?: unknown }).error;
    if (inner !== undefined && inner !== null) value = inner;
  }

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
