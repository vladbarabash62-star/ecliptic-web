import type { Product } from "./products";
import prices from "./catalogDiscountPrices.json" with { type: "json" };

export const CATALOG_DISCOUNT_REVISION = 1;

const discounts = new Map(prices.map((entry) => [
  JSON.stringify([entry.slug, entry.label]), entry,
]));

export function applyCatalogDiscounts(products: Product[], revision?: number): Product[] {
  if (revision === CATALOG_DISCOUNT_REVISION) return products;
  return products.map((product) => ({
    ...product,
    offers: product.offers.map((offer) => {
      if (offer.type === "divider") return offer;
      const discount = discounts.get(JSON.stringify([product.slug, offer.label]));
      // Preserve any intervening administrator edit.
      if (!discount || offer.priceRub !== discount.previous || discount.price >= offer.priceRub) return offer;
      return { ...offer, priceRub: discount.price, oldPriceRub: offer.priceRub };
    }),
  }));
}
