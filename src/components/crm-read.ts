// Drop reads superseded before the current commit settles (including StrictMode remounts).
// In-flight requests keep their own abort or stale-response handling.
export function scheduleCrmRead(read: () => void) {
  let cancelled = false;
  queueMicrotask(() => {
    if (!cancelled) read();
  });
  return () => {
    cancelled = true;
  };
}
