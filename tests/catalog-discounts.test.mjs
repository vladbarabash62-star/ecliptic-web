import assert from "node:assert/strict";
import { applyCatalogDiscounts, CATALOG_DISCOUNT_REVISION } from "../lib/catalogDiscounts.ts";

const products = [
  { slug: "netflix", name: "Netflix", offers: [{ label: "Базовый", priceRub: 230 }, { label: "Стандартный", priceRub: 270 }] },
  { slug: "telegram-stars", name: "Stars", offers: [{ label: "50 Telegram Stars", priceRub: 20 }] }
];
const result = applyCatalogDiscounts(products);
assert.equal(result[0].offers[0].priceRub, 215);
assert.equal(result[0].offers[0].oldPriceRub, 230);
assert.equal(result[0].offers[1].priceRub, 255);
assert.deepEqual(result[1], products[1]);
assert.deepEqual(applyCatalogDiscounts(result, CATALOG_DISCOUNT_REVISION), result);
assert.equal(applyCatalogDiscounts([{ ...products[0], offers: [{ label: "Базовый", priceRub: 240 }] }])[0].offers[0].priceRub, 240);
assert.equal(products[0].offers[0].priceRub, 230);
