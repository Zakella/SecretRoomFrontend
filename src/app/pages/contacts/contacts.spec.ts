import {PLATFORM_ID, signal} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {MetaService} from '../../@core/services/meta.service';
import {Language} from '../../@core/services/language';
import {provideTransloco} from '@ngneat/transloco';
import {Contacts} from './contacts';
import {ChatAsk} from '../../widgets/chat/chat-ask';

// The template embeds a Google Maps iframe, so the class is tested without rendering.
describe('Contacts', () => {
  let contacts: Contacts;
  let metaService: jasmine.SpyObj<MetaService>;

  beforeEach(() => {
    metaService = jasmine.createSpyObj<MetaService>('MetaService', [
      'updateTitle', 'updateDescription', 'updateKeywords', 'updateImage', 'setJsonLd',
    ]);

    TestBed.configureTestingModule({
      providers: [
        provideTransloco({config: {availableLangs: ['ro'], defaultLang: 'ro', prodMode: true}}),
        {provide: MetaService, useValue: metaService},
        {provide: Language, useValue: {currentLanguage: signal('ro')}},
        // Server platform: the lightbox must not touch document.body in tests.
        {provide: PLATFORM_ID, useValue: 'server'},
      ],
    });

    contacts = TestBed.runInInjectionContext(() => new Contacts());
  });

  describe('stores', () => {
    it('should list four stores in order', () => {
      expect(contacts.stores.map(s => s.id)).toEqual([1, 2, 3, 4]);
    });

    it('should show per-store work hours (SR-350)', () => {
      expect(contacts.stores.map(s => s.workTime)).toEqual([
        '10:00 - 21:00', // Atrium
        '09:00 - 20:00', // Eminescu
        '10:00 - 21:00', // Secret Angel
        '10:00 - 22:00', // Braus Mall
      ]);
    });

    it('should keep Atrium unchanged', () => {
      const atrium = contacts.stores[0];
      expect(atrium.name).toBe('Secret Room');
      expect(atrium.location).toBe('Atrium, et. 1 , but. 1029, str. Albişoara 4, Chișinău, Moldova');
      expect(atrium.latitude).toBe(47.015438488623985);
      expect(atrium.longitude).toBe(28.856022676715895);
      expect(atrium.layout).toBeUndefined();
      expect(atrium.brands).toBeUndefined();
      expect(atrium.photos).toEqual([{
        desktop: '/stores/atrium/atrium-collage-desktop.jpg',
        desktopWebp: '/stores/atrium/atrium-collage-desktop.webp',
        mobile: '/stores/atrium/atrium-collage-mobile.jpg',
        mobileWebp: '/stores/atrium/atrium-collage-mobile.webp',
        landscape: true,
      }]);
    });

    it('should keep Eminescu 56 unchanged', () => {
      const eminescu = contacts.stores[1];
      expect(eminescu.name).toBe('Secret Room');
      expect(eminescu.location).toBe('str. Eminescu 56, Chișinău, Moldova');
      expect(eminescu.latitude).toBe(47.0211404);
      expect(eminescu.longitude).toBe(28.8360804);
      expect(eminescu.layout).toBeUndefined();
      expect(eminescu.brands).toBeUndefined();
      expect(eminescu.photos).toEqual([{desktop: '/stores/eminescu/1.jpeg'}]);
    });

    it('should place Secret Angel on the second floor of Atrium at the Atrium map point', () => {
      const [atrium, , angel] = contacts.stores;
      expect(angel.location).toBe('Atrium, et. 2, but. 2018, str. Albişoara 4, Chișinău, Moldova');
      expect(angel.latitude).toBe(atrium.latitude);
      expect(angel.longitude).toBe(atrium.longitude);
    });

    it('should describe Secret Angel as a collage card with four photos', () => {
      const angel = contacts.stores[2];
      expect(angel.name).toBe('Secret Angel');
      expect(angel.layout).toBe('collage');
      expect(angel.photos.length).toBe(4);
      // The entrance shot with the shop sign opens the collage and the lightbox.
      expect(angel.photos[0].desktop).toBe('/stores/secret-angel/3-entrance-desktop.jpg');
      for (const photo of angel.photos) {
        expect(photo.desktop).toMatch(/^\/stores\/secret-angel\/.+-desktop\.jpg$/);
        expect(photo.desktopWebp).toMatch(/^\/stores\/secret-angel\/.+-desktop\.webp$/);
        expect(photo.mobile).toMatch(/^\/stores\/secret-angel\/.+-mobile\.jpg$/);
        expect(photo.mobileWebp).toMatch(/^\/stores\/secret-angel\/.+-mobile\.webp$/);
      }
    });

    it('should list the five Secret Angel brands with translation keys', () => {
      const brands = contacts.stores[2].brands ?? [];
      expect(brands.map(b => b.name)).toEqual([
        'Bath & Body Works', 'KIKO Milano', 'Nayomi', 'Ann Summers', 'PINK',
      ]);
      for (const brand of brands) {
        expect(brand.descriptionKey).toMatch(/^storeBrands\.\w+$/);
      }
    });
  });

  describe('Braus Mall (SR-350)', () => {
    it('should describe the fourth store without a store hold code', () => {
      const braus = contacts.stores[3];
      expect(braus.name).toBe('Secret Room');
      expect(braus.location).toBe('Braus Mall, bd. Mircea cel Bătrân 13/3, Ciocana, Chișinău, Moldova');
      expect(braus.workTime).toBe('10:00 - 22:00');
      expect(braus.contact).toBe('060099775');
      expect(braus.latitude).toBe(47.047103);
      expect(braus.longitude).toBe(28.889698);
      expect(braus.layout).toBeUndefined();
      expect(braus.code).toBeUndefined();
    });

    it('should show Victoria\'s Secret, Bath & Body Works and PINK', () => {
      expect(contacts.stores[3].brands).toEqual([
        {name: 'Victoria\'s Secret', descriptionKey: 'storeBrands.victoriasSecret'},
        {name: 'Bath & Body Works', descriptionKey: 'storeBrands.bathAndBody'},
        {name: 'PINK', descriptionKey: 'storeBrands.pink'},
      ]);
    });

    it('should have one landscape collage photo that opens in the lightbox', () => {
      const photos = contacts.stores[3].photos;
      expect(photos).toEqual([{
        desktop: '/stores/braus/braus-collage-desktop.jpg',
        desktopWebp: '/stores/braus/braus-collage-desktop.webp',
        mobile: '/stores/braus/braus-collage-mobile.jpg',
        mobileWebp: '/stores/braus/braus-collage-mobile.webp',
        landscape: true,
      }]);
      contacts.openLightbox(photos, 0);
      expect(contacts.isLightboxOpen()).toBeTrue();
      expect(contacts.activePhotos()).toEqual(photos);
    });
  });

  describe('ngOnInit', () => {
    it('should emit one LocalBusiness JSON-LD per store', () => {
      contacts.ngOnInit();

      const calls = metaService.setJsonLd.calls.allArgs();
      expect(calls.map(([, id]) => id)).toEqual([
        'local-business-1', 'local-business-2', 'local-business-3', 'local-business-4',
      ]);
      for (const [data] of calls) {
        expect((data as Record<string, unknown>)['@type']).toBe('LocalBusiness');
      }
    });

    it('should give Secret Angel its own name and a clean street address', () => {
      contacts.ngOnInit();

      const [data] = metaService.setJsonLd.calls.allArgs()
        .find(([, id]) => id === 'local-business-3')!;
      const jsonLd = data as {name: string, address: {streetAddress: string}};
      expect(jsonLd.name).toBe('Secret Angel');
      expect(jsonLd.address.streetAddress.trim()).not.toBe('');
      expect(jsonLd.address.streetAddress).not.toContain(',');
    });
  });

  describe('lightbox', () => {
    beforeEach(() => {
      contacts.openLightbox(contacts.stores[2].photos, 0);
    });

    it('should open on the requested photo', () => {
      expect(contacts.isLightboxOpen()).toBeTrue();
      expect(contacts.activePhotos().length).toBe(4);
      expect(contacts.activeIndex()).toBe(0);
    });

    it('should cycle forward through all four photos', () => {
      const seen = [contacts.activeIndex()];
      for (let i = 0; i < 4; i++) {
        contacts.nextPhoto();
        seen.push(contacts.activeIndex());
      }
      expect(seen).toEqual([0, 1, 2, 3, 0]);
    });

    it('should cycle backward from the first photo to the last', () => {
      contacts.prevPhoto();
      expect(contacts.activeIndex()).toBe(3);
      contacts.prevPhoto();
      expect(contacts.activeIndex()).toBe(2);
    });

    it('should follow arrow keys and close on Escape', () => {
      contacts.onKeydown(new KeyboardEvent('keydown', {key: 'ArrowLeft'}));
      expect(contacts.activeIndex()).toBe(3);
      contacts.onKeydown(new KeyboardEvent('keydown', {key: 'ArrowRight'}));
      expect(contacts.activeIndex()).toBe(0);
      contacts.onKeydown(new KeyboardEvent('keydown', {key: 'Escape'}));
      expect(contacts.isLightboxOpen()).toBeFalse();
    });
  });

  // SR-238: the page itself is rendered without stores (no map iframes) to check the chat block under the hero.
  describe('«Написать в чат» (SR-238)', () => {
    let fixture: ComponentFixture<Contacts>;
    const el = () => fixture.nativeElement as HTMLElement;
    const button = () => el().querySelector<HTMLButtonElement>('app-open-chat button');

    beforeEach(() => {
      fixture = TestBed.createComponent(Contacts);
      fixture.componentInstance.stores = [];
      fixture.detectChanges();
    });

    it('button sits right under the hero, before the store list; click asks the chat to open', () => {
      const hero = el().querySelector('.store-hero')!;
      const block = el().querySelector('app-open-chat')!;
      expect(button()).not.toBeNull();
      expect(button()!.type).toBe('button');
      expect(hero.nextElementSibling).toBe(block);
      expect(block.nextElementSibling!.classList).toContain('store-list');
      const open = spyOn(TestBed.inject(ChatAsk), 'open').and.callThrough();
      button()!.click();
      expect(open).toHaveBeenCalledTimes(1);
    });

    it('chat switched off: no button', () => {
      TestBed.inject(ChatAsk).disable();
      fixture.detectChanges();
      expect(button()).toBeNull();
    });
  });
});
