import {CRYSTAL_SPRITE_COUNT, FLAKE_SPRITE_COUNT, Rng} from './snow-physics';

/**
 * Pure descriptions of the flake sprites: what to draw, not how. snow-sprites.ts turns them into canvases.
 * Everything is in unit space: the visible radius of the flake is 1, the centre is (0, 0), y grows downwards.
 * Every shape is generated from a fixed seed, so the look is the same on every page load and the specs are stable.
 */

/** One soft round spot of a flake: a radial gradient from white to transparent. */
export interface FlakeBlob {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  /** Opacity of the white centre. */
  readonly alpha: number;
}

/** A clump of snow: a few overlapping soft spots of different size and offset, with a lumpy edge. */
export interface FlakeShape {
  readonly kind: 'flake';
  readonly seed: number;
  readonly blobs: readonly FlakeBlob[];
}

/** A side branch, mirrored on both sides of every arm. */
export interface CrystalBranch {
  /** Where it starts along the arm, 0 = centre, 1 = tip. */
  readonly at: number;
  readonly length: number;
  /** Angle to the arm, rad. */
  readonly angle: number;
}

export type CrystalCentre = 'none' | 'hexagon' | 'plate';

/** A six-armed snow crystal; the six arms are identical (60° symmetry), the arm length is 1. */
export interface CrystalShape {
  readonly kind: 'crystal';
  readonly seed: number;
  readonly arms: 6;
  /** Line width of the arms and branches. */
  readonly lineWidth: number;
  readonly branches: readonly CrystalBranch[];
  /** Outlined hexagon, filled hexagonal plate or nothing in the middle. */
  readonly centre: CrystalCentre;
  /** Circumradius of the centre hexagon. */
  readonly centreSize: number;
}

/** Far layer: a blurred dot, it is only 1–2 px on screen. */
export interface DotShape {
  readonly kind: 'dot';
}

export type SnowShape = DotShape | FlakeShape | CrystalShape;

/** Seeds of the sprites. Picked by eye on a sprite sheet: every one looks different. */
export const FLAKE_SEEDS: readonly number[] = [3, 4, 12, 16, 20, 28];
export const CRYSTAL_SEEDS: readonly number[] = [1, 2, 9, 12, 13];

/** Deterministic random source (mulberry32). */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function between(min: number, max: number, rng: Rng): number {
  return min + rng() * (max - min);
}

export const FLAKE_BLOBS_MIN = 3;
export const FLAKE_BLOBS_MAX = 6;

/**
 * A main spot near the centre plus 2–5 smaller ones around it, at uneven angles and distances; then the clump is
 * centred on its bounding box and scaled so its farthest edge touches the visible radius.
 */
export function flakeShape(seed: number): FlakeShape {
  const rng = seededRng(seed);
  const count = FLAKE_BLOBS_MIN + Math.floor(rng() * (FLAKE_BLOBS_MAX - FLAKE_BLOBS_MIN + 1));
  const raw: FlakeBlob[] = [{
    x: between(-0.08, 0.08, rng), y: between(-0.08, 0.08, rng), r: between(0.48, 0.6, rng), alpha: between(0.9, 1, rng),
  }];
  const start = rng() * Math.PI * 2;
  const step = (Math.PI * 2) / (count - 1);
  for (let i = 1; i < count; i++) {
    const angle = start + i * step + between(-0.55, 0.55, rng);
    const dist = between(0.3, 0.55, rng);
    raw.push({
      x: Math.cos(angle) * dist,
      y: Math.sin(angle) * dist,
      r: between(0.2, 0.42, rng),
      alpha: between(0.65, 1, rng),
    });
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const b of raw) {
    minX = Math.min(minX, b.x - b.r);
    maxX = Math.max(maxX, b.x + b.r);
    minY = Math.min(minY, b.y - b.r);
    maxY = Math.max(maxY, b.y + b.r);
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  let reach = 0;
  for (const b of raw) reach = Math.max(reach, Math.hypot(b.x - cx, b.y - cy) + b.r);
  const k = 1 / reach;
  return {
    kind: 'flake',
    seed,
    blobs: raw.map(b => ({x: (b.x - cx) * k, y: (b.y - cy) * k, r: b.r * k, alpha: b.alpha})),
  };
}

export const CRYSTAL_BRANCHES_MIN = 1;
export const CRYSTAL_BRANCHES_MAX = 3;
/** Branch tips stay this far inside the circle of the arm tips. */
export const CRYSTAL_BRANCH_REACH = 0.92;

/**
 * 1–3 branch pairs per arm, spread along it, shorter towards the tip; a shared branch angle of 40–70°; sometimes
 * a hexagon or a plate in the middle.
 */
export function crystalShape(seed: number): CrystalShape {
  const rng = seededRng(seed);
  const count = CRYSTAL_BRANCHES_MIN + Math.floor(rng() * (CRYSTAL_BRANCHES_MAX - CRYSTAL_BRANCHES_MIN + 1));
  const angle = between(40, 70, rng) * (Math.PI / 180);
  const scale = between(0.28, 0.5, rng);
  const branches: CrystalBranch[] = [];
  for (let i = 0; i < count; i++) {
    const at = 0.22 + ((i + 0.5 + between(-0.2, 0.2, rng)) / count) * 0.62;
    // longest near the middle of the arm, shorter towards the tip
    let length = scale * (1.15 - at * 0.75) * between(0.8, 1.15, rng);
    // keep the tip inside the reach circle: |at·(1,0) + length·(cos a, sin a)| <= reach
    const reach = CRYSTAL_BRANCH_REACH;
    const max = -at * Math.cos(angle) + Math.sqrt(Math.max(0, reach * reach - at * at * Math.sin(angle) ** 2));
    length = Math.min(length, max);
    branches.push({at, length, angle});
  }
  const roll = rng();
  const centre: CrystalCentre = roll < 0.3 ? 'plate' : roll < 0.6 ? 'hexagon' : 'none';
  return {
    kind: 'crystal',
    seed,
    arms: 6,
    lineWidth: between(0.09, 0.12, rng),
    branches,
    centre,
    centreSize: between(0.16, 0.26, rng),
  };
}

/** Shapes in the order of the sprite list (see DOT_SPRITE / FLAKE_SPRITE_FIRST / CRYSTAL_SPRITE_FIRST). */
export function snowShapes(): SnowShape[] {
  const shapes: SnowShape[] = [{kind: 'dot'}];
  for (const seed of FLAKE_SEEDS.slice(0, FLAKE_SPRITE_COUNT)) shapes.push(flakeShape(seed));
  for (const seed of CRYSTAL_SEEDS.slice(0, CRYSTAL_SPRITE_COUNT)) shapes.push(crystalShape(seed));
  return shapes;
}
