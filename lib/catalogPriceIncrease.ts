import type { Product } from "./products";

export const CATALOG_PRICE_REVISION = 1;

export function increasedCatalogPrice(price: number): number | undefined {
  if (!Number.isFinite(price) || price <= 0) return undefined;
  const increase = Math.min(25, Math.max(5, Math.ceil(price / 100) * 5));
  return Math.round((price + increase) * 100) / 100;
}

// Custom amount forms and manager-only products have no fixed list price.
function hasCustomPriceForm(product: Product) {
  const slug = product.baseSlug || product.slug;
  const name = product.name.trim().toLowerCase();
  return ["steam", "epic-games-topup", "sbp-payment", "site-topups", "transfers",
    "ton", "boosty", "twitch", "minecraft", "grand-rp", "grand-mobile",
    "radmir-rp", "amazing-rp", "black-russia", "tiktok"].includes(slug) ||
    slug.startsWith("card-withdrawal") || name === "переводы" ||
    name.includes("вывод с карты") || /grand/i.test(product.name);
}

export function applyCatalogPriceIncrease(products: Product[], revision?: number): Product[] {
  if (revision === CATALOG_PRICE_REVISION) return products;
  return products.map((product) => {
    const slug = product.baseSlug || product.slug;
    if (["telegram-premium", "telegram-stars"].includes(slug) || hasCustomPriceForm(product)) return product;
    let divider = "";
    return {
      ...product,
      offers: product.offers.map((offer) => {
        if (offer.type === "divider") {
          divider = offer.title.trim().toLowerCase();
          return offer;
        }
        if (slug === "world-of-tanks" && divider === "золото") return offer;
        const priceRub = increasedCatalogPrice(offer.priceRub);
        return priceRub === undefined ? offer : { ...offer, priceRub };
      }),
    };
  });
}
