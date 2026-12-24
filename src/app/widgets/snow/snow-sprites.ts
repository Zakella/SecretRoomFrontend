import {DOT_FOOTPRINT, FAR, SHAPE_FOOTPRINT, SNOW_LAYERS} from './snow-physics';
import {CrystalShape, FlakeShape, SnowShape, snowShapes} from './snow-shapes';

/**
 * Flake sprites: the shapes from snow-shapes.ts are rendered once into small canvases; a frame then costs one
 * drawImage per flake (no blur filter, no shadowBlur, no paths).
 *
 * Colour: the flakes are white. The site background is a light cream (#FAF8F5) with white cards, where white alone
 * vanishes, so every flake carries a soft grey-blue shadow baked into its sprite: the same silhouette shifted down
 * and to the right, under the white. Crystals also get a thin grey-blue outline under their white lines. No glow
 * around the flake: a halo all round reads as a dot or a light reflection, not as snow.
 */

export interface SpriteSpec {
  readonly shape: SnowShape;
  /** Visible diameter the sprite is rendered at, CSS px; it is scaled to the flake's size when drawn. */
  readonly diameter: number;
  /** Sprite square / visible diameter. */
  readonly footprint: number;
}

/** Sprites never get more than 2 device pixels per CSS pixel (same cap as the main canvas). */
const MAX_SPRITE_DPR = 2;
/** Flakes and crystals are rendered at the largest near size and only scaled down when drawn. */
export const SHAPE_SPRITE_DIAMETER = SNOW_LAYERS[SNOW_LAYERS.length - 1].size[1];

const SHADOW_RGB = '110, 130, 165';
const SHADOW_ALPHA = 0.6;
/** Soft contour all round: offset as a share of the visible diameter (~0.6 px on 14 px), per-copy alpha. */
const CONTOUR_OFFSET = 0.045;
const CONTOUR_ALPHA = 0.16;
/** Shadow shift, share of the visible diameter: ~1 px on a 14 px flake, ~0.5 px on a 6 px one. */
export const SHADOW_OFFSET = 0.085;
const CRYSTAL_OUTLINE_ALPHA = 0.6;
/** Outline stroke width / white line width. */
const CRYSTAL_OUTLINE_WIDTH = 2.1;

/** Sprite list in the order of Flake.sprite. */
export function spriteSpecs(): SpriteSpec[] {
  return snowShapes().map(shape => shape.kind === 'dot'
    ? {shape, diameter: SNOW_LAYERS[FAR].size[1], footprint: DOT_FOOTPRINT}
    : {shape, diameter: SHAPE_SPRITE_DIAMETER, footprint: SHAPE_FOOTPRINT});
}

function pixelRatio(dpr: number): number {
  return Math.min(Math.max(Number.isFinite(dpr) ? dpr : 1, 1), MAX_SPRITE_DPR);
}

/** Side of the sprite canvas in device pixels. */
export function spritePixelSize(spec: SpriteSpec, dpr: number): number {
  return Math.max(2, Math.ceil(spec.diameter * spec.footprint * pixelRatio(dpr)));
}

/**
 * Far dot: a blurred speck, pale blue-white fading out monotonically (a white centre with a darker edge would read
 * as a tiny ring on the cream page).
 */
function drawDot(ctx: CanvasRenderingContext2D, side: number): void {
  const c = side / 2;
  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0, 'rgba(236, 241, 250, 1)');
  g.addColorStop(0.4, 'rgba(205, 216, 236, 0.8)');
  g.addColorStop(1, 'rgba(170, 186, 215, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, side, side);
}

/** White soft spots, in unit space (the transform is set by the caller). */
function drawFlakeBlobs(ctx: CanvasRenderingContext2D, shape: FlakeShape): void {
  for (const b of shape.blobs) {
    const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
    g.addColorStop(0, `rgba(255, 255, 255, ${b.alpha})`);
    g.addColorStop(0.55, `rgba(255, 255, 255, ${b.alpha * 0.9})`);
    g.addColorStop(0.85, `rgba(255, 255, 255, ${b.alpha * 0.4})`);
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function hexagonPath(ctx: CanvasRenderingContext2D, radius: number): void {
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    if (k === 0) ctx.moveTo(radius * Math.cos(a), radius * Math.sin(a));
    else ctx.lineTo(radius * Math.cos(a), radius * Math.sin(a));
  }
  ctx.closePath();
}

/** Arms, mirrored branches and an outlined centre hexagon as one path, in unit space. */
function crystalPath(ctx: CanvasRenderingContext2D, shape: CrystalShape): void {
  ctx.beginPath();
  for (let k = 0; k < shape.arms; k++) {
    const a = (k * 2 * Math.PI) / shape.arms;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    ctx.moveTo(0, 0);
    ctx.lineTo(dx, dy);
    for (const br of shape.branches) {
      const bx = dx * br.at;
      const by = dy * br.at;
      for (const side of [-1, 1]) {
        const b = a + side * br.angle;
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + Math.cos(b) * br.length, by + Math.sin(b) * br.length);
      }
    }
  }
  if (shape.centre === 'hexagon') hexagonPath(ctx, shape.centreSize);
}

/** Thin grey-blue outline under white lines; a plate centre is a filled hexagon. Unit space. */
function drawCrystal(ctx: CanvasRenderingContext2D, shape: CrystalShape): void {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  crystalPath(ctx, shape);
  ctx.strokeStyle = `rgba(${SHADOW_RGB}, ${CRYSTAL_OUTLINE_ALPHA})`;
  ctx.lineWidth = shape.lineWidth * CRYSTAL_OUTLINE_WIDTH;
  ctx.stroke();
  if (shape.centre === 'plate') {
    ctx.beginPath();
    hexagonPath(ctx, shape.centreSize + shape.lineWidth * (CRYSTAL_OUTLINE_WIDTH - 1) / 2);
    ctx.fillStyle = `rgba(${SHADOW_RGB}, ${CRYSTAL_OUTLINE_ALPHA})`;
    ctx.fill();
  }

  crystalPath(ctx, shape);
  ctx.strokeStyle = 'rgba(255, 255, 255, 1)';
  ctx.lineWidth = shape.lineWidth;
  ctx.stroke();
  if (shape.centre === 'plate') {
    ctx.beginPath();
    hexagonPath(ctx, shape.centreSize);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.fill();
  }
}

/**
 * Draws the white shape on a scratch canvas, makes a grey-blue copy of its silhouette and puts it under the white:
 * first as a thin soft contour all round (the edge of a white flake on a light page), then as a stronger shadow
 * shifted down-right; the white shape goes on top. No glow: the tint never extends past ~1 px from the shape.
 */
function drawWithShadow(doc: Document, target: CanvasRenderingContext2D, side: number, radius: number,
                        paint: (ctx: CanvasRenderingContext2D) => void): void {
  const scratch = doc.createElement('canvas');
  scratch.width = side;
  scratch.height = side;
  const ctx = scratch.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(radius, 0, 0, radius, side / 2, side / 2);
  paint(ctx);

  const tint = doc.createElement('canvas');
  tint.width = side;
  tint.height = side;
  const tctx = tint.getContext('2d');
  if (!tctx) return;
  tctx.drawImage(scratch, 0, 0);
  tctx.globalCompositeOperation = 'source-in';
  tctx.fillStyle = `rgb(${SHADOW_RGB})`;
  tctx.fillRect(0, 0, side, side);

  const ring = radius * 2 * CONTOUR_OFFSET;
  target.globalAlpha = CONTOUR_ALPHA;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    target.drawImage(tint, Math.cos(a) * ring, Math.sin(a) * ring);
  }
  const offset = radius * 2 * SHADOW_OFFSET;
  target.globalAlpha = SHADOW_ALPHA;
  target.drawImage(tint, offset, offset);
  target.globalAlpha = 1;
  target.drawImage(scratch, 0, 0);
}

/** Renders one sprite canvas. Canvases are created through the document (no OffscreenCanvas: older Safari). */
export function renderSprite(doc: Document, spec: SpriteSpec, dpr: number): HTMLCanvasElement {
  const canvas = doc.createElement('canvas');
  const side = spritePixelSize(spec, dpr);
  canvas.width = side;
  canvas.height = side;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const shape = spec.shape;
  // visible radius in device pixels
  const radius = (spec.diameter / 2) * pixelRatio(dpr);
  if (shape.kind === 'dot') drawDot(ctx, side);
  else if (shape.kind === 'flake') drawWithShadow(doc, ctx, side, radius, c => drawFlakeBlobs(c, shape));
  else drawWithShadow(doc, ctx, side, radius, c => drawCrystal(c, shape));
  return canvas;
}

/** All sprites for the device pixel ratio, indexed like Flake.sprite. */
export function renderSprites(doc: Document, dpr: number): HTMLCanvasElement[] {
  return spriteSpecs().map(spec => renderSprite(doc, spec, dpr));
}
