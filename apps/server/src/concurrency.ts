export function limitConcurrency(limit: number | (() => number)) {
  let active = 0;
  const waiting = new Set<() => void>();
  const available = () => active < (typeof limit === 'number' ? limit : limit());
  return async <T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> => {
    signal?.throwIfAborted();
    if (!available()) {
      const { promise, resolve, reject } = Promise.withResolvers<void>();
      const start = () => { waiting.delete(start); active++; resolve(); };
      const cancel = () => { if (waiting.delete(start)) reject(signal!.reason); };
      waiting.add(start);
      signal?.addEventListener('abort', cancel, { once: true });
      try { await promise; } finally { signal?.removeEventListener('abort', cancel); }
    } else active++;
    try {
      signal?.throwIfAborted();
      return await work();
    } finally {
      active--;
      for (const start of waiting) {
        if (!available()) break;
        start();
      }
    }
  };
}
