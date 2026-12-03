// Share work only while it is in progress. Results and expiry belong to the caller.
export function createInFlightRequests() {
  const pending = new Map();

  function run(key, operation) {
    const ongoing = pending.get(key);
    if (ongoing) return ongoing;

    const request = Promise.resolve().then(operation).finally(() => {
      // A reset may have removed this request and installed a replacement.
      if (pending.get(key) === request) pending.delete(key);
    });
    pending.set(key, request);
    return request;
  }

  return { run, clear: () => pending.clear() };
}
