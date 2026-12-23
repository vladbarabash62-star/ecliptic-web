import assert from "node:assert/strict";
import { applyTelegramDiscounts, TELEGRAM_DISCOUNT_REVISION } from "../lib/telegramDiscounts.ts";

const products = [
  { slug: "telegram-stars", offers: [{ label: "50 Telegram Stars", priceRub: 20 }, { label: "100 Telegram Stars", priceRub: 40 }] },
  { slug: "telegram-premium", offers: [{ label: "1 месяц (со входом)", priceRub: 95 }] },
  { slug: "spotify-premium", offers: [{ label: "Premium Individual 1 месяц", priceRub: 75, oldPriceRub: 80 }] },
];
const discounted = applyTelegramDiscounts(products);
assert.deepEqual(discounted[0].offers.map(o => [o.priceRub, o.oldPriceRub]), [[19, 20], [38, 40]]);
assert.deepEqual(discounted[1].offers[0], { label: "1 месяц (со входом)", priceRub: 90, oldPriceRub: 95 });
assert.deepEqual(discounted[2], products[2]);
assert.deepEqual(applyTelegramDiscounts(discounted, TELEGRAM_DISCOUNT_REVISION), discounted);
assert.equal(applyTelegramDiscounts([{ slug: "telegram-stars", offers: [{ label: "50 Telegram Stars", priceRub: 22 }] }])[0].offers[0].priceRub, 22);
assert.equal(products[0].offers[0].priceRub, 20);
