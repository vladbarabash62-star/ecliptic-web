import assert from "node:assert/strict";
import { plannedCatalogPrice } from "../lib/plannedCatalogPrice.ts";

for (const [current, planned] of [[30, 35], [100, 105], [101, 111], [300, 315], [500, 525], [900, 925], [18, 23]]) {
  assert.equal(plannedCatalogPrice(current), planned);
}
for (const price of [0, -1, NaN, Infinity]) assert.equal(plannedCatalogPrice(price), undefined);
