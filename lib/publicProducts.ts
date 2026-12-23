import { unstable_cache } from "next/cache";
import { getProducts, PRODUCTS_CACHE_TAG } from "./productStore";
import { publicProductImages } from "./publicProductImages";

// Cache the public representation so page renders do not repeatedly read or
// serialize the uploaded image data stored with the admin catalog.
export const getPublicProducts = unstable_cache(
  async () => (await getProducts({ cached: true, promotions: true })).map(publicProductImages),
  ["ecliptic-public-products-v1"],
  { tags: [PRODUCTS_CACHE_TAG], revalidate: 600 }
);
