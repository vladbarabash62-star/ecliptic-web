import type { Product } from "./products";

// Discounts are derived from the editable catalog prices.
const starsDiscounts: Record<number, number> = { 50: 2, 100: 2, 150: 2, 200: 5, 250: 5, 350: 5, 500: 10, 750: 10, 1000: 10 };
const premiumDiscounts: Record<number, number> = { 1: 5, 3: 5, 6: 5, 12: 10 };

export function applyTelegramPromotions(products: Product[]): Product[] {
  return products.map((product) => {
    const slug = product.baseSlug || product.slug;
    if (slug !== "telegram-stars" && slug !== "telegram-premium") return product;
    return {
      ...product,
      offers: product.offers.map((offer) => {
        if (offer.type === "divider" || offer.oldPriceRub !== undefined || offer.priceRub <= 0) return offer;
        const quantity = Number(offer.label.match(/\d+/)?.[0] || 0);
        const specified = slug === "telegram-stars" ? starsDiscounts[quantity] : premiumDiscounts[quantity];
        const discount = Math.min(10, offer.priceRub, specified ?? Math.round(offer.priceRub * 0.1));
        if (discount <= 0) return offer;
        return { ...offer, oldPriceRub: offer.priceRub, priceRub: Math.round((offer.priceRub - discount) * 100) / 100 };
      }),
    };
  });
}
