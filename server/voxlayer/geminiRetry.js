/**
 * Shared retry helper for Gemini API calls in the post-call pipeline.
 * Direct port of bookapt/gemini_retry.py.
 */

const MAX_ATTEMPTS = 4;
const BASE_DELAY_MS = 2000;
const RETRYABLE_CODES = ['503', '429'];
const RETRYABLE_STRINGS = ['unavailable', 'resource_exhausted', 'rate limit', 'quota'];

function isRetryable(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  if (RETRYABLE_STRINGS.some((s) => msg.includes(s))) return true;
  if (RETRYABLE_CODES.some((c) => msg.includes(c))) return true;
  return false;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function callWithRetry(fn, { label = 'gemini_call', fallbackFn = null } = {}) {
  let lastErr = null;
  let delay = BASE_DELAY_MS;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isRetryable(err)) {
        console.error(`${label}: non-retryable error on attempt ${attempt}:`, err.message);
        throw err;
      }
      if (attempt < MAX_ATTEMPTS) {
        console.warn(
          `${label}: transient error on attempt ${attempt}/${MAX_ATTEMPTS} (${err.message}), retrying in ${delay / 1000}s…`
        );
        await sleep(delay);
        delay *= 2;
      } else {
        console.error(`${label}: all ${MAX_ATTEMPTS} attempts failed. Last error:`, err.message);
      }
    }
  }

  if (fallbackFn) {
    console.warn(`${label}: trying fallback model after ${MAX_ATTEMPTS} failures`);
    return await fallbackFn();
  }

  throw lastErr;
}

export default callWithRetry;

