import {HOLD_STORES, STORES, storeByCode} from './stores';

describe('stores data', () => {
  it('should keep the three store hold stores in their original order', () => {
    expect(HOLD_STORES.map(s => s.code)).toEqual(['atrium', 'eminescu', 'secret-angel']);
  });

  it('should list Braus Mall in STORES but not in HOLD_STORES', () => {
    expect(STORES.length).toBe(4);
    expect(STORES[3].id).toBe(4);
    expect(HOLD_STORES.some(s => s.id === 4)).toBeFalse();
  });

  it('should not find Braus by code', () => {
    expect(storeByCode('braus')).toBeUndefined();
    expect(storeByCode(undefined)).toBeUndefined();
    expect(storeByCode('atrium')?.id).toBe(1);
  });
});
