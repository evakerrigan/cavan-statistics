/**
 * Shared request pacing and pause/abort helpers for Cavan API calls.
 */

export type RequestDelayRange = {
  minMs: number;
  maxMs: number;
};

// Requests go strictly one at a time, with a random 1–2 s pause between
// them, to keep the load on Cavan low.
export const CAVAN_REQUEST_DELAY: RequestDelayRange = {
  minMs: 1000,
  maxMs: 2000,
};

export class SyncPausedError extends Error {
  constructor() {
    super('Sync paused by user');
    this.name = 'SyncPausedError';
  }
}

export type SessionOptions = {
  signal?: AbortSignal;
};

export const throwIfAborted = (signal?: AbortSignal): void => {
  if (signal?.aborted) throw new SyncPausedError();
};

export const avgDelayMs = (range: RequestDelayRange): number =>
  (range.minMs + range.maxMs) / 2;

export const sleepWithSignal = (
  ms: number,
  signal?: AbortSignal
): Promise<void> => {
  if (signal?.aborted) return Promise.reject(new SyncPausedError());
  if (ms <= 0) return Promise.resolve();

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(doneTimer);
      signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      cleanup();
      reject(new SyncPausedError());
    };

    const doneTimer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);

    signal?.addEventListener('abort', onAbort, { once: true });
  });
};

export const pause = (
  range: RequestDelayRange = CAVAN_REQUEST_DELAY,
  extraMs = 0,
  signal?: AbortSignal
): Promise<void> =>
  sleepWithSignal(
    range.minMs + Math.random() * (range.maxMs - range.minMs) + extraMs,
    signal
  );
