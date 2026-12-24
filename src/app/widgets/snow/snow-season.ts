import {SITE_LANGUAGES} from '../../lang-matcher';

/**
 * SR-382: the snow is shown up to and including 8 January 2027; from 9 January 2027 00:00 (visitor's local time)
 * it is gone. Exclusive bound. This is the only place to change the season — move the date for the next winter.
 */
export const SNOW_UNTIL = new Date(2027, 0, 9);

/** true while the snow season lasts. */
export function isSnowSeason(now: Date): boolean {
  return now.getTime() < SNOW_UNTIL.getTime();
}

/**
 * true where the snow must not distract: the checkout / payment page (`/:lang/checkout`, also without the language
 * prefix). Query and fragment are ignored. The cart is a drawer over the page, so the snow stays there (below it).
 */
export function isSnowHiddenOnUrl(url: string): boolean {
  const path = url.split(/[?#]/, 1)[0];
  const segments = path.split('/').filter(Boolean);
  if (segments.length > 0 && SITE_LANGUAGES.includes(segments[0])) segments.shift();
  return segments[0] === 'checkout';
}

/**
 * Phone (< 768 px): fewer flakes; desktop: more, both bounded so a huge screen does not cost more CPU.
 * Half of them are tiny far-layer dots (see snow-physics.ts), so the budget is a bit higher than for one layer.
 */
export const SNOW_MOBILE_BREAKPOINT = 768;
const MOBILE_MIN = 36;
const MOBILE_MAX = 48;
const DESKTOP_MIN = 70;
const DESKTOP_MAX = 110;
/** Viewport area (px²) per flake. */
const MOBILE_AREA_PER_FLAKE = 9_000;
const DESKTOP_AREA_PER_FLAKE = 16_000;

/** Number of flakes for the viewport, proportional to its area within the bounds above. */
export function snowflakeCount(viewportWidth: number, viewportHeight: number): number {
  const width = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 0;
  const height = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 0;
  const mobile = width < SNOW_MOBILE_BREAKPOINT;
  const [min, max, perFlake] = mobile
    ? [MOBILE_MIN, MOBILE_MAX, MOBILE_AREA_PER_FLAKE]
    : [DESKTOP_MIN, DESKTOP_MAX, DESKTOP_AREA_PER_FLAKE];
  return Math.min(max, Math.max(min, Math.round((width * height) / perFlake)));
}
