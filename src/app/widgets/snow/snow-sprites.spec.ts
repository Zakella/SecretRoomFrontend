import {CRYSTAL_SPRITE_FIRST, DOT_SPRITE, FLAKE_SPRITE_FIRST, SPRITE_COUNT} from './snow-physics';
import {renderSprite, renderSprites, SHAPE_SPRITE_DIAMETER, spritePixelSize, spriteSpecs} from './snow-sprites';

function pixels(canvas: HTMLCanvasElement): Uint8ClampedArray {
  return canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
}

/** Alpha-weighted mean "darkness" (0 = white, 765 = black) of the drawn pixels in a quadrant. */
function darkness(canvas: HTMLCanvasElement, quadrant: 'top-left' | 'bottom-right'): number {
  const data = pixels(canvas);
  const half = canvas.width / 2;
  let sum = 0;
  let weight = 0;
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const inside = quadrant === 'top-left' ? x < half && y < half : x >= half && y >= half;
      const i = (y * canvas.width + x) * 4;
      if (!inside || data[i + 3] === 0) continue;
      sum += (765 - data[i] - data[i + 1] - data[i + 2]) * data[i + 3];
      weight += data[i + 3];
    }
  }
  return sum / weight;
}

describe('snow sprites', () => {
  it('one sprite per shape: 8–12 in all', () => {
    const specs = spriteSpecs();
    expect(specs.length).toBe(SPRITE_COUNT);
    expect(specs[DOT_SPRITE].shape.kind).toBe('dot');
    expect(specs[FLAKE_SPRITE_FIRST].shape.kind).toBe('flake');
    expect(specs[CRYSTAL_SPRITE_FIRST].shape.kind).toBe('crystal');
    // flakes and crystals are rendered at the largest near size, so one sprite serves every size
    expect(specs[FLAKE_SPRITE_FIRST].diameter).toBe(14);
    expect(SHAPE_SPRITE_DIAMETER).toBe(14);
  });

  it('pixel size follows the device pixel ratio, capped at 2x', () => {
    const spec = spriteSpecs()[CRYSTAL_SPRITE_FIRST];
    const at1 = spritePixelSize(spec, 1);
    expect(spritePixelSize(spec, 2)).toBeGreaterThan(at1);
    expect(spritePixelSize(spec, 3)).toBe(spritePixelSize(spec, 2));
    expect(spritePixelSize(spec, Number.NaN)).toBe(at1);
  });

  it('sprites stay small: the far dot is a few pixels, every sprite under 64 px', () => {
    const specs = spriteSpecs();
    expect(spritePixelSize(specs[DOT_SPRITE], 2)).toBeLessThanOrEqual(10);
    for (const spec of specs) expect(spritePixelSize(spec, 2)).toBeLessThan(64);
  });

  it('renders every sprite: something opaque inside, transparent corners (no square, no halo)', () => {
    const sprites = renderSprites(document, 2);
    expect(sprites.length).toBe(SPRITE_COUNT);
    for (const canvas of sprites) {
      const data = pixels(canvas);
      let maxAlpha = 0;
      for (let i = 3; i < data.length; i += 4) maxAlpha = Math.max(maxAlpha, data[i]);
      expect(maxAlpha).withContext('drawn').toBeGreaterThan(200);
      const w = canvas.width;
      const h = canvas.height;
      for (const [x, y] of [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]]) {
        expect(data[(y * w + x) * 4 + 3]).withContext(`corner ${x},${y}`).toBeLessThan(10);
      }
    }
  });

  it('flakes and crystals are white, with the grey-blue shadow on the lower right, not all round', () => {
    const specs = spriteSpecs();
    for (let i = FLAKE_SPRITE_FIRST; i < specs.length; i++) {
      const canvas = renderSprite(document, specs[i], 2);
      const data = pixels(canvas);
      // the most opaque pixel is white
      let best = 0;
      for (let p = 0; p < data.length; p += 4) if (data[p + 3] > data[best + 3]) best = p;
      expect(data[best] + data[best + 1] + data[best + 2]).withContext(`sprite ${i} is white`).toBeGreaterThan(735);
      // the shadow shifts down-right: that side is darker than the opposite one
      expect(darkness(canvas, 'bottom-right')).withContext(`sprite ${i} shadow`).toBeGreaterThan(darkness(canvas, 'top-left'));
    }
  });

  it('the shadow is cold: grey-blue, not grey', () => {
    const canvas = renderSprite(document, spriteSpecs()[FLAKE_SPRITE_FIRST], 2);
    const data = pixels(canvas);
    let bluer = 0;
    let warmer = 0;
    for (let p = 0; p < data.length; p += 4) {
      if (data[p + 3] < 30 || data[p] > 230) continue;
      if (data[p + 2] > data[p]) bluer++;
      else warmer++;
    }
    expect(bluer).toBeGreaterThan(0);
    expect(bluer).toBeGreaterThan(warmer);
  });
});
