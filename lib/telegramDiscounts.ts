import type { Product } from "./products";

export const TELEGRAM_DISCOUNT_REVISION = 1;

const prices = new Map<string, [number, number]>([
  ["telegram-stars|50 Telegram Stars", [20, 19]],
  ["telegram-stars|100 Telegram Stars", [40, 38]],
  ["telegram-stars|150 Telegram Stars", [60, 55]],
  ["telegram-stars|200 Telegram Stars", [75, 70]],
  ["telegram-stars|250 Telegram Stars", [95, 90]],
  ["telegram-stars|350 Telegram Stars", [130, 125]],
  ["telegram-stars|500 Telegram Stars", [175, 165]],
  ["telegram-stars|750 Telegram Stars", [260, 255]],
  ["telegram-stars|1000 Telegram Stars", [345, 335]],
  ["telegram-premium|1 месяц (со входом)", [95, 90]],
  ["telegram-premium|1 месяц (без входа)", [125, 120]],
  ["telegram-premium|3 месяца (без входа)", [230, 225]],
  ["telegram-premium|6 месяцев (без входа)", [320, 315]],
  ["telegram-premium|12 месяцев (без входа)", [540, 525]],
]);

export function applyTelegramDiscounts(products: Product[], revision?: number): Product[] {
  if (revision === TELEGRAM_DISCOUNT_REVISION) return products;
  return products.map((product) => {
    if (product.slug !== "telegram-stars" && product.slug !== "telegram-premium") return product;
    return {
      ...product,
      offers: product.offers.map((offer) => {
        if (offer.type === "divider") return offer;
        const price = prices.get(product.slug + "|" + offer.label);
        // Preserve intervening administrator price changes.
        if (!price || offer.priceRub !== price[0]) return offer;
        return { ...offer, priceRub: price[1], oldPriceRub: price[0] };
      }),
    };
  });
}
