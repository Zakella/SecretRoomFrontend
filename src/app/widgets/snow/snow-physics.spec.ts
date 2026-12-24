import {
  createFlake,
  CRYSTAL_SPIN,
  CRYSTAL_SPRITE_COUNT,
  CRYSTAL_SPRITE_FIRST,
  DOT_SPRITE,
  FAR,
  fitFlakeSize,
  Flake,
  flakeDrawX,
  flakeSizeRange,
  FLAKE_SPRITE_COUNT,
  FLAKE_SPRITE_FIRST,
  layerCounts,
  MID,
  NEAR,
  resetFlake,
  Rng,
  SNOW_LAYERS,
  stepFlake,
  WIND_MAX,
  windAt,
  wrapX,
} from './snow-physics';

/** Deterministic random source (mulberry32). */
function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DESKTOP = 1000;
const PHONE = 375;

function flakes(layer: number, n: number, rng: Rng, width = DESKTOP): Flake[] {
  const list: Flake[] = [];
  for (let i = 0; i < n; i++) {
    const flake = createFlake();
    resetFlake(flake, layer, width, 800, true, rng);
    list.push(flake);
  }
  return list;
}

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

describe('snow physics: layers', () => {
  it('shares are about 50 / 35 / 15 and add up to the whole', () => {
    const shares = SNOW_LAYERS.map(l => l.share);
    expect(shares[FAR] + shares[MID] + shares[NEAR]).toBeCloseTo(1, 6);
    for (const total of [36, 40, 48, 70, 81, 110]) {
      const [far, mid, near] = layerCounts(total);
      expect(far + mid + near).toBe(total);
      expect(Math.abs(far / total - 0.5)).toBeLessThanOrEqual(0.03);
      expect(Math.abs(mid / total - 0.35)).toBeLessThanOrEqual(0.03);
      expect(Math.abs(near / total - 0.15)).toBeLessThanOrEqual(0.03);
    }
  });

  it('degenerate budgets do not produce negative counts', () => {
    expect(layerCounts(0)).toEqual([0, 0, 0]);
    expect(layerCounts(1).reduce((a, b) => a + b, 0)).toBe(1);
    expect(layerCounts(-5)).toEqual([0, 0, 0]);
  });

  it('flake diameters: far 1–2 px, mid 3–6 px, near 8–14 px on a desktop', () => {
    const rng = seeded(1);
    const within = (list: Flake[], min: number, max: number) => {
      for (const f of list) {
        expect(f.size).toBeGreaterThanOrEqual(min);
        expect(f.size).toBeLessThanOrEqual(max);
      }
    };
    within(flakes(FAR, 500, rng), 1, 2);
    within(flakes(MID, 500, rng), 3, 6);
    within(flakes(NEAR, 2000, rng), 8, 14);
  });

  it('near flakes on a phone (< 768 px) are 6–10 px; far and mid do not change', () => {
    const rng = seeded(12);
    const near = flakes(NEAR, 2000, rng, PHONE);
    for (const f of near) {
      expect(f.size).toBeGreaterThanOrEqual(6);
      expect(f.size).toBeLessThanOrEqual(10);
    }
    expect(near.some(f => f.stellar)).toBeTrue();
    expect(flakeSizeRange(NEAR, 767)).toEqual([6, 10]);
    expect(flakeSizeRange(NEAR, 768)).toEqual([8, 14]);
    expect(flakeSizeRange(MID, PHONE)).toEqual(flakeSizeRange(MID, DESKTOP));
    expect(flakeSizeRange(FAR, PHONE)).toEqual(flakeSizeRange(FAR, DESKTOP));
  });

  it('a resize across the phone breakpoint brings near flakes into the new size range, in place', () => {
    const rng = seeded(13);
    const big = createFlake();
    resetFlake(big, NEAR, DESKTOP, 800, true, rng);
    big.size = 13;
    const {x, y, sprite} = big;
    fitFlakeSize(big, PHONE, rng);
    expect(big.size).toBeGreaterThanOrEqual(6);
    expect(big.size).toBeLessThanOrEqual(10);
    expect(big.drawSize).toBeGreaterThan(big.size);
    expect([big.x, big.y, big.sprite]).toEqual([x, y, sprite]);

    const fits = createFlake();
    resetFlake(fits, NEAR, DESKTOP, 800, true, rng);
    fits.size = 9;
    fitFlakeSize(fits, PHONE, rng);
    expect(fits.size).toBe(9);
  });

  it('near flakes fall faster, sway wider and are more opaque than far ones; mid is in between', () => {
    const rng = seeded(2);
    const [far, mid, near] = [FAR, MID, NEAR].map(layer => flakes(layer, 400, rng));
    const speed = (list: Flake[]) => mean(list.map(f => f.speed));
    expect(speed(mid)).toBeGreaterThan(speed(far));
    expect(speed(near)).toBeGreaterThan(speed(mid));
    expect(Math.max(...far.map(f => f.speed))).toBeLessThan(Math.min(...near.map(f => f.speed)));
    expect(mean(near.map(f => f.alpha))).toBeGreaterThan(mean(far.map(f => f.alpha)));
    expect(mean(near.map(f => f.amp))).toBeGreaterThan(mean(far.map(f => f.amp)));
    expect(SNOW_LAYERS[NEAR].wind).toBeGreaterThan(SNOW_LAYERS[MID].wind);
    expect(SNOW_LAYERS[MID].wind).toBeGreaterThan(SNOW_LAYERS[FAR].wind);
  });

  it('every flake has its own speed, opacity and sway', () => {
    const list = flakes(MID, 50, seeded(3));
    for (const key of ['speed', 'alpha', 'amp', 'freq', 'phase'] as const) {
      expect(new Set(list.map(f => f[key].toFixed(4))).size).toBeGreaterThan(45);
    }
  });

  it('about a third of the near flakes are crystals (28–38 % of 20 000), never in the far or mid layer', () => {
    const rng = seeded(4);
    const near = flakes(NEAR, 20000, rng);
    const crystals = near.filter(f => f.stellar);
    const share = crystals.length / near.length;
    expect(share).toBeGreaterThanOrEqual(0.28);
    expect(share).toBeLessThanOrEqual(0.38);
    for (const f of crystals) {
      expect(f.sprite).toBeGreaterThanOrEqual(CRYSTAL_SPRITE_FIRST);
      expect(f.sprite).toBeLessThan(CRYSTAL_SPRITE_FIRST + CRYSTAL_SPRITE_COUNT);
    }
    expect(flakes(FAR, 2000, rng).some(f => f.stellar)).toBeFalse();
    expect(flakes(MID, 2000, rng).some(f => f.stellar)).toBeFalse();
  });

  it('crystals spin slowly, 0.1–0.5 rad/s, both ways', () => {
    const crystals = flakes(NEAR, 3000, seeded(14)).filter(f => f.stellar);
    for (const f of crystals) {
      expect(Math.abs(f.spin)).toBeGreaterThanOrEqual(CRYSTAL_SPIN[0]);
      expect(Math.abs(f.spin)).toBeLessThanOrEqual(CRYSTAL_SPIN[1]);
    }
    expect(CRYSTAL_SPIN[0]).toBeGreaterThanOrEqual(0.1);
    expect(CRYSTAL_SPIN[1]).toBeLessThanOrEqual(0.5);
    expect(crystals.some(f => f.spin > 0)).toBeTrue();
    expect(crystals.some(f => f.spin < 0)).toBeTrue();
  });

  it('far flakes are dots; mid and the rest of near use every irregular flake sprite', () => {
    const rng = seeded(5);
    expect(flakes(FAR, 200, rng).every(f => f.sprite === DOT_SPRITE)).toBeTrue();
    const isFlakeSprite = (f: Flake) => f.sprite >= FLAKE_SPRITE_FIRST && f.sprite < FLAKE_SPRITE_FIRST + FLAKE_SPRITE_COUNT;
    const mid = flakes(MID, 600, rng);
    expect(mid.every(isFlakeSprite)).toBeTrue();
    expect(new Set(mid.map(f => f.sprite)).size).toBe(FLAKE_SPRITE_COUNT);
    const near = flakes(NEAR, 2000, rng);
    expect(near.filter(f => !f.stellar).every(isFlakeSprite)).toBeTrue();
    expect(new Set(near.filter(f => f.stellar).map(f => f.sprite)).size).toBe(CRYSTAL_SPRITE_COUNT);
  });

  it('a respawned flake starts just above the top edge', () => {
    const rng = seeded(6);
    const f = createFlake();
    resetFlake(f, NEAR, 1000, 800, false, rng);
    expect(f.y + f.drawSize / 2).toBeLessThanOrEqual(0);
    expect(f.y).toBeGreaterThan(-100);
  });
});

describe('snow physics: wind', () => {
  it('stays within ±WIND_MAX, which is a light wind (tens of px/s at most)', () => {
    expect(WIND_MAX).toBeLessThanOrEqual(40);
    let min = Infinity;
    let max = -Infinity;
    for (let t = 0; t < 600; t += 0.1) {
      const w = windAt(t);
      min = Math.min(min, w);
      max = Math.max(max, w);
      expect(Math.abs(w)).toBeLessThanOrEqual(WIND_MAX);
    }
    // it does change: gusts both ways, not a constant drift
    expect(max - min).toBeGreaterThan(20);
    expect(min).toBeLessThan(0);
    expect(max).toBeGreaterThan(0);
  });

  it('changes smoothly: values one frame (16 ms) apart are almost equal', () => {
    for (let t = 0; t < 600; t += 0.37) {
      expect(Math.abs(windAt(t + 0.016) - windAt(t))).toBeLessThan(0.15);
    }
  });

  it('near flakes drift further with the wind than far ones', () => {
    const rng = seeded(7);
    const far = createFlake();
    const near = createFlake();
    resetFlake(far, FAR, 1000, 800, true, rng);
    resetFlake(near, NEAR, 1000, 800, true, rng);
    far.x = 500;
    near.x = 500;
    far.y = near.y = 0;
    stepFlake(far, 0.05, 20, 1000, 800, rng);
    stepFlake(near, 0.05, 20, 1000, 800, rng);
    expect(near.x - 500).toBeGreaterThan(far.x - 500);
    expect(far.x).toBeGreaterThan(500);
  });
});

describe('snow physics: motion', () => {
  it('a flake falls and sways: its drawn x changes over time even without wind', () => {
    const rng = seeded(8);
    const f = createFlake();
    resetFlake(f, MID, 1000, 800, true, rng);
    f.y = 100;
    const xs: number[] = [];
    for (let i = 0; i < 120; i++) {
      stepFlake(f, 0.05, 0, 1000, 800, rng);
      xs.push(flakeDrawX(f));
    }
    expect(f.y).toBeGreaterThan(100);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(f.amp);
  });

  it('a crystal rotates, a soft flake does not need to', () => {
    const rng = seeded(9);
    let crystal: Flake | undefined;
    while (!crystal) {
      const f = createFlake();
      resetFlake(f, NEAR, 1000, 800, true, rng);
      if (f.stellar) crystal = f;
    }
    crystal.y = 0;
    const rot = crystal.rot;
    stepFlake(crystal, 0.05, 0, 1000, 800, rng);
    expect(crystal.rot).not.toBe(rot);
  });

  it('a flake below the bottom edge respawns above the top in the same layer', () => {
    const rng = seeded(10);
    const f = createFlake();
    resetFlake(f, NEAR, 1000, 800, true, rng);
    f.y = 800 + f.drawSize;
    stepFlake(f, 0.016, 0, 1000, 800, rng);
    expect(f.layer).toBe(NEAR);
    expect(f.y).toBeLessThan(0);
  });

  it('wraps across the side edges only once fully out of sight', () => {
    expect(wrapX(-11, 1000, 10)).toBe(-11 + 1020);
    expect(wrapX(1011, 1000, 10)).toBe(1011 - 1020);
    expect(wrapX(-10, 1000, 10)).toBe(-10);
    expect(wrapX(1010, 1000, 10)).toBe(1010);
    expect(wrapX(500, 1000, 10)).toBe(500);
  });

  it('a flake blown past the left edge comes back from the right', () => {
    const rng = seeded(11);
    const f = createFlake();
    resetFlake(f, NEAR, 1000, 800, true, rng);
    f.y = 100;
    f.x = -(f.amp + f.drawSize / 2) - 0.1;
    stepFlake(f, 0.016, -20, 1000, 800, rng);
    expect(f.x).toBeGreaterThan(1000);
  });
});
