import assert from "node:assert/strict";
import { applyTelegramPromotions } from "../lib/telegramPromotions.ts";

const make = (slug, quantities, prices) => ({
  name: slug, slug, icon: "", offers: quantities.map((quantity, index) => ({ label: String(quantity), priceRub: prices[index] })),
});
const stars = make("telegram-stars", [50, 100, 150, 200, 250, 350, 500, 750, 1000], [20, 40, 60, 75, 95, 130, 175, 260, 345]);
const premium = make("telegram-premium", [1, 1, 3, 6, 12], [95, 125, 230, 320, 540]);
const other = make("other", [1], [100]);
const [s, p, unchanged] = applyTelegramPromotions([stars, premium, other]);
assert.deepEqual(s.offers.map(x => x.priceRub), [20, 38, 58, 70, 90, 125, 165, 250, 335]);
assert.deepEqual(p.offers.map(x => x.priceRub), [90, 120, 225, 315, 530]);
assert.equal(s.offers[0].oldPriceRub, undefined);
assert.equal(s.offers[1].oldPriceRub, 40);
assert.equal(stars.offers[1].priceRub, 40);
assert.equal(unchanged, other);
assert.deepEqual(applyTelegramPromotions([s, p]), [s, p]);
