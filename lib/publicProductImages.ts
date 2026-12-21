import { createHash } from "node:crypto";
import type { Product } from "./products";
import imageManifest from "./productImageManifest.json";

const staticImages: Record<string, string> = imageManifest;

const imagePattern = /^data:image\/(png|jpeg|jpg|webp);base64,([a-z0-9+/=]+)$/i;

export function decodeProductImage(value: string | undefined) {
  const match = value?.match(imagePattern);
  if (!match) return null;
  const bytes = Buffer.from(match[2], "base64");
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 24);
  return { bytes, hash, contentType: `image/${match[1].toLowerCase() === "jpg" ? "jpeg" : match[1].toLowerCase()}` };
}

// Keep uploaded images out of HTML and React payloads. The URL changes when
// the image changes, so the browser and CDN can cache its bytes separately.
export function publicProductImages(product: Product): Product {
  const urls = new Map<string, string>();
  function imageUrl(value: string | undefined, slot: string) {
    if (!value || !/^data:image\//i.test(value)) return value;
    const existing = urls.get(value);
    if (existing) return existing;
    const image = decodeProductImage(value);
    if (!image) return "";
    const url = staticImages[image.hash] || `/api/product-image/${encodeURIComponent(product.slug)}/${slot}?v=${image.hash}`;
    urls.set(value, url);
    return url;
  }
  return {
    ...product,
    icon: imageUrl(product.icon, "icon") || "",
    offerIcon: imageUrl(product.offerIcon, "offer-icon"),
    offers: product.offers.map((offer, index) => offer.type === "divider" ? offer : {
      ...offer,
      icon: imageUrl(offer.icon, `offer-${index}`),
    }),
  };
}

export function publicCatalogProducts(products: Product[]) {
  return products.map((product) => ({
    name: product.name,
    slug: product.slug,
    icon: publicProductImages({ ...product, offers: [], offerIcon: undefined }).icon,
    iconScale: product.iconScale,
  }));
}
