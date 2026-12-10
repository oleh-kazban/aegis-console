import { useEffect, useState } from 'react';

import { FLAVOR_TEXTS, type FlavorTextId } from './flavor-text.data';

// Each page renders its own footer, so the position comes from the time since the app opened
// and not from component state, which would restart on every page change.
const OPENED_AT = Date.now();

function indexAt(interval: number): number {
  return Math.floor((Date.now() - OPENED_AT) / interval) % FLAVOR_TEXTS.length;
}

export interface UseFlavorTextOptions {
  interval?: number;
}

export function useFlavorText({ interval = 60_000 }: UseFlavorTextOptions = {}): {
  flavorText: { id: FlavorTextId };
  activeIndex: number;
} {
  const [activeIndex, setActiveIndex] = useState(() => (interval > 0 ? indexAt(interval) : 0));

  useEffect(() => {
    if (interval <= 0 || FLAVOR_TEXTS.length <= 1) return;

    let timerId: ReturnType<typeof setTimeout>;
    const waitForNext = () => {
      // Only the rest of the current interval, so a page change does not delay the next quote.
      timerId = setTimeout(
        () => {
          setActiveIndex(indexAt(interval));
          waitForNext();
        },
        interval - ((Date.now() - OPENED_AT) % interval),
      );
    };
    waitForNext();

    return () => clearTimeout(timerId);
  }, [interval]);

  return { flavorText: FLAVOR_TEXTS[activeIndex], activeIndex };
}
