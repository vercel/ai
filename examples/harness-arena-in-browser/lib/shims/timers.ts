export function setTimeout<T = void>(
  ms = 0,
  value?: T,
  options?: { signal?: AbortSignal },
): Promise<T> {
  const signal = options?.signal;
  if (signal?.aborted) {
    return Promise.reject(
      signal.reason ??
        new DOMException('The operation was aborted.', 'AbortError'),
    );
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(
        signal?.reason ??
          new DOMException('The operation was aborted.', 'AbortError'),
      );
    };
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(value as T);
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export default { setTimeout };
