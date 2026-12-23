import assert from "node:assert/strict";
import { applyCatalogPriceIncrease, increasedCatalogPrice, CATALOG_PRICE_REVISION } from "../lib/catalogPriceIncrease.ts";

for (const [oldPrice, newPrice] of [[30,35],[100,105],[101,111],[300,315],[500,525],[900,925]]) {
  assert.equal(increasedCatalogPrice(oldPrice), newPrice);
}
for (const value of [0,-1,NaN,Infinity]) assert.equal(increasedCatalogPrice(value), undefined);
const products = [
  { slug: "telegram-premium", name: "Premium", offers: [{ label: "Month", priceRub: 95 }] },
  { slug: "telegram-stars", name: "Stars", offers: [{ label: "50", priceRub: 20 }] },
  { slug: "netflix", name: "Netflix", offers: [{ type: "divider", title: "Plans" }, { label: "Basic", priceRub: 300 }] },
  { slug: "steam", name: "Steam", offers: [{ label: "1$", priceRub: 20 }] },
  { slug: "world-of-tanks", name: "Мир танков", offers: [{ type: "divider", title: "Золото" }, { label: "Gold", priceRub: 100 }, { type: "divider", title: "Премиум" }, { label: "7 дней", priceRub: 65 }] }
];
const updated = applyCatalogPriceIncrease(products);
assert.equal(updated[0].offers[0].priceRub, 95);
assert.equal(updated[1].offers[0].priceRub, 20);
assert.equal(updated[2].offers[1].priceRub, 315);
assert.equal(updated[3].offers[0].priceRub, 20);
assert.equal(updated[4].offers[1].priceRub, 100);
assert.equal(updated[4].offers[3].priceRub, 70);
assert.deepEqual(applyCatalogPriceIncrease(updated, CATALOG_PRICE_REVISION), updated);
assert.equal(products[2].offers[1].priceRub, 300);
