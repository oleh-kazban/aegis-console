import { Logo } from './Logo';

/** Faint, static brand mark in the bottom-right corner, behind every page. */
export function BackgroundMark() {
  return (
    <Logo
      data-testid="background-mark"
      mainColor="var(--color-text-main)"
      secondaryColor="var(--color-text-main)"
      className="pointer-events-none fixed bottom-24 right-6 -z-10 w-32 opacity-[0.06] sm:w-44 lg:bottom-28 lg:right-12 lg:w-64 [@media(max-height:480px)]:hidden"
    />
  );
}
