export interface RetryOptions {
  attempts?: number;
  baseDelayMs?: number;
}

/// Retries a failing promise a few times with a short backoff, but only for
/// transient RPC failures (HTTP 429 / rate limiting). Other errors throw
/// immediately so they surface quickly.
export async function withRetry<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const attempts = options.attempts ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 600;
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = String((err as any)?.message ?? err ?? "");
      const retryable = /429|too many requests|rate limit/i.test(msg);
      if (!retryable || i === attempts - 1) throw err;
      await new Promise((r) => setTimeout(r, baseDelayMs * (i + 1)));
    }
  }
  throw lastErr;
}