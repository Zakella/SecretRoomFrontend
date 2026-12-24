import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  InjectionToken,
  NgZone,
  PLATFORM_ID,
  signal,
  viewChild,
} from '@angular/core';
import {DOCUMENT, isPlatformBrowser} from '@angular/common';
import {NavigationEnd, Router} from '@angular/router';
import {filter, Subscription} from 'rxjs';
import {isSnowHiddenOnUrl, isSnowSeason, snowflakeCount} from './snow-season';
import {
  createFlake, fitFlakeSize, Flake, flakeDrawX, layerCounts, resetFlake, Rng, SNOW_LAYERS, stepFlake, windAt,
} from './snow-physics';
import {renderSprites} from './snow-sprites';

/** Current time for the season check. Tests replace it to move "today". */
export const SNOW_CLOCK = new InjectionToken<() => Date>('SNOW_CLOCK', {
  providedIn: 'root',
  factory: () => () => new Date(),
});

/** Canvas resolution never goes above 2x: a 3x phone screen would triple the fill cost for no visible gain. */
const MAX_DPR = 2;
/** After a pause (background tab, debugger) the flakes continue from where they were instead of jumping. */
const MAX_DT_S = 0.05;
const RESIZE_THROTTLE_MS = 150;
/** The wind starts somewhere along its cycle, so two visits do not begin with the same gust. */
const WIND_START_SPAN_S = 120;

const random: Rng = Math.random;

/**
 * SR-382: New Year snow over every page of the site until the end of the season (see snow-season.ts).
 * Three depth layers (far dots, mid flakes, near flakes and rotating crystals), per-flake sway, a slowly changing
 * wind with parallax. The shapes are described in snow-shapes.ts and pre-rendered once (snow-sprites.ts), the motion
 * lives in pure functions (snow-physics.ts). Browser only, started after hydration; the server markup has no trace
 * of it. Off on checkout and for visitors who asked the system for reduced motion.
 */
@Component({
  selector: 'app-snow',
  template: `@if (active()) {<canvas #canvas class="snow" aria-hidden="true"></canvas>}`,
  styleUrl: './snow.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Snow {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly clock = inject(SNOW_CLOCK);
  private readonly zone = inject(NgZone);
  private readonly canvasRef = viewChild<ElementRef<HTMLCanvasElement>>('canvas');

  private readonly started = signal(false);
  private readonly inSeason = signal(false);
  private readonly reducedMotion = signal(false);
  private readonly url = signal('');

  protected readonly active = computed(() =>
    this.started() && this.inSeason() && !this.reducedMotion() && !isSnowHiddenOnUrl(this.url()));

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private flakes: Flake[] = [];
  private sprites: HTMLCanvasElement[] = [];
  private spriteDpr = 0;
  private width = 0;
  private height = 0;
  private dpr = 1;
  private windTime = 0;
  private frame: number | null = null;
  private lastTime: number | null = null;
  private resizeTimer: ReturnType<typeof setTimeout> | null = null;
  private teardown: (() => void) | null = null;
  /** One callback for every frame: no closure is allocated per frame. */
  private readonly onFrame = (time: number) => this.tick(time);

  constructor() {
    // canvas exists exactly while active() is true: start on appearance, stop on removal
    effect(() => {
      const canvas = this.canvasRef()?.nativeElement ?? null;
      if (canvas) this.start(canvas);
      else this.stop();
    });

    if (!isPlatformBrowser(this.platformId)) return;
    afterNextRender(() => this.init());
    inject(DestroyRef).onDestroy(() => {
      this.stop();
      this.teardown?.();
    });
  }

  private init(): void {
    const view = this.document.defaultView;
    if (!view) return;

    const motion = typeof view.matchMedia === 'function' ? view.matchMedia('(prefers-reduced-motion: reduce)') : null;
    this.reducedMotion.set(motion?.matches ?? false);
    const onMotion = (event: MediaQueryListEvent) => this.reducedMotion.set(event.matches);
    motion?.addEventListener?.('change', onMotion);

    this.inSeason.set(isSnowSeason(this.clock()));
    this.url.set(this.router.url);
    const routerSub: Subscription = this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe(e => {
        // a tab left open across the end of the season loses the snow on the next navigation
        this.inSeason.set(isSnowSeason(this.clock()));
        this.url.set(e.urlAfterRedirects);
      });

    const onVisibility = () => this.onVisibilityChange();
    const onResize = () => this.onResize();
    this.zone.runOutsideAngular(() => {
      this.document.addEventListener('visibilitychange', onVisibility);
      view.addEventListener('resize', onResize, {passive: true});
    });

    this.teardown = () => {
      motion?.removeEventListener?.('change', onMotion);
      routerSub.unsubscribe();
      this.document.removeEventListener('visibilitychange', onVisibility);
      view.removeEventListener('resize', onResize);
      if (this.resizeTimer !== null) clearTimeout(this.resizeTimer);
      this.resizeTimer = null;
    };
    this.started.set(true);
  }

  private start(canvas: HTMLCanvasElement): void {
    if (this.canvas === canvas) return;
    this.stop();
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    this.canvas = canvas;
    this.ctx = ctx;
    this.flakes = [];
    this.windTime = random() * WIND_START_SPAN_S;
    this.fit();
    this.resume();
  }

  private stop(): void {
    this.pause();
    this.canvas = null;
    this.ctx = null;
    this.flakes = [];
    this.sprites = [];
    this.spriteDpr = 0;
  }

  private resume(): void {
    if (!this.ctx || this.frame !== null || this.document.visibilityState === 'hidden') return;
    const view = this.document.defaultView;
    if (!view) return;
    this.lastTime = null;
    this.zone.runOutsideAngular(() => {
      this.frame = view.requestAnimationFrame(this.onFrame);
    });
  }

  private pause(): void {
    if (this.frame !== null) this.document.defaultView?.cancelAnimationFrame(this.frame);
    this.frame = null;
    this.lastTime = null;
  }

  private onVisibilityChange(): void {
    if (this.document.visibilityState === 'hidden') this.pause();
    else this.resume();
  }

  private onResize(): void {
    if (this.resizeTimer !== null) return;
    this.resizeTimer = setTimeout(() => {
      this.resizeTimer = null;
      this.fit();
    }, RESIZE_THROTTLE_MS);
  }

  /** Matches the canvas backing store to the viewport, the sprites to its pixel ratio and the flakes to its size. */
  private fit(): void {
    const view = this.document.defaultView;
    if (!this.canvas || !this.ctx || !view) return;
    const width = view.innerWidth;
    const height = view.innerHeight;
    const dpr = Math.min(view.devicePixelRatio || 1, MAX_DPR);
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // sprites are rendered at the largest flake size and scaled down: keep thin crystal lines from aliasing
    // (resizing the canvas resets this state, so it is set here and not once)
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.imageSmoothingQuality = 'high';
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    if (this.spriteDpr !== dpr) {
      this.sprites = renderSprites(this.document, dpr);
      this.spriteDpr = dpr;
    }

    // keep the flakes already in the air, layer by layer; the array stays ordered far → near (= draw order).
    // The width decides phone or desktop for both the count and the near flake size.
    const counts = layerCounts(snowflakeCount(width, height));
    const flakes: Flake[] = [];
    for (let layer = 0; layer < SNOW_LAYERS.length; layer++) {
      let kept = 0;
      for (const flake of this.flakes) {
        if (flake.layer !== layer || kept >= counts[layer]) continue;
        if (flake.x > width) flake.x = random() * width;
        fitFlakeSize(flake, width, random);
        flakes.push(flake);
        kept++;
      }
      for (; kept < counts[layer]; kept++) {
        const flake = createFlake();
        resetFlake(flake, layer, width, height, true, random);
        flakes.push(flake);
      }
    }
    this.flakes = flakes;
  }

  private tick(time: number): void {
    this.frame = null;
    const ctx = this.ctx;
    const view = this.document.defaultView;
    if (!ctx || !view) return;
    const dt = this.lastTime === null ? 0 : Math.min(Math.max((time - this.lastTime) / 1000, 0), MAX_DT_S);
    this.lastTime = time;
    this.windTime += dt;
    const wind = windAt(this.windTime);

    const {width, height, dpr, flakes, sprites} = this;
    ctx.clearRect(0, 0, width, height);
    for (const flake of flakes) {
      stepFlake(flake, dt, wind, width, height, random);
      const sprite = sprites[flake.sprite];
      if (!sprite) continue;
      const size = flake.drawSize;
      const half = size / 2;
      const x = flakeDrawX(flake);
      ctx.globalAlpha = flake.alpha;
      if (flake.stellar) {
        const cos = Math.cos(flake.rot) * dpr;
        const sin = Math.sin(flake.rot) * dpr;
        ctx.setTransform(cos, sin, -sin, cos, x * dpr, flake.y * dpr);
        ctx.drawImage(sprite, -half, -half, size, size);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      } else {
        ctx.drawImage(sprite, x - half, flake.y - half, size, size);
      }
    }
    ctx.globalAlpha = 1;

    this.frame = view.requestAnimationFrame(this.onFrame);
  }
}
