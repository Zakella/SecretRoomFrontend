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
/** Light site background (#FAF8F5, white cards): pure white flakes vanish, so the fill is a pale ice blue with a grey-blue outline. */
const FLAKE_FILL = '#d6e3f5';
const FLAKE_STROKE = 'rgba(125, 150, 190, 0.55)';
const FLAKE_STROKE_WIDTH = 0.75;

interface Flake {
  /** Centre line of the sway. */
  x: number;
  y: number;
  r: number;
  /** Fall speed, px/s. */
  speed: number;
  /** Sway amplitude, px. */
  sway: number;
  /** Sway phase, rad, and its speed, rad/s. */
  phase: number;
  freq: number;
  alpha: number;
}

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function newFlake(width: number, height: number, anywhere: boolean): Flake {
  const r = rand(2, 4);
  return {
    x: rand(0, width),
    y: anywhere ? rand(0, height) : -r - rand(0, 40),
    r,
    // bigger flakes fall a bit faster — gives depth without blur
    speed: rand(18, 30) + r * 8,
    sway: rand(8, 26),
    phase: rand(0, Math.PI * 2),
    freq: rand(0.4, 1.2),
    alpha: rand(0.7, 0.95),
  };
}

/**
 * SR-382: New Year snow over every page of the site until the end of the season (see snow-season.ts).
 * Browser only, started after hydration; the server markup has no trace of it. Off on checkout and for visitors
 * who asked the system for reduced motion.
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
  private width = 0;
  private height = 0;
  private frame: number | null = null;
  private lastTime: number | null = null;
  private resizeTimer: ReturnType<typeof setTimeout> | null = null;
  private teardown: (() => void) | null = null;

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
    this.fit();
    this.resume();
  }

  private stop(): void {
    this.pause();
    this.canvas = null;
    this.ctx = null;
    this.flakes = [];
  }

  private resume(): void {
    if (!this.ctx || this.frame !== null || this.document.visibilityState === 'hidden') return;
    const view = this.document.defaultView;
    if (!view) return;
    this.lastTime = null;
    this.zone.runOutsideAngular(() => {
      this.frame = view.requestAnimationFrame(t => this.tick(t));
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

  /** Matches the canvas backing store to the viewport and the flake count to its size. */
  private fit(): void {
    const view = this.document.defaultView;
    if (!this.canvas || !this.ctx || !view) return;
    const width = view.innerWidth;
    const height = view.innerHeight;
    const dpr = Math.min(view.devicePixelRatio || 1, MAX_DPR);
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.width = width;
    this.height = height;

    const count = snowflakeCount(width, height);
    if (this.flakes.length > count) this.flakes.length = count;
    while (this.flakes.length < count) this.flakes.push(newFlake(width, height, true));
    for (const flake of this.flakes) {
      if (flake.x > width) flake.x = rand(0, width);
    }
  }

  private tick(time: number): void {
    this.frame = null;
    const ctx = this.ctx;
    const view = this.document.defaultView;
    if (!ctx || !view) return;
    const dt = this.lastTime === null ? 0 : Math.min(Math.max((time - this.lastTime) / 1000, 0), MAX_DT_S);
    this.lastTime = time;

    const {width, height} = this;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = FLAKE_FILL;
    ctx.strokeStyle = FLAKE_STROKE;
    ctx.lineWidth = FLAKE_STROKE_WIDTH;
    for (let i = 0; i < this.flakes.length; i++) {
      let flake = this.flakes[i];
      flake.y += flake.speed * dt;
      flake.phase += flake.freq * dt;
      if (flake.y - flake.r > height) {
        flake = newFlake(width, height, false);
        this.flakes[i] = flake;
      }
      ctx.globalAlpha = flake.alpha;
      ctx.beginPath();
      ctx.arc(flake.x + Math.sin(flake.phase) * flake.sway, flake.y, flake.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    this.frame = view.requestAnimationFrame(t => this.tick(t));
  }
}
