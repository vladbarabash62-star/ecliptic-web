import type { Product } from "./products";

export const STEAM_PRICE_PER_DOLLAR = 21;
export const STEAM_ORIGINAL_PRICE_PER_DOLLAR = 22;

export function applySteamRate(products: Product[]): Product[] {
  return products.map((product) => {
    if ((product.baseSlug || product.slug) !== "steam") return product;
    return {
      ...product,
      offers: product.offers.map((offer) => {
        if (offer.type === "divider") return offer;
        const dollars = Number(offer.label.match(/(\d+(?:[.,]\d+)?)\s*\$/)?.[1]?.replace(",", "."));
        return Number.isFinite(dollars) && dollars > 0
          ? {
              ...offer,
              priceRub: Math.round(dollars * STEAM_PRICE_PER_DOLLAR * 100) / 100,
              oldPriceRub: Math.round(dollars * STEAM_ORIGINAL_PRICE_PER_DOLLAR * 100) / 100,
            }
          : offer;
      }),
    };
  });
}
