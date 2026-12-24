import {CRYSTAL_SPRITE_COUNT, CRYSTAL_SPRITE_FIRST, DOT_SPRITE, FLAKE_SPRITE_COUNT, FLAKE_SPRITE_FIRST, SPRITE_COUNT} from './snow-physics';
import {
  CRYSTAL_BRANCH_REACH,
  CRYSTAL_BRANCHES_MAX,
  CRYSTAL_BRANCHES_MIN,
  CRYSTAL_SEEDS,
  crystalShape,
  CrystalShape,
  FLAKE_BLOBS_MAX,
  FLAKE_BLOBS_MIN,
  FLAKE_SEEDS,
  flakeShape,
  snowShapes,
} from './snow-shapes';

const SEEDS = Array.from({length: 200}, (_, i) => i + 1);

describe('snow shapes: sprite set', () => {
  it('8–12 sprites: a dot, then 5–6 irregular flakes, then 5–6 crystals', () => {
    const shapes = snowShapes();
    expect(shapes.length).toBe(SPRITE_COUNT);
    expect(shapes.length).toBeGreaterThanOrEqual(8);
    expect(shapes.length).toBeLessThanOrEqual(12);
    expect(shapes[DOT_SPRITE].kind).toBe('dot');
    expect(FLAKE_SPRITE_COUNT).toBeGreaterThanOrEqual(5);
    expect(CRYSTAL_SPRITE_COUNT).toBeGreaterThanOrEqual(5);
    expect(FLAKE_SEEDS.length).toBe(FLAKE_SPRITE_COUNT);
    expect(CRYSTAL_SEEDS.length).toBe(CRYSTAL_SPRITE_COUNT);
    shapes.slice(FLAKE_SPRITE_FIRST, FLAKE_SPRITE_FIRST + FLAKE_SPRITE_COUNT).forEach(s => expect(s.kind).toBe('flake'));
    shapes.slice(CRYSTAL_SPRITE_FIRST).forEach(s => expect(s.kind).toBe('crystal'));
  });

  it('every sprite has its own drawing', () => {
    const shapes = snowShapes();
    expect(new Set(shapes.map(s => JSON.stringify({...s, seed: 0}))).size).toBe(shapes.length);
    expect(new Set(FLAKE_SEEDS).size).toBe(FLAKE_SEEDS.length);
    expect(new Set(CRYSTAL_SEEDS).size).toBe(CRYSTAL_SEEDS.length);
  });

  it('is deterministic: the same seed gives the same shape on every load', () => {
    expect(snowShapes()).toEqual(snowShapes());
    expect(flakeShape(7)).toEqual(flakeShape(7));
    expect(crystalShape(7)).toEqual(crystalShape(7));
  });
});

describe('snow shapes: irregular flake', () => {
  it('3–6 soft spots, all of them inside the visible radius, the farthest touching it', () => {
    const counts = new Set<number>();
    for (const seed of SEEDS) {
      const {blobs} = flakeShape(seed);
      counts.add(blobs.length);
      expect(blobs.length).toBeGreaterThanOrEqual(FLAKE_BLOBS_MIN);
      expect(blobs.length).toBeLessThanOrEqual(FLAKE_BLOBS_MAX);
      const reach = blobs.map(b => Math.hypot(b.x, b.y) + b.r);
      for (const r of reach) expect(r).toBeLessThanOrEqual(1 + 1e-9);
      expect(Math.max(...reach)).toBeCloseTo(1, 6);
      for (const b of blobs) {
        expect(b.r).toBeGreaterThan(0);
        expect(b.alpha).toBeGreaterThan(0);
        expect(b.alpha).toBeLessThanOrEqual(1);
      }
    }
    expect([...counts].sort()).toEqual([3, 4, 5, 6]);
  });

  it('spots differ in size and offset: not a single round spot', () => {
    for (const seed of SEEDS) {
      const {blobs} = flakeShape(seed);
      expect(Math.max(...blobs.map(b => b.r)) - Math.min(...blobs.map(b => b.r))).toBeGreaterThan(0.02);
      expect(blobs.some(b => Math.hypot(b.x, b.y) > 0.2)).toBeTrue();
    }
  });

  it('different seeds, different flakes', () => {
    const keys = SEEDS.map(seed => JSON.stringify(flakeShape(seed).blobs));
    expect(new Set(keys).size).toBe(SEEDS.length);
  });
});

describe('snow shapes: crystal', () => {
  const tip = (at: number, length: number, angle: number) =>
    Math.hypot(at + length * Math.cos(angle), length * Math.sin(angle));

  it('six arms; 1–3 branch pairs per arm, each starting on the arm and ending inside it', () => {
    for (const seed of SEEDS) {
      const c: CrystalShape = crystalShape(seed);
      expect(c.arms).toBe(6);
      expect(c.branches.length).toBeGreaterThanOrEqual(CRYSTAL_BRANCHES_MIN);
      expect(c.branches.length).toBeLessThanOrEqual(CRYSTAL_BRANCHES_MAX);
      for (const b of c.branches) {
        expect(b.at).toBeGreaterThan(0);
        expect(b.at).toBeLessThan(1);
        expect(b.length).toBeGreaterThan(0);
        expect(b.angle).toBeGreaterThan(0);
        expect(b.angle).toBeLessThan(Math.PI / 2);
        expect(tip(b.at, b.length, b.angle)).toBeLessThanOrEqual(CRYSTAL_BRANCH_REACH + 1e-9);
      }
      expect(c.lineWidth).toBeGreaterThan(0);
      expect(c.lineWidth).toBeLessThan(0.2);
      expect(c.centreSize).toBeLessThan(0.5);
    }
  });

  it('crystals vary: branch count, angle and centre (none, hexagon, plate) all occur', () => {
    const all = SEEDS.map(crystalShape);
    expect(new Set(all.map(c => c.branches.length)).size).toBe(CRYSTAL_BRANCHES_MAX - CRYSTAL_BRANCHES_MIN + 1);
    expect(new Set(all.map(c => c.centre))).toEqual(new Set(['none', 'hexagon', 'plate']));
    expect(new Set(all.map(c => c.branches[0].angle.toFixed(3))).size).toBeGreaterThan(150);
  });

  it('the crystals in the sprite set do not repeat each other', () => {
    const set = CRYSTAL_SEEDS.map(crystalShape);
    expect(new Set(set.map(c => `${c.branches.length}/${c.centre}`)).size).toBeGreaterThanOrEqual(4);
  });
});
