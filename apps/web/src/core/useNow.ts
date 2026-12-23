import { useEffect, useState } from 'react';

/** Current time in ms, refreshed every `intervalMs` while `enabled`; idle (no timer) otherwise. */
export function useNow(intervalMs: number, enabled: boolean): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0); // refresh on enable; a callback keeps setState out of the effect body
    const id = setInterval(tick, intervalMs);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [intervalMs, enabled]);

  return now;
}
