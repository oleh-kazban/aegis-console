import { useEffect, useState } from 'react';

export const HERO_NAMES = [
  'abandoned-settlement',
  'airfield-camp',
  'bear',
  'contaminated-zone',
  'dam',
  'deer',
  'field-hospital',
  'harbor-town',
  'hillside-grave',
  'mountain-ridges',
  'mountain-tunnel',
  'radio-tower',
  'rail-bridge',
  'rail-yard',
  'roadblock',
  'ruined-city',
  'runway',
  'shipwrecks',
  'valley-village',
  'village-church',
  'wolves',
];

// Two files per picture: 2560 x 640 for wide screens, and a 960 x 800 crop of its middle for
// phones, where the banner is nearly square.
const heroUrl = (name: string, mobile: boolean) =>
  `/assets/images/hero/${name}${mobile ? '-mobile' : ''}.webp`;

// Matches Tailwind's `sm` breakpoint, where the banner stops being nearly square.
const MOBILE_QUERY = '(max-width: 639px)';

function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState(() => window.matchMedia(MOBILE_QUERY).matches);

  useEffect(() => {
    const query = window.matchMedia(MOBILE_QUERY);
    const onChange = () => setIsMobile(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  return isMobile;
}

export function shuffle<T>(items: readonly T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// Shuffled once per app open: every picture shows once before any repeats. The position comes
// from the time since then, so leaving the dashboard and coming back does not restart it.
const ORDER = shuffle(HERO_NAMES);
const OPENED_AT = Date.now();

const stepAt = (interval: number) => Math.floor((Date.now() - OPENED_AT) / interval);

/** The picture behind the dashboard header; changes every `interval` ms. */
export function useHeroImage(interval = 60_000): string {
  const [step, setStep] = useState(() => stepAt(interval));
  const isMobile = useIsMobile();

  useEffect(() => {
    let timerId: ReturnType<typeof setTimeout>;
    const waitForNext = () => {
      timerId = setTimeout(
        () => {
          setStep(stepAt(interval));
          waitForNext();
        },
        interval - ((Date.now() - OPENED_AT) % interval),
      );
    };
    waitForNext();
    return () => clearTimeout(timerId);
  }, [interval]);

  // Fetch the next picture early, so the crossfade never starts on an empty frame.
  useEffect(() => {
    new Image().src = heroUrl(ORDER[(step + 1) % ORDER.length], isMobile);
  }, [step, isMobile]);

  return heroUrl(ORDER[step % ORDER.length], isMobile);
}
