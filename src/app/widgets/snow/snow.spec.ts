import {ComponentFixture, TestBed} from '@angular/core/testing';
import {Component, PLATFORM_ID} from '@angular/core';
import {provideRouter, Router} from '@angular/router';
import {Snow, SNOW_CLOCK} from './snow';

@Component({selector: 'app-snow-test-page', template: ''})
class TestPage {}

const IN_SEASON = new Date(2026, 11, 24, 18, 0);
const AFTER_SEASON = new Date(2027, 0, 9, 0, 0, 1);

describe('Snow widget (SR-382)', () => {
  let fixture: ComponentFixture<Snow>;
  let motionListener: ((event: MediaQueryListEvent) => void) | null;
  let raf: jasmine.Spy;
  let caf: jasmine.Spy;
  let matchMedia: jasmine.Spy;

  const canvas = () => (fixture.nativeElement as HTMLElement).querySelector<HTMLCanvasElement>('canvas.snow');

  async function render() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function setup(opts: {platform?: 'browser' | 'server'; now?: Date; reducedMotion?: boolean; url?: string} = {}) {
    motionListener = null;
    matchMedia = spyOn(window, 'matchMedia').and.callFake((query: string) => ({
      matches: query.includes('reduced-motion') && !!opts.reducedMotion,
      media: query,
      addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => motionListener = listener,
      removeEventListener: () => motionListener = null,
    }) as unknown as MediaQueryList);
    // the animation itself is not run in tests: only whether it is requested
    raf = spyOn(window, 'requestAnimationFrame').and.returnValue(42);
    caf = spyOn(window, 'cancelAnimationFrame');

    TestBed.configureTestingModule({
      imports: [Snow],
      providers: [
        provideRouter([{path: ':lang/checkout', component: TestPage}, {path: '**', component: TestPage}]),
        {provide: PLATFORM_ID, useValue: opts.platform ?? 'browser'},
        {provide: SNOW_CLOCK, useValue: () => opts.now ?? IN_SEASON},
      ],
    });
    if (opts.url) await TestBed.inject(Router).navigateByUrl(opts.url);
    fixture = TestBed.createComponent(Snow);
    await render();
  }

  it('in season, no reduced motion: the canvas is there and the animation starts', async () => {
    await setup();
    const el = canvas();
    expect(el).not.toBeNull();
    expect(el!.getAttribute('aria-hidden')).toBe('true');
    expect(raf).toHaveBeenCalled();
  });

  it('a frame draws on the canvas and requests the next one', async () => {
    await setup();
    const el = canvas()!;
    expect(el.width).toBeGreaterThan(0);
    expect(el.height).toBeGreaterThan(0);
    const frame = raf.calls.mostRecent().args[0] as FrameRequestCallback;
    raf.calls.reset();
    expect(() => {
      frame(1000);
      frame(1016);
    }).not.toThrow();
    expect(raf).toHaveBeenCalled();
  });

  it('a frame only blits pre-rendered sprites: no blur filter, no shadow, no new canvases', async () => {
    await setup();
    const ctx = canvas()!.getContext('2d')!;
    const frame = raf.calls.mostRecent().args[0] as FrameRequestCallback;
    const drawImage = spyOn(CanvasRenderingContext2D.prototype, 'drawImage').and.callThrough();
    const createElement = spyOn(document, 'createElement').and.callThrough();
    frame(1000);
    frame(1016);
    frame(1033);
    expect(drawImage).toHaveBeenCalled();
    expect(createElement).not.toHaveBeenCalled();
    expect(ctx.filter).toBe('none');
    expect(ctx.shadowBlur).toBe(0);
    expect(ctx.globalAlpha).toBe(1);
  });

  it('the canvas does not take clicks and sits below the chat and the header', async () => {
    await setup();
    const style = getComputedStyle(canvas()!);
    expect(style.position).toBe('fixed');
    expect(style.pointerEvents).toBe('none');
    expect(Number(style.zIndex)).toBeLessThan(990);
  });

  it('after the season (9 January 2027): no canvas', async () => {
    await setup({now: AFTER_SEASON});
    expect(canvas()).toBeNull();
    expect(raf).not.toHaveBeenCalled();
  });

  it('prefers-reduced-motion: no canvas', async () => {
    await setup({reducedMotion: true});
    expect(canvas()).toBeNull();
    expect(raf).not.toHaveBeenCalled();
  });

  it('reduced motion switched on while the snow falls: the snow goes out', async () => {
    await setup();
    expect(canvas()).not.toBeNull();
    expect(motionListener).not.toBeNull();
    motionListener!({matches: true} as MediaQueryListEvent);
    await render();
    expect(canvas()).toBeNull();
    expect(caf).toHaveBeenCalledWith(42);
  });

  it('opened on checkout: no canvas', async () => {
    await setup({url: '/ro/checkout?step=payment'});
    expect(canvas()).toBeNull();
  });

  it('navigating to checkout hides the snow, leaving it brings the snow back', async () => {
    await setup({url: '/ru/catalog'});
    expect(canvas()).not.toBeNull();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/ru/checkout');
    await render();
    expect(canvas()).toBeNull();
    await router.navigateByUrl('/ru');
    await render();
    expect(canvas()).not.toBeNull();
  });

  it('server render: no canvas, window APIs are not touched', async () => {
    await setup({platform: 'server'});
    expect(canvas()).toBeNull();
    expect(matchMedia).not.toHaveBeenCalled();
    expect(raf).not.toHaveBeenCalled();
  });

  it('destroy cancels the animation frame', async () => {
    await setup();
    fixture.destroy();
    expect(caf).toHaveBeenCalledWith(42);
  });
});
