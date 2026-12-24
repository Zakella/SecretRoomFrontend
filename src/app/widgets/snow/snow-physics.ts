import {SNOW_MOBILE_BREAKPOINT} from './snow-season';

/**
 * Pure snow model: depth layers, per-flake parameters, wind and motion. No DOM, no canvas — the component only
 * draws what this module computes, and the specs cover it without a browser.
 */

/** Random source in [0, 1). Tests pass a seeded one. */
export type Rng = () => number;

export type Range = readonly [min: number, max: number];

export interface SnowLayerSpec {
  readonly name: 'far' | 'mid' | 'near';
  /** Share of the total flake count. */
  readonly share: number;
  /** Visible diameter of the flake on a desktop, CSS px. */
  readonly size: Range;
  /** Visible diameter on a phone (viewport narrower than SNOW_MOBILE_BREAKPOINT); `size` when absent. */
  readonly mobileSize?: Range;
  /** Fall speed, px/s. */
  readonly speed: Range;
  readonly alpha: Range;
  /** Sway amplitude, px. */
  readonly swayAmp: Range;
  /** Sway angular speed, rad/s. */
  readonly swayFreq: Range;
  /** How much of the global wind this layer takes: near flakes drift more than far ones (parallax). */
  readonly wind: number;
  /** Share of the layer drawn as six-armed crystals; the rest are soft irregular flakes (far: plain dots). */
  readonly crystalShare: number;
}

export const FAR = 0;
export const MID = 1;
export const NEAR = 2;

/** Ordered far → near: this is also the draw order. */
export const SNOW_LAYERS: readonly SnowLayerSpec[] = [
  {
    name: 'far', share: 0.5, size: [1, 2], speed: [14, 24], alpha: [0.45, 0.7],
    swayAmp: [3, 8], swayFreq: [0.3, 0.8], wind: 0.35, crystalShare: 0,
  },
  {
    name: 'mid', share: 0.35, size: [3, 6], speed: [26, 42], alpha: [0.6, 0.85],
    swayAmp: [6, 16], swayFreq: [0.35, 1], wind: 0.65, crystalShare: 0,
  },
  {
    name: 'near', share: 0.15, size: [8, 14], mobileSize: [6, 10], speed: [48, 78], alpha: [0.75, 0.95],
    swayAmp: [10, 26], swayFreq: [0.4, 1.2], wind: 1, crystalShare: 1 / 3,
  },
];

/** Crystals are lighter for their size and fall a bit slower. */
export const CRYSTAL_SPEED_FACTOR = 0.85;
/** Rotation speed, rad/s, either direction. */
export const CRYSTAL_SPIN: Range = [0.1, 0.5];

/**
 * Sprite list layout (snow-sprites.ts renders it in this order): one soft dot for the far layer, then the
 * irregular flakes, then the crystals.
 */
export const DOT_SPRITE = 0;
export const FLAKE_SPRITE_FIRST = 1;
export const FLAKE_SPRITE_COUNT = 6;
export const CRYSTAL_SPRITE_FIRST = FLAKE_SPRITE_FIRST + FLAKE_SPRITE_COUNT;
export const CRYSTAL_SPRITE_COUNT = 5;
export const SPRITE_COUNT = CRYSTAL_SPRITE_FIRST + CRYSTAL_SPRITE_COUNT;

/** Drawn square / visible diameter. The far dot is a blurred gradient that spills past its visible size. */
export const DOT_FOOTPRINT = 2.2;
/** Flakes and crystals: room for the soft edge, the offset shadow and the outline baked into the sprite. */
export const SHAPE_FOOTPRINT = 1.25;

/** Spawn band above the top edge, px: flakes enter one by one instead of in a row. */
const SPAWN_BAND = 40;

/** Wind: a constant light drift plus two slow sines with unrelated periods, so it never repeats visibly. */
const WIND_BIAS = 4;
const WIND_A1 = 12;
const WIND_P1 = 27;
const WIND_A2 = 7;
const WIND_P2 = 61;
/** Upper bound of |windAt(t)|, px/s. */
export const WIND_MAX = Math.abs(WIND_BIAS) + WIND_A1 + WIND_A2;

export interface Flake {
  layer: number;
  /** Centre line of the sway, CSS px. */
  x: number;
  y: number;
  /** Visible diameter, CSS px. */
  size: number;
  /** Side of the drawn sprite square, CSS px. */
  drawSize: number;
  speed: number;
  amp: number;
  phase: number;
  freq: number;
  alpha: number;
  /** Six-armed crystal: drawn rotated. */
  stellar: boolean;
  /** Rotation, rad, and its speed, rad/s (crystals only). */
  rot: number;
  spin: number;
  /** Index into the sprite list, see DOT_SPRITE / FLAKE_SPRITE_FIRST / CRYSTAL_SPRITE_FIRST. */
  sprite: number;
}

function between(range: Range, rng: Rng): number {
  return range[0] + rng() * (range[1] - range[0]);
}

function pick(first: number, count: number, rng: Rng): number {
  return first + Math.min(count - 1, Math.floor(rng() * count));
}

/** Flake counts per layer [far, mid, near] for the total budget; always sums up to the total. */
export function layerCounts(total: number): [number, number, number] {
  const n = Math.max(0, Math.floor(total));
  const far = Math.round(n * SNOW_LAYERS[FAR].share);
  const near = Math.min(n - far, Math.round(n * SNOW_LAYERS[NEAR].share));
  return [far, n - far - near, near];
}

/** Visible diameter range of the layer for the viewport width (same phone breakpoint as the flake count). */
export function flakeSizeRange(layer: number, viewportWidth: number): Range {
  const spec = SNOW_LAYERS[layer];
  return viewportWidth < SNOW_MOBILE_BREAKPOINT && spec.mobileSize ? spec.mobileSize : spec.size;
}

function setSize(flake: Flake, size: number): void {
  flake.size = size;
  flake.drawSize = size * (flake.layer === FAR ? DOT_FOOTPRINT : SHAPE_FOOTPRINT);
}

export function createFlake(): Flake {
  return {
    layer: FAR, x: 0, y: 0, size: 0, drawSize: 0, speed: 0, amp: 0, phase: 0, freq: 0, alpha: 0,
    stellar: false, rot: 0, spin: 0, sprite: 0,
  };
}

/**
 * Gives the flake a fresh look and position in its layer, in place (no allocation, so it is safe inside a frame).
 * `anywhere`: somewhere on the screen (first fill); otherwise just above the top edge (respawn).
 */
export function resetFlake(flake: Flake, layer: number, width: number, height: number, anywhere: boolean, rng: Rng): void {
  const spec = SNOW_LAYERS[layer];
  const stellar = spec.crystalShare > 0 && rng() < spec.crystalShare;
  flake.layer = layer;
  flake.stellar = stellar;
  setSize(flake, between(flakeSizeRange(layer, width), rng));
  flake.speed = between(spec.speed, rng) * (stellar ? CRYSTAL_SPEED_FACTOR : 1);
  flake.amp = between(spec.swayAmp, rng);
  flake.freq = between(spec.swayFreq, rng);
  flake.phase = rng() * Math.PI * 2;
  flake.alpha = between(spec.alpha, rng);
  flake.rot = rng() * Math.PI * 2;
  flake.spin = between(CRYSTAL_SPIN, rng) * (rng() < 0.5 ? -1 : 1);
  if (layer === FAR) flake.sprite = DOT_SPRITE;
  else if (stellar) flake.sprite = pick(CRYSTAL_SPRITE_FIRST, CRYSTAL_SPRITE_COUNT, rng);
  else flake.sprite = pick(FLAKE_SPRITE_FIRST, FLAKE_SPRITE_COUNT, rng);
  flake.x = rng() * width;
  flake.y = anywhere ? rng() * height : -flake.drawSize / 2 - rng() * SPAWN_BAND;
}

/**
 * After a resize across the phone breakpoint: a flake whose diameter does not fit the new range gets a new one,
 * keeping its place and look.
 */
export function fitFlakeSize(flake: Flake, width: number, rng: Rng): void {
  const [min, max] = flakeSizeRange(flake.layer, width);
  if (flake.size < min || flake.size > max) setSize(flake, between([min, max], rng));
}

/** Global wind at time t (s), px/s; positive blows to the right. Smooth and bounded by WIND_MAX. */
export function windAt(t: number): number {
  return WIND_BIAS
    + WIND_A1 * Math.sin((2 * Math.PI * t) / WIND_P1)
    + WIND_A2 * Math.sin((2 * Math.PI * t) / WIND_P2 + 1.3);
}

/**
 * A sway centre that left the screen by more than `margin` comes back from the other side, just as far out.
 * With margin = sway amplitude + half the sprite, the flake is invisible on both sides of the jump.
 */
export function wrapX(x: number, width: number, margin: number): number {
  const span = width + 2 * margin;
  if (x < -margin) return x + span;
  if (x > width + margin) return x - span;
  return x;
}

/** Horizontal position the flake is drawn at: the sway centre plus the sine sway. */
export function flakeDrawX(flake: Flake): number {
  return flake.x + Math.sin(flake.phase) * flake.amp;
}

/** Advances the flake by dt seconds under the given wind; a flake below the bottom edge respawns at the top. */
export function stepFlake(flake: Flake, dt: number, wind: number, width: number, height: number, rng: Rng): void {
  flake.y += flake.speed * dt;
  flake.phase += flake.freq * dt;
  if (flake.stellar) flake.rot += flake.spin * dt;
  flake.x = wrapX(flake.x + wind * SNOW_LAYERS[flake.layer].wind * dt, width, flake.amp + flake.drawSize / 2);
  if (flake.y - flake.drawSize / 2 > height) resetFlake(flake, flake.layer, width, height, false, rng);
}
