import type { Metadata } from "next";
import { products, type Product, type ProductOffer } from "./products";

export const SITE_URL = "https://www.ecliptic.website";
export const SITE_NAME = "Ecliptic Store";
export const SITE_IMAGE = `${SITE_URL}/ecliptic-link-icon-v5.png`;
export const SITE_LOGO = `${SITE_URL}/google-favicon.png`;
export const SITE_DESCRIPTION =
  "Ecliptic Store — онлайн-магазин игровых пополнений, цифровых товаров и подписок в ПМР, Тирасполе и Приднестровье. Steam, Standoff 2, Mobile Legends, Brawl Stars, Telegram Premium и Stars.";
export const SITE_TITLE =
  "Ecliptic Store PMR — донат и цифровые товары в Приднестровье";
const seoBrandKeywords = [
  "Ecliptic Store PMR",
  "Ecliptic Store Tiraspol",
  "Эклиптик Стор ПМР",
];

export function productOffers(product: Product) {
  return product.offers.filter((offer): offer is ProductOffer => offer.type !== "divider");
}

export function productHasPricedOffers(product: Product) {
  return productOffers(product).some((offer) => Number.isFinite(offer.priceRub) && offer.priceRub > 0);
}

export function productShouldBeIndexed(product: Product) {
  // Current catalog pages remain valid landing pages even while offers are being
  // configured. Retired routes are removed from the catalog and handled by redirects.
  return Boolean(product.slug);
}

function productOfferLabels(product: Product) {
  return productOffers(product)
    .map((offer) => offer.label)
    .slice(0, 8)
    .join(", ");
}

export function buildProductDescription(product: Product) {
  const labels = productOfferLabels(product);
  const suffix = labels ? ` Доступные варианты: ${labels}.` : "";

  return `${product.name} в Ecliptic Store: купить, оформить или пополнить онлайн в Приднестровье, Тирасполе и ПМР. Цифровые товары, подписки и игровые услуги.${suffix}`.slice(
    0,
    260
  );
}

export function buildStoreJsonLd() {
  return [
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: SITE_NAME,
      alternateName: seoBrandKeywords,
      url: SITE_URL,
      inLanguage: "ru",
      description: SITE_DESCRIPTION,
      publisher: {
        "@type": "Organization",
        "@id": `${SITE_URL}/#organization`,
        name: SITE_NAME,
        url: SITE_URL,
        logo: SITE_LOGO,
      },
      potentialAction: {
        "@type": "SearchAction",
        target: `${SITE_URL}/?q={search_term_string}`,
        "query-input": "required name=search_term_string",
      },
    },
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      alternateName: seoBrandKeywords,
      url: SITE_URL,
      description: SITE_DESCRIPTION,
      logo: SITE_LOGO,
      image: SITE_IMAGE,
      hasMerchantReturnPolicy: {
        "@type": "MerchantReturnPolicy",
        applicableCountry: "MD",
        merchantReturnDays: 0,
        returnPolicyCategory: "https://schema.org/MerchantReturnNotPermitted",
      },
      sameAs: [
        "https://t.me/Ecliptic_Store",
        "https://t.me/Ecliptic_Store_PMR",
        "https://t.me/Ecliptic_Store_Reviews",
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "Store",
      "@id": `${SITE_URL}/#store`,
      name: SITE_NAME,
      alternateName: seoBrandKeywords,
      url: SITE_URL,
      logo: SITE_LOGO,
      image: SITE_IMAGE,
      description: SITE_DESCRIPTION,
      hasMerchantReturnPolicy: {
        "@type": "MerchantReturnPolicy",
        applicableCountry: "MD",
        merchantReturnDays: 0,
        returnPolicyCategory: "https://schema.org/MerchantReturnNotPermitted",
      },
      areaServed: ["Приднестровье", "ПМР", "Тирасполь", "Бендеры"],
      sameAs: [
        "https://t.me/Ecliptic_Store",
        "https://t.me/Ecliptic_Store_PMR",
        "https://t.me/Ecliptic_Store_Reviews",
      ],
    },
  ];
}

export function buildProductJsonLd(product: Product) {
  const pricedOffers = productOffers(product).filter((offer) => Number.isFinite(offer.priceRub) && offer.priceRub > 0);
  const productUrl = `${SITE_URL}/products/${product.slug}`;

  if (pricedOffers.length === 0) return null;

  const merchantReturnPolicy = {
    "@type": "MerchantReturnPolicy",
    applicableCountry: "MD",
    merchantReturnDays: 0,
    returnPolicyCategory: "https://schema.org/MerchantReturnNotPermitted",
  };

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": `${productUrl}#product`,
    name: product.name,
    url: productUrl,
    mainEntityOfPage: productUrl,
    image: [SITE_LOGO, SITE_IMAGE],
    description: buildProductDescription(product),
    sku: product.slug,
    brand: {
      "@type": "Brand",
      name: SITE_NAME,
    },
    hasMerchantReturnPolicy: merchantReturnPolicy,
    offers: pricedOffers.map((offer) => ({
            "@type": "Offer",
            url: productUrl,
            image: SITE_IMAGE,
            priceCurrency: "RUB",
            price: String(offer.priceRub),
            priceSpecification: {
              "@type": "PriceSpecification",
              price: String(offer.priceRub),
              priceCurrency: "RUB",
            },
            name: offer.label,
            availability: "https://schema.org/InStock",
            itemCondition: "https://schema.org/NewCondition",
            hasMerchantReturnPolicy: merchantReturnPolicy,
            seller: {
              "@type": "Organization",
              name: SITE_NAME,
              url: SITE_URL,
            },
          })),
  };
}

export function stringifyJsonLd(value: unknown) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

export function buildProductMetadata(product: Product): Metadata {
  const title = `${product.name} в ПМР`;
  const description = buildProductDescription(product);
  const url = `${SITE_URL}/products/${product.slug}`;

  return {
    title,
    description,
    alternates: {
      canonical: url,
    },
    openGraph: {
      title: `${SITE_NAME} — ${title}`,
      description,
      url,
      siteName: SITE_NAME,
      locale: "ru_RU",
      type: "website",
      images: [
        {
          url: SITE_IMAGE,
          alt: product.name,
          width: 640,
          height: 640,
          type: "image/png",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [SITE_IMAGE],
    },
    robots: {
      index: productShouldBeIndexed(product),
      follow: true,
    },
  };
}
