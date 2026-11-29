import { Injectable, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { Router, NavigationEnd, NavigationStart, NavigationCancel, NavigationError, NavigationSkipped } from '@angular/router';
import { filter, take } from 'rxjs/operators';
import { DOCUMENT } from '@angular/common';
import { environment } from '../../../environments/environment';
import { isProductOutOfStock } from '../../shared/utils/product-stock';
import { catalogPageQuery, parseCatalogPage } from './catalog-page';

@Injectable({
  providedIn: 'root'
})
export class MetaService {
  private meta = inject(Meta);
  private title = inject(Title);
  private router = inject(Router);
  private document = inject(DOCUMENT);
  private readonly siteUrl = environment.frontend;
  private alternateOverride = false;
  /** SR-181: canonical распроданной карточки модели — на карточку модели в наличии. Живёт до следующей навигации. */
  private canonicalOverride: string | null = null;

  constructor() {
    this.router.events.pipe(
      filter(event => event instanceof NavigationStart)
    ).subscribe(() => {
      this.canonicalOverride = null;
    });
    this.router.events.pipe(
      filter(event => event instanceof NavigationEnd)
    ).subscribe(() => {
      this.updateCanonicalUrl();
      this.autoUpdateAlternateTags();
      this.updateOpenGraphLocaleAndType();
    });
  }

  /** Build full absolute URL from router path (works in SSR and browser) */
  private getFullUrl(): string {
    const path = this.router.url.split('?')[0].split('#')[0];
    return `${this.siteUrl}${path}${this.catalogPageQuery()}`;
  }

  /**
   * SR-103: '?page=N' of a paginated catalog listing (N >= 2) — part of its self-canonical and hreflang;
   * '' for page 1, junk values and every non-catalog page (other query params never reach canonical).
   */
  private catalogPageQuery(): string {
    const [path, query = ''] = this.router.url.split('#')[0].split('?');
    if (!/^\/(ro|ru)\/catalog\//.test(path)) return '';
    return catalogPageQuery(parseCatalogPage(new URLSearchParams(query).get('page')) ?? 1);
  }

  /** SR-103: <link rel="prev|next"> of a paginated listing (site-relative paths); null removes the link. */
  setPaginationLinks(prevPath: string | null, nextPath: string | null) {
    const head = this.document.getElementsByTagName('head')[0];
    for (const [rel, path] of [['prev', prevPath], ['next', nextPath]] as const) {
      let link = this.document.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement | null;
      if (!path) {
        link?.remove();
        continue;
      }
      if (!link) {
        link = this.document.createElement('link');
        link.setAttribute('rel', rel);
        head.appendChild(link);
      }
      link.setAttribute('href', `${this.siteUrl}${path}`);
    }
  }

  updateTitle(title: string) {
    this.title.setTitle(title);
    this.meta.updateTag({ property: 'og:title', content: title });
    this.meta.updateTag({ name: 'twitter:title', content: title });
  }

  updateDescription(description: string) {
    this.meta.updateTag({ name: 'description', content: description });
    this.meta.updateTag({ property: 'og:description', content: description });
    this.meta.updateTag({ name: 'twitter:description', content: description });
  }

  updateKeywords(keywords: string) {
    this.meta.updateTag({ name: 'keywords', content: keywords });
  }

  updateImage(imageUrl: string, width: number = 1200, height: number = 630) {
    this.meta.updateTag({ property: 'og:image', content: imageUrl });
    this.meta.updateTag({ property: 'og:image:width', content: String(width) });
    this.meta.updateTag({ property: 'og:image:height', content: String(height) });
    this.meta.updateTag({ name: 'twitter:image', content: imageUrl });
  }

  updateUrl(url: string) {
    this.meta.updateTag({ property: 'og:url', content: url });
  }

  updateCanonicalUrl() {
    const url = this.canonicalOverride ?? this.getFullUrl();
    const head = this.document.getElementsByTagName('head')[0];
    let link = this.document.querySelector('link[rel="canonical"]') as HTMLLinkElement;
    if (!link) {
      link = this.document.createElement('link');
      link.setAttribute('rel', 'canonical');
      head.appendChild(link);
    }
    link.setAttribute('href', url);
    this.updateUrl(url);
  }

  updateAlternateTags(roUrl: string, ruUrl: string) {
    const head = this.document.getElementsByTagName('head')[0];

    // Remove existing alternate tags
    const existing = this.document.querySelectorAll('link[rel="alternate"]');
    existing.forEach(el => el.remove());

    const linkRo = this.document.createElement('link');
    linkRo.setAttribute('rel', 'alternate');
    linkRo.setAttribute('hreflang', 'ro');
    linkRo.setAttribute('href', roUrl);
    head.appendChild(linkRo);

    const linkRu = this.document.createElement('link');
    linkRu.setAttribute('rel', 'alternate');
    linkRu.setAttribute('hreflang', 'ru');
    linkRu.setAttribute('href', ruUrl);
    head.appendChild(linkRu);

    const linkDefault = this.document.createElement('link');
    linkDefault.setAttribute('rel', 'alternate');
    linkDefault.setAttribute('hreflang', 'x-default');
    linkDefault.setAttribute('href', roUrl);
    head.appendChild(linkDefault);
  }

  /**
   * Снимает ВСЕ link[rel=canonical] и link[rel=alternate][hreflang] — для страниц «не найдено»
   * и временного сбоя (404/503): каноникал и альтернативы у несуществующего адреса сбивают краулер.
   * Снимается и шаблонный canonical из index.html.
   *
   * Если вызвано посреди навигации (конструктор страницы, резолвер), MetaService ещё поставит
   * теги в своём обработчике NavigationEnd — поэтому снимаем ещё раз сразу после него
   * (подписка MetaService сделана в конструкторе, раньше этой, и отрабатывает первой).
   */
  removeCanonicalAndAlternates() {
    const remove = () => this.document
      .querySelectorAll('link[rel="canonical"], link[rel="alternate"][hreflang], link[rel="prev"], link[rel="next"]')
      .forEach(el => el.remove());
    remove();

    if (this.router.currentNavigation()) {
      this.router.events.pipe(
        filter(e => e instanceof NavigationEnd || e instanceof NavigationCancel
          || e instanceof NavigationError || e instanceof NavigationSkipped),
        take(1)
      ).subscribe(e => {
        if (e instanceof NavigationEnd) remove();
      });
    }
  }

  setAlternateOverride(roUrl: string, ruUrl: string) {
    this.alternateOverride = true;
    this.updateAlternateTags(roUrl, ruUrl);
  }

  clearAlternateOverride() {
    this.alternateOverride = false;
  }

  /**
   * og:locale и og:type выводим из URL — единственный источник правды и на SSR, и в SPA.
   * До этого оба тега были захардкожены в index.html: русские страницы отдавались как ro_MD,
   * а карточка товара — как website.
   *
   * ru_MD, а не ru_RU: обе локали сайта указывают на один рынок — Молдову; ru_RU увёл бы
   * русскую версию в российский регион, хотя и товары, и доставка, и цены здесь молдавские.
   */
  private updateOpenGraphLocaleAndType() {
    const segments = this.router.url.split('?')[0].split('#')[0].split('/');
    const lang = segments[1] === 'ru' ? 'ru' : 'ro';
    const locales: Record<string, string> = { ro: 'ro_MD', ru: 'ru_MD' };

    this.meta.updateTag({ property: 'og:locale', content: locales[lang] });
    this.meta.updateTag({ property: 'og:locale:alternate', content: locales[lang === 'ro' ? 'ru' : 'ro'] });
    this.meta.updateTag({ property: 'og:type', content: segments[2] === 'product' ? 'product' : 'website' });
  }

  /** Auto-generate hreflang alternates from current URL by swapping the lang segment */
  private autoUpdateAlternateTags() {
    if (this.alternateOverride) return;
    const path = this.router.url.split('?')[0].split('#')[0];
    const segments = path.split('/');
    // URL structure: /:lang/... (segments[0] is empty, segments[1] is lang)
    if (segments.length >= 2 && (segments[1] === 'ro' || segments[1] === 'ru')) {
      const pathWithoutLang = segments.slice(2).join('/');
      const suffix = pathWithoutLang ? `/${pathWithoutLang}` : '';
      const pageQuery = this.catalogPageQuery();
      const roUrl = `${this.siteUrl}/ro${suffix}${pageQuery}`;
      const ruUrl = `${this.siteUrl}/ru${suffix}${pageQuery}`;
      this.updateAlternateTags(roUrl, ruUrl);
    }
  }

  setProductMeta(product: any, lang: string = 'ro', slugifyService?: any, rating?: { value: number, count: number }) {
    const name = lang === 'ru' ? (product.nameRu || product.name) : (product.nameRo || product.name);
    const description = lang === 'ru' ? (product.descriptionRu || product.description) : (product.descriptionRo || product.description);
    const brand = product.brandAlias || product.brand || 'Secret Room';

    // Strip HTML tags from description if present
    const cleanDescription = description ? description.replace(/<[^>]*>/g, '').substring(0, 160) : '';

    // Aggressive SEO Title
    // RO: Bare Vanilla Victoria's Secret - Preț Moldova | Secret Room
    // RU: Bare Vanilla Victoria's Secret - Цена Молдова | Secret Room
    let title: string;
    let metaDesc: string;

    if (lang === 'ro') {
      title = `${name} ${brand} - Preț Moldova | Secret Room`;
      metaDesc = `Cumpără ${name} de la ${brand} în Moldova. ${cleanDescription}. Livrare rapidă în Chișinău.`;
    } else {
      title = `${name} ${brand} - Цена Молдова | Secret Room`;
      metaDesc = `Купить ${name} от ${brand} в Молдове. ${cleanDescription}. Быстрая доставка по Кишиневу.`;
    }

    // SR-181: распроданная карточка модели при наличии соседа в наличии отдаёт canonical на него
    this.canonicalOverride = this.soldOutCanonical(product, lang, slugifyService);
    if (this.canonicalOverride) {
      this.updateCanonicalUrl();
    }

    this.updateTitle(title);
    this.updateDescription(metaDesc);
    this.updateImage(product.imageURL);
    this.updateKeywords(`${name}, ${brand}, moldova, chisinau, pret, цена, купить, cumpara`);

    // Add product specific meta tags
    this.meta.updateTag({ property: 'product:price:amount', content: product.price });
    this.meta.updateTag({ property: 'product:price:currency', content: 'MDL' });
    this.meta.updateTag({ property: 'product:brand', content: brand });

    // Generate Hreflang links if slugify service is provided
    if (slugifyService && product.id) {
      const slug = slugifyService.transform(product.name);
      const roUrl = `${this.siteUrl}/ro/product/${product.id}/${slug}`;
      const ruUrl = `${this.siteUrl}/ru/product/${product.id}/${slug}`;

      this.updateAlternateTags(roUrl, ruUrl);
    }

    const inStock = product.inStock !== false && (product.unitsInStock ?? 0) > 0;
    const availability = inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock';

    const productJsonLd: any = {
      "@context": "https://schema.org/",
      "@type": "Product",
      "name": name,
      "image": product.imageURL,
      "description": cleanDescription,
      "sku": product.sku || product.article || undefined,
      "brand": {
        "@type": "Brand",
        "name": brand
      },
      "offers": {
        "@type": "Offer",
        "url": this.getFullUrl(),
        "priceCurrency": "MDL",
        "price": product.price,
        "availability": availability,
        "itemCondition": "https://schema.org/NewCondition",
        "priceValidUntil": `${new Date().getFullYear()}-12-31`,
        "shippingDetails": {
          "@type": "OfferShippingDetails",
          "shippingDestination": { "@type": "DefinedRegion", "addressCountry": "MD" },
          "deliveryTime": {
            "@type": "ShippingDeliveryTime",
            "handlingTime": { "@type": "QuantitativeValue", "minValue": 0, "maxValue": 1, "unitCode": "DAY" },
            "transitTime": { "@type": "QuantitativeValue", "minValue": 1, "maxValue": 3, "unitCode": "DAY" }
          }
        },
        "hasMerchantReturnPolicy": {
          "@type": "MerchantReturnPolicy",
          "applicableCountry": "MD",
          "returnPolicyCategory": "https://schema.org/MerchantReturnFiniteReturnWindow",
          "merchantReturnDays": 14,
          "returnMethod": "https://schema.org/ReturnByMail"
        }
      }
    };

    if (rating && rating.count > 0) {
      productJsonLd["aggregateRating"] = {
        "@type": "AggregateRating",
        "ratingValue": rating.value,
        "reviewCount": rating.count
      };
    }

    this.setJsonLd(productJsonLd, 'product');
  }

  /**
   * SR-181: URL первой по порядку карточки модели в наличии для распроданной карточки.
   * Нет в наличии никого (или карточка в наличии) — null, canonical остаётся собственным.
   */
  private soldOutCanonical(product: any, lang: string, slugifyService?: any): string | null {
    if (!slugifyService || !isProductOutOfStock(product)) return null;
    const target = (product.siblings ?? []).find(
      (s: any) => s && s.inStock && !s.current && String(s.appId) !== String(product.id));
    if (!target) return null;
    const path = slugifyService.productUrl(lang, String(target.appId), target.name ?? '') as string[];
    // ['/', lang, 'product', id, slug] -> /lang/product/id/slug
    return `${this.siteUrl}/${path.slice(1).join('/')}`;
  }

  setBreadcrumbJsonLd(breadcrumbs: { label: string, url: string }[]) {
    if (!breadcrumbs.length) {
      this.removeJsonLd('breadcrumb');
      return;
    }

    const itemListElement = breadcrumbs.map((item, index) => ({
      "@type": "ListItem",
      "position": index + 1,
      "name": item.label,
      "item": `https://secretroom.md${item.url}`
    }));

    this.setJsonLd({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      "itemListElement": itemListElement
    }, 'breadcrumb');
  }

  setOrganizationJsonLd() {
    this.setJsonLd({
      "@context": "https://schema.org",
      "@type": "Organization",
      "name": "Secret Room",
      "url": "https://secretroom.md",
      "logo": "https://secretroom.md/assets/images/logo/secretroom.png",
      "sameAs": [
        "https://www.instagram.com/secretroom.md/",
        "https://www.facebook.com/secretroom.md"
      ],
      "contactPoint": {
        "@type": "ContactPoint",
        "telephone": "+37361029933",
        "contactType": "customer service",
        "areaServed": "MD",
        "availableLanguage": ["ro", "ru"]
      },
      "location": [
        {
          "@type": "Store",
          "name": "Secret Room - Atrium",
          "address": {
            "@type": "PostalAddress",
            "streetAddress": "Strada Albișoara 4, CC Atrium, et. 1, but. 1029",
            "addressLocality": "Chișinău",
            "addressCountry": "MD"
          }
        },
        {
          "@type": "Store",
          "name": "Secret Room - Eminescu",
          "address": {
            "@type": "PostalAddress",
            "streetAddress": "Strada Mihai Eminescu 56",
            "addressLocality": "Chișinău",
            "addressCountry": "MD"
          }
        },
        {
          "@type": "Store",
          "name": "Secret Angel",
          "address": {
            "@type": "PostalAddress",
            "streetAddress": "Strada Albișoara 4, CC Atrium, et. 2, but. 2018",
            "addressLocality": "Chișinău",
            "addressCountry": "MD"
          }
        },
        {
          "@type": "Store",
          "name": "Secret Room - Braus Mall",
          "address": {
            "@type": "PostalAddress",
            "streetAddress": "Bulevardul Mircea cel Bătrân 13/3, Braus Mall",
            "addressLocality": "Chișinău",
            "addressCountry": "MD"
          }
        }
      ]
    }, 'organization');
  }

  setWebSiteJsonLd() {
    this.setJsonLd({
      "@context": "https://schema.org",
      "@type": "WebSite",
      "name": "Secret Room",
      "url": "https://secretroom.md",
      "potentialAction": {
        "@type": "SearchAction",
        "target": "https://secretroom.md/ro/search/{search_term_string}",
        "query-input": "required name=search_term_string"
      }
    }, 'website');
  }

  setJsonLd(data: any, schemaId: string = 'default') {
    const selector = `script[type="application/ld+json"][data-schema="${schemaId}"]`;
    let script = this.document.querySelector(selector) as HTMLScriptElement;
    if (!script) {
      script = this.document.createElement('script');
      script.setAttribute('type', 'application/ld+json');
      script.setAttribute('data-schema', schemaId);
      this.document.head.appendChild(script);
    }
    // SR-246: SSR кладёт текст <script> в HTML как есть — `</script>` в названии товара закрыл бы тег.
    // \u003c/\u003e/\u0026 — валидный JSON, парсится в те же символы, структура и значения полей не меняются.
    script.textContent = JSON.stringify(data)
      .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
  }

  removeJsonLd(schemaId: string) {
    const script = this.document.querySelector(`script[type="application/ld+json"][data-schema="${schemaId}"]`);
    script?.remove();
  }

  clearJsonLd() {
    const scripts = this.document.querySelectorAll('script[type="application/ld+json"]');
    scripts.forEach(s => s.remove());
  }

  updateHtmlLang(lang: string) {
    this.document.documentElement.setAttribute('lang', lang);
  }
}
