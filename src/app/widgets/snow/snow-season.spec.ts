import {isSnowHiddenOnUrl, isSnowSeason, SNOW_UNTIL, snowflakeCount} from './snow-season';

describe('snow season (SR-382)', () => {
  it('the season ends on 9 January 2027 00:00 local time', () => {
    expect(SNOW_UNTIL.getTime()).toBe(new Date(2027, 0, 9, 0, 0, 0, 0).getTime());
  });

  it('Christmas Eve 2026 is in season', () => {
    expect(isSnowSeason(new Date(2026, 11, 24, 12, 0))).toBeTrue();
  });

  it('8 January 2027 23:59 is still in season', () => {
    expect(isSnowSeason(new Date(2027, 0, 8, 23, 59, 59))).toBeTrue();
  });

  it('9 January 2027 00:00 is out of season', () => {
    expect(isSnowSeason(new Date(2027, 0, 9, 0, 0, 0))).toBeFalse();
  });

  it('15 February 2027 is out of season', () => {
    expect(isSnowSeason(new Date(2027, 1, 15))).toBeFalse();
  });
});

describe('snow hidden on URL (SR-382)', () => {
  it('hidden on checkout with the language prefix', () => {
    expect(isSnowHiddenOnUrl('/ro/checkout')).toBeTrue();
    expect(isSnowHiddenOnUrl('/ru/checkout')).toBeTrue();
  });

  it('hidden on checkout without the language prefix', () => {
    expect(isSnowHiddenOnUrl('/checkout')).toBeTrue();
  });

  it('query and fragment are ignored', () => {
    expect(isSnowHiddenOnUrl('/ro/checkout?step=payment')).toBeTrue();
    expect(isSnowHiddenOnUrl('/ru/checkout#summary')).toBeTrue();
    expect(isSnowHiddenOnUrl('/ro/catalog?q=checkout')).toBeFalse();
  });

  it('shown on the home page, catalog and product pages', () => {
    expect(isSnowHiddenOnUrl('/')).toBeFalse();
    expect(isSnowHiddenOnUrl('')).toBeFalse();
    expect(isSnowHiddenOnUrl('/ro')).toBeFalse();
    expect(isSnowHiddenOnUrl('/ru/products/victorias-secret')).toBeFalse();
    expect(isSnowHiddenOnUrl('/ro/product/123/body-mist')).toBeFalse();
    expect(isSnowHiddenOnUrl('/ru/cabinet')).toBeFalse();
  });
});

describe('snowflake count (SR-382)', () => {
  it('a phone gets fewer flakes than a desktop', () => {
    const phone = snowflakeCount(375, 812);
    const desktop = snowflakeCount(1440, 900);
    expect(phone).toBeLessThan(desktop);
    expect(phone).toBeGreaterThanOrEqual(36);
    expect(phone).toBeLessThanOrEqual(48);
    expect(desktop).toBeGreaterThanOrEqual(70);
    expect(desktop).toBeLessThanOrEqual(110);
  });

  it('never more than ~50 on a phone and ~120 on a desktop', () => {
    expect(snowflakeCount(767, 4000)).toBeLessThanOrEqual(50);
    expect(snowflakeCount(7680, 4320)).toBeLessThanOrEqual(120);
  });

  it('a huge screen is capped, a broken size falls back to the minimum', () => {
    expect(snowflakeCount(5120, 2880)).toBe(110);
    expect(snowflakeCount(0, 0)).toBe(36);
    expect(snowflakeCount(Number.NaN, 800)).toBe(36);
  });
});
