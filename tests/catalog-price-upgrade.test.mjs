import assert from "node:assert/strict";
import { upgradeCatalogPrices } from "../lib/upgradeCatalogPrices.ts";

const products = [
  { slug: "telegram-stars", name: "Telegram Stars", icon: "", offers: [
    { label: "50 Stars", priceRub: 20 }, { label: "1000 Stars", priceRub: 345 }
  ] },
  { slug: "netflix", name: "Netflix", icon: "", offers: [
    { type: "divider", title: "Plans" }, { label: "Basic", priceRub: 300, oldPriceRub: 310 }
  ] },
  { slug: "steam", name: "Steam", icon: "", offers: [{ label: "Manual", priceRub: 300 }] }
];
const [stars, netflix, steam] = upgradeCatalogPrices(products);
assert.deepEqual(stars.offers.map(offer => offer.priceRub), [23, 355]);
assert.equal(stars.offers[0].oldPriceRub, undefined);
assert.equal(netflix.offers[1].priceRub, 315);
assert.equal(netflix.offers[1].oldPriceRub, undefined);
assert.deepEqual(netflix.offers[0], products[1].offers[0]);
assert.deepEqual(steam, products[2]);
assert.equal(products[0].offers[0].priceRub, 20);
