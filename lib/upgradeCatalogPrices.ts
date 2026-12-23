import type { Product } from "./products";
import { applyTelegramPromotions } from "./telegramPromotions.ts";
import { plannedCatalogPrice } from "./plannedCatalogPrice.ts";

// These products use their own order forms instead of the catalog offer list.
export function usesManualOrderForm(product: Pick<Product, "slug" | "name">) {
  const { slug } = product;
  const name = product.name.trim().toLowerCase();
  return ["steam", "epic-games-topup", "sbp-payment", "site-topups", "transfers",
    "ton", "boosty", "twitch", "minecraft", "grand-rp", "grand-mobile",
    "radmir-rp", "amazing-rp", "black-russia"].includes(slug) ||
    slug.startsWith("card-withdrawal") || name === "переводы" ||
    name.includes("вывод с карты") || /grand/i.test(product.name);
}

// Upgrade the old catalog once. The administrator receives the same prices
// as customers, and subsequent saves carry the revision marker.
export function upgradeCatalogPrices(products: Product[]): Product[] {
  const displayed = applyTelegramPromotions(products);
  return displayed.map((product, index) => {
    if (usesManualOrderForm(product)) return products[index];
    return {
      ...product,
      offers: product.offers.map((offer) => {
        if (offer.type === "divider") return offer;
        const priceRub = plannedCatalogPrice(offer.priceRub);
        if (priceRub === undefined) return offer;
        const { oldPriceRub: _oldPriceRub, ...rest } = offer;
        void _oldPriceRub;
        return { ...rest, priceRub };
      }),
    };
  });
}
