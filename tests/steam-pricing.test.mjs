import assert from "node:assert/strict";
import { applySteamRate, STEAM_PRICE_PER_DOLLAR } from "../lib/steamPricing.ts";

const products = [
  { slug: "steam", name: "Steam", offers: [{ label: "1$", priceRub: 20 }, { label: "100$", priceRub: 2000 }, { label: "Other", priceRub: 10 }] },
  { slug: "other", name: "Other", offers: [{ label: "1$", priceRub: 20 }] },
];
const result = applySteamRate(products);
assert.equal(STEAM_PRICE_PER_DOLLAR, 21);
assert.deepEqual(result[0].offers.map(x => x.priceRub), [21, 2100, 10]);
assert.deepEqual(result[1], products[1]);
assert.deepEqual(applySteamRate(result), result);
