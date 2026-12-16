/** FoundyFlow mark and wordmark. Same geometry as public/brand/*.svg. */
import { cx } from './ui';

export const GLYPH_PATH =
  'M13 37V21.5A10.5 10.5 0 0 1 23.5 11H37.5l-4 6.5H23.5a4 4 0 0 0-4 4V22h8.5l5 4.25-5 4.25h-8.5V37z';

/** The app icon: orange tile, ink glyph. Decorative unless a `title` is given. */
export function LogoMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={cx('shrink-0', className)} role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <rect width="48" height="48" rx="11" fill="var(--orange)" />
      <path fill="#201f22" d={GLYPH_PATH} />
    </svg>
  );
}

/** Two-tone wordmark that follows the light/dark theme. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cx('font-bold tracking-[-0.04em]', className)}>
      Foundy<span className="text-orange-text">Flow</span>
    </span>
  );
}
