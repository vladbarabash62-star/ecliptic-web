import { products, type Product, type ProductItem, type ProductOffer } from "./products";
import { applyCatalogPriceIncrease, CATALOG_PRICE_REVISION } from "./catalogPriceIncrease";
import { applySteamRate } from "./steamPricing";
import { applyCatalogDiscounts, CATALOG_DISCOUNT_REVISION } from "./catalogDiscounts";
import { applyTelegramDiscounts, TELEGRAM_DISCOUNT_REVISION } from "./telegramDiscounts";
import { unstable_cache } from "next/cache";
import { redisPipeline } from "./security";
import { readAdminFallback, writeAdminFallback } from "./adminFallbackStore";
import { readBlobJson, writeBlobJson } from "./blobJsonStore";
import { LOCAL_PRODUCTS_SEED, readLocalBackupSeed, writeLocalBackupSeed } from "./localBackupSeed";
import { hasCloudflareState, readCloudflareState, writeCloudflareState } from "./cloudflareStateStore";

const PRODUCTS_KEY = "ecliptic:products:overrides";
const PRODUCTS_FALLBACK_KEY = "products-storage";
const PRODUCTS_BLOB = "admin/products-storage.json";
export const PRODUCTS_CACHE_TAG = "ecliptic-products";
const PRODUCT_STORAGE_VERSION = 4;
const CODE_AUTHORED_OFFER_SLUGS = new Set(["mobile-legends", "pubg-mobile", "telegram-stars", "spotify-premium"]);
const FALLBACK_ICON =
  "https://static.vecteezy.com/system/resources/previews/023/986/562/non_2x/telegram-logo-telegram-logo-transparent-telegram-icon-transparent-free-free-png.png";
const PRODUCT_SLUG_ALIASES: Record<string, string> = {
  "tiktok-coins": "tiktok",
  "new-product": "grand-mobile",
};

type ProductOverride = Pick<Product, "name" | "icon" | "offers"> & {
  baseSlug?: string;
  iconScale?: number;
  offerIcon?: string;
  messageTemplate?: string;
};

type ProductOverrides = Record<string, ProductOverride>;
type ProductStorage = {
  hiddenBaseSlugs: string[];
  order: string[];
  overrides: ProductOverrides;
  version: number;
  catalogPriceRevision?: number;
  catalogDiscountRevision?: number;
  telegramDiscountRevision?: number;
};

function hasDividers(offers: Product["offers"]) {
  return offers.some((offer) => offer.type === "divider");
}

function mergeOffersWithBaseDividers(baseOffers: Product["offers"], overrideOffers: Product["offers"]) {
  if (!hasDividers(baseOffers) || hasDividers(overrideOffers)) return overrideOffers;

  const usedIndexes = new Set<number>();
  const nextOffers = baseOffers.map((baseOffer) => {
    if (baseOffer.type === "divider") return baseOffer;

    const overrideIndex = overrideOffers.findIndex(
      (offer, index) => offer.type !== "divider" && !usedIndexes.has(index) && offer.label === baseOffer.label
    );

    if (overrideIndex === -1) return baseOffer;
    usedIndexes.add(overrideIndex);
    return overrideOffers[overrideIndex];
  });

  const extraOffers = overrideOffers.filter((_, index) => !usedIndexes.has(index));
  return [...nextOffers, ...extraOffers];
}

function normalizeOverrides(value: unknown): ProductOverrides {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};

  return Object.fromEntries(
    Object.entries(value as ProductOverrides)
      .filter(([, product]) => {
        return Boolean(
          product &&
            typeof product.name === "string" &&
            typeof product.icon === "string" &&
            Array.isArray(product.offers)
        );
      })
      .map(([slug, product]) => {
        const safeProduct = product as ProductOverride;
        const offers = safeProduct.offers
          .filter((offer): offer is Product["offers"][number] => Boolean(offer && typeof offer === "object"))
          .map(normalizeOfferItem)
          .filter((offer): offer is NonNullable<typeof offer> => Boolean(offer));

        return [slug, { ...safeProduct, offers }] as const;
      })
  );
}

function normalizeHiddenBaseSlugs(value: unknown) {
  if (!Array.isArray(value)) return [];

  const baseSlugs = new Set(products.map((product) => product.slug));
  return Array.from(new Set(value.map((slug) => canonicalProductSlug(slug)).filter((slug) => baseSlugs.has(slug))));
}

function normalizeProductOrder(value: unknown) {
  if (!Array.isArray(value)) return [];

  return Array.from(new Set(value.map((slug) => canonicalProductSlug(slug)).filter(Boolean)));
}

function normalizeProductStorage(value: unknown): ProductStorage {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { hiddenBaseSlugs: [], order: [], overrides: {}, version: PRODUCT_STORAGE_VERSION };
  }

  const stored = value as { hiddenBaseSlugs?: unknown; order?: unknown; overrides?: unknown; version?: unknown; catalogPriceRevision?: unknown; catalogDiscountRevision?: unknown; telegramDiscountRevision?: unknown };
  if (stored.overrides && typeof stored.overrides === "object" && !Array.isArray(stored.overrides)) {
    return {
      hiddenBaseSlugs: normalizeHiddenBaseSlugs(stored.hiddenBaseSlugs),
      order: normalizeProductOrder(stored.order),
      overrides: normalizeOverrides(stored.overrides),
      version: typeof stored.version === "number" ? stored.version : 1,
      catalogPriceRevision: stored.catalogPriceRevision === CATALOG_PRICE_REVISION ? CATALOG_PRICE_REVISION : undefined,
      catalogDiscountRevision: stored.catalogDiscountRevision === CATALOG_DISCOUNT_REVISION ? CATALOG_DISCOUNT_REVISION : undefined,
      telegramDiscountRevision: stored.telegramDiscountRevision === TELEGRAM_DISCOUNT_REVISION ? TELEGRAM_DISCOUNT_REVISION : undefined,
    };
  }

  return {
    hiddenBaseSlugs: [],
    order: normalizeProductOrder(Object.keys(normalizeOverrides(value))),
    overrides: normalizeOverrides(value),
    version: 1,
  };
}

function trimLimit(value: unknown, fallback: string, limit: number) {
  if (typeof value !== "string") return fallback;
  return value
    .replace(/[<>]/g, "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .trim()
    .slice(0, limit) || fallback;
}

function trimMultilineLimit(value: unknown, fallback: string, limit: number) {
  if (typeof value !== "string") return fallback;
  return value
    .replace(/[<>]/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ")
    .trim()
    .slice(0, limit) || fallback;
}

function safeIconUrl(value: unknown) {
  const icon = trimLimit(value, FALLBACK_ICON, 280_000);

  if (/^data:image\/(png|jpeg|jpg|webp);base64,[a-z0-9+/=]+$/i.test(icon)) {
    return icon.length <= 280_000 ? icon : FALLBACK_ICON;
  }

  if (/^\/[a-z0-9/_.,@%+-]+\.(png|jpe?g|webp|svg)$/i.test(icon)) {
    return icon;
  }

  try {
    const url = new URL(icon);
    return url.protocol === "https:" || url.protocol === "http:" ? icon : FALLBACK_ICON;
  } catch {
    return FALLBACK_ICON;
  }
}

function safeOptionalIconUrl(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return undefined;

  const icon = safeIconUrl(value);
  return icon === FALLBACK_ICON ? undefined : icon;
}

function sanitizeProduct(product: Product): Product {
  const offers = product.offers.map((offer): ProductItem => {
    if (offer.type === "divider") return offer;

    const nextOffer: ProductOffer = { ...offer };
    const icon = safeOptionalIconUrl(offer.icon);
    if (icon) nextOffer.icon = icon;
    else delete nextOffer.icon;
    return nextOffer;
  });

  return {
    ...product,
    icon: safeIconUrl(product.icon),
    offers,
  };
}

function safeScale(value: unknown, fallback = 1, min = 0, max = 2) {
  const normalized = typeof value === "string" ? value.trim().replace(",", ".") : value;
  if (normalized === "") return fallback;
  const scale = Number(normalized);
  if (!Number.isFinite(scale)) return fallback;
  return Math.min(max, Math.max(min, scale));
}

function safeSlug(value: unknown) {
  return trimLimit(value, "", 64)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function canonicalProductSlug(value: unknown) {
  const slug = safeSlug(value);
  return PRODUCT_SLUG_ALIASES[slug] || slug;
}

function isAliasSlug(value: unknown) {
  const slug = safeSlug(value);
  return Boolean(PRODUCT_SLUG_ALIASES[slug]);
}

function getCanonicalOverrideEntries(overrides: ProductOverrides) {
  const directSlugs = new Set(
    Object.keys(overrides)
      .map(safeSlug)
      .filter((slug) => slug && !PRODUCT_SLUG_ALIASES[slug])
  );

  return Object.entries(overrides).filter(([rawSlug]) => {
    const slug = canonicalProductSlug(rawSlug);
    if (!slug) return false;

    return !isAliasSlug(rawSlug) || !directSlugs.has(slug);
  });
}

function offerSignature(offers: Product["offers"] = []) {
  return offers
    .filter((offer) => offer.type !== "divider")
    .map((offer) => offer.label.trim().toLowerCase())
    .filter(Boolean)
    .join("|");
}

function inferBaseProduct(product: Pick<Product, "name" | "icon" | "offers">, usedBaseSlugs = new Set<string>()) {
  const productIcon = trimLimit(product.icon, "", 280_000).trim().toLowerCase();
  const productOffers = offerSignature(product.offers);
  const productName = trimLimit(product.name, "", 90).trim().toLowerCase();

  return products.find((baseProduct) => {
    if (usedBaseSlugs.has(baseProduct.slug)) return false;

    const iconMatches = productIcon && productIcon === baseProduct.icon.trim().toLowerCase();
    const offersMatch = productOffers && productOffers === offerSignature(baseProduct.offers);
    const nameMatches = productName && productName === baseProduct.name.trim().toLowerCase();

    return (iconMatches && offersMatch) || (nameMatches && (iconMatches || offersMatch));
  });
}

function normalizeOfferItem(item: Product["offers"][number]) {
  if (item.type === "divider") {
    const title = trimLimit(item.title, "", 80);
    if (!title) return null;

    return {
      type: "divider" as const,
      title,
      description: trimLimit(item.description, "", 180),
    };
  }

  if (!("label" in item) || !item.label.trim()) return null;

  return {
    label: trimLimit(item.label, "Вариант", 120),
    priceRub: Math.max(0, Math.min(999999, Number(item.priceRub) || 0)),
    oldPriceRub: typeof item.oldPriceRub === "number" && Number.isFinite(item.oldPriceRub) && item.oldPriceRub > item.priceRub && item.oldPriceRub <= 999999 ? item.oldPriceRub : undefined,
    icon: safeOptionalIconUrl((item as ProductOffer).icon),
    iconScale: safeScale((item as ProductOffer).iconScale, 1, 0, 2),
    messageTemplate: trimMultilineLimit(item.messageTemplate, "", 1000),
  };
}

function migrateRobloxOfferLabels(slug: string, offers: Product["offers"]) {
  if (slug !== "roblox") return offers;

  const labels: Record<string, string> = {
    "400 Robux": "500 Robux",
    "800 Robux": "1000 Robux",
    "1200 Robux": "1500 Robux",
    "1700 Robux": "2000 Robux",
    "3150 Robux": "3625 Robux",
  };

  return offers.map((offer) => {
    if (offer.type === "divider") return offer;
    return { ...offer, label: labels[offer.label.trim()] || offer.label };
  });
}

type ProductReadOptions = {
  cached?: boolean;
};

async function readProductStorageUncached(options: ProductReadOptions = {}): Promise<ProductStorage> {
  if (hasCloudflareState()) {
    const state = await readCloudflareState<ProductStorage>(PRODUCTS_FALLBACK_KEY).catch(() => null);
    if (state) {
      try {
        return normalizeProductStorage(state);
      } catch {
        // Continue to the other recovery sources if a stored override is malformed.
      }
    }
  }
  const blobStorage = await readBlobJson<ProductStorage>(PRODUCTS_BLOB).catch(() => null);
  if (blobStorage) return normalizeProductStorage(blobStorage);

  const localSeed = await readLocalBackupSeed<ProductStorage>(LOCAL_PRODUCTS_SEED);
  if (localSeed) return normalizeProductStorage(localSeed);

  const fallback = await readAdminFallback<ProductStorage>(PRODUCTS_FALLBACK_KEY);
  if (fallback) return normalizeProductStorage(fallback);

  const result = await redisPipeline(
    [["GET", PRODUCTS_KEY]],
    options.cached
      ? {
          cache: "force-cache",
          next: {
            tags: [PRODUCTS_CACHE_TAG],
            revalidate: 3600,
          },
        timeoutMs: 500,
        }
      : { timeoutMs: 500 }
  ).catch(() => null);
  const raw = result?.[0]?.result;
  if (!raw || typeof raw !== "string") return { hiddenBaseSlugs: [], order: [], overrides: {}, version: PRODUCT_STORAGE_VERSION };

  try {
    return normalizeProductStorage(JSON.parse(raw));
  } catch {
    return { hiddenBaseSlugs: [], order: [], overrides: {}, version: PRODUCT_STORAGE_VERSION };
  }
}

const readCachedProductStorage = unstable_cache(
  () => readProductStorageUncached(),
  ["ecliptic-products-storage-v6-restored"],
  { tags: [PRODUCTS_CACHE_TAG], revalidate: 600 }
);

function readProductStorage(options: ProductReadOptions = {}) {
  // All storage backends use the same tagged cache for public reads. Admin
  // saves invalidate this tag, so requests stay fast without delaying edits.
  return options.cached ? readCachedProductStorage() : readProductStorageUncached();
}

function shouldPreferCodeAuthoredOffers(storage: ProductStorage, slug: string) {
  return storage.version < PRODUCT_STORAGE_VERSION && CODE_AUTHORED_OFFER_SLUGS.has(slug);
}

async function getProductsInternal(options: ProductReadOptions = {}) {
  const storage = await readProductStorage(options);
  const hiddenBaseSlugs = new Set(storage.hiddenBaseSlugs);
  const overrides = storage.overrides;
  const usedSlugs = new Set<string>();
  const usedBaseSlugs = new Set<string>();
  const baseBySlug = new Map(products.map((product) => [product.slug, product]));
  const overrideEntries = getCanonicalOverrideEntries(overrides);
  const overrideByCanonicalSlug = new Map(
    overrideEntries.map(([rawSlug, override]) => [canonicalProductSlug(rawSlug), override])
  );
  const orderedBaseProducts = products
    .filter((product) => !hiddenBaseSlugs.has(product.slug))
    .map((baseProduct) => {
      const override = overrideByCanonicalSlug.get(baseProduct.slug);
      usedSlugs.add(baseProduct.slug);
      usedBaseSlugs.add(baseProduct.slug);

      if (!override) return { ...baseProduct, baseSlug: baseProduct.slug };

      const offers = shouldPreferCodeAuthoredOffers(storage, baseProduct.slug)
        ? baseProduct.offers
        : mergeOffersWithBaseDividers(baseProduct.offers, override.offers);

      return {
        ...baseProduct,
        ...override,
        baseSlug: baseProduct.slug,
        offers: migrateRobloxOfferLabels(baseProduct.slug, offers),
        slug: baseProduct.slug,
      };
    });

  const customProducts = overrideEntries
    .map(([rawSlug, override]) => {
      const slug = canonicalProductSlug(rawSlug);
      if (!slug || usedSlugs.has(slug)) return null;
      usedSlugs.add(slug);

      const baseProduct = baseBySlug.get(canonicalProductSlug(override.baseSlug)) || baseBySlug.get(slug) || inferBaseProduct(override, usedBaseSlugs);

      if (baseProduct) {
        if (usedBaseSlugs.has(baseProduct.slug)) return null;
        usedBaseSlugs.add(baseProduct.slug);
        const offers = shouldPreferCodeAuthoredOffers(storage, baseProduct.slug)
          ? baseProduct.offers
          : mergeOffersWithBaseDividers(baseProduct.offers, override.offers);

        return {
          ...baseProduct,
          ...override,
          baseSlug: baseProduct.slug,
          offers: migrateRobloxOfferLabels(baseProduct.slug, offers),
          slug,
        };
      }

      return {
        slug,
        ...override,
      };
    })
    .filter((product): product is Product => Boolean(product));

  const mergedProducts = [...orderedBaseProducts, ...customProducts].filter(
    (product) => !/majestic/i.test(product.name) && !/majestic/i.test(product.slug)
  );
  // Stored admin overrides can be older than the current schema. Sanitize the
  // final merged payload so malformed markup can never reach the public UI.
  const pricedProducts = applySteamRate(applyCatalogPriceIncrease(mergedProducts.map(sanitizeProduct), storage.catalogPriceRevision));
  const sanitizedProducts = applyTelegramDiscounts(applyCatalogDiscounts(pricedProducts, storage.catalogDiscountRevision), storage.telegramDiscountRevision);
  const productOrder = storage.order;

  if (!productOrder.length) return sanitizedProducts;

  const productsBySlug = new Map(sanitizedProducts.map((product) => [product.slug, product]));
  const orderedSlugs = new Set<string>();
  const storedOrderProducts = productOrder
    .map((slug) => productsBySlug.get(slug))
    .filter((product): product is Product => {
      if (!product || orderedSlugs.has(product.slug)) return false;
      orderedSlugs.add(product.slug);
      return true;
    });
  const remainingProducts = sanitizedProducts.filter((product) => !orderedSlugs.has(product.slug));

  return [...storedOrderProducts, ...remainingProducts];
}

export async function getProducts(options: ProductReadOptions = {}) {
  try {
    return await getProductsInternal(options);
  } catch {
    // A bad admin override must never take down the public catalog.
    return applyTelegramDiscounts(applyCatalogDiscounts(applySteamRate(applyCatalogPriceIncrease(products.map((product) => ({ ...product, baseSlug: product.slug }))))));
  }
}

export async function getProductBySlug(slug: string, options: ProductReadOptions = {}) {
  const currentProducts = await getProducts(options);
  const normalizedSlug = canonicalProductSlug(slug);
  return currentProducts.find((product) => product.slug === normalizedSlug);
}

export function buildProductStorage(nextProducts: Product[]): ProductStorage {
  const overrides: ProductOverrides = {};
  const order: string[] = [];
  const usedSlugs = new Set<string>();
  const usedBaseSlugs = new Set<string>();
  const baseBySlug = new Map(products.map((product) => [product.slug, product]));

  for (const product of nextProducts.slice(0, 90)) {
    const slug = canonicalProductSlug(product.slug);
    if (!slug || usedSlugs.has(slug)) continue;
    usedSlugs.add(slug);
    const explicitBaseSlug = canonicalProductSlug(product.baseSlug);
    const baseProduct = explicitBaseSlug ? baseBySlug.get(explicitBaseSlug) : baseBySlug.get(slug);
    if (baseProduct && usedBaseSlugs.has(baseProduct.slug)) continue;

    overrides[slug] = {
      ...(baseProduct ? { baseSlug: baseProduct.slug } : {}),
      name: trimLimit(product.name, "Товар", 90),
      icon: safeIconUrl(product.icon),
      iconScale: safeScale(product.iconScale, 1, 0, 2),
      offerIcon: safeOptionalIconUrl(product.offerIcon),
      messageTemplate: trimMultilineLimit(product.messageTemplate, "", 1000),
      offers: product.offers
        .slice(0, 120)
        .map(normalizeOfferItem)
        .filter((item): item is NonNullable<typeof item> => Boolean(item)),
    };

    if (baseProduct) usedBaseSlugs.add(baseProduct.slug);
    order.push(slug);
  }

  const hiddenBaseSlugs = products.filter((product) => !usedBaseSlugs.has(product.slug)).map((product) => product.slug);

  return { hiddenBaseSlugs, order, overrides, version: PRODUCT_STORAGE_VERSION, catalogPriceRevision: CATALOG_PRICE_REVISION, catalogDiscountRevision: CATALOG_DISCOUNT_REVISION, telegramDiscountRevision: TELEGRAM_DISCOUNT_REVISION };
}

export async function saveProducts(nextProducts: Product[]) {
  const storage = buildProductStorage(nextProducts);
  await saveProductStorage(storage);
}

export async function saveProductStorage(nextStorage: unknown) {
  const storage = normalizeProductStorage(nextStorage);
  if (!process.env.VERCEL && !hasCloudflareState() && !process.env.BLOB_READ_WRITE_TOKEN) {
    await writeLocalBackupSeed(LOCAL_PRODUCTS_SEED, storage);
    return;
  }
  if (hasCloudflareState()) {
    await writeCloudflareState(PRODUCTS_FALLBACK_KEY, storage);
    return;
  }
  await writeBlobJson(PRODUCTS_BLOB, storage);
  await writeAdminFallback(PRODUCTS_FALLBACK_KEY, storage);
  void redisPipeline([["SET", PRODUCTS_KEY, JSON.stringify(storage)]], {
    timeoutMs: 300,
  }).catch(() => null);
}
