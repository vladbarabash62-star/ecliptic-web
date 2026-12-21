"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import SiteGarland from "./SiteGarland";
import HomeCatalog, { type HomeCatalogProduct } from "./HomeCatalog";
import type { SiteSettings } from "../../lib/siteSettingsDefaults";

type Catalog = { products: HomeCatalogProduct[]; settings: SiteSettings };
let catalogRequest: Promise<Catalog> | undefined;
let catalogRequestedAt = 0;

function loadCatalog() {
  if (Date.now() - catalogRequestedAt > 300_000) catalogRequest = undefined;
  if (!catalogRequest) {
    catalogRequestedAt = Date.now();
    catalogRequest = fetch("/api/catalog")
      .then((response) => {
        if (!response.ok) throw new Error("Catalog unavailable");
        return response.json() as Promise<Catalog>;
      })
      .catch((error) => {
        catalogRequest = undefined;
        throw error;
      });
  }
  return catalogRequest;
}

export default function SwipeHomePreview() {
  const pathname = usePathname();
  const isProductPage = pathname.startsWith("/products/");
  const [isMounted, setIsMounted] = useState(isProductPage);
  const [catalog, setCatalog] = useState<Catalog | null>(null);

  useEffect(() => {
    if (!isProductPage) return;
    let active = true;
    const load = () => void loadCatalog().then((data) => {
      if (active) setCatalog(data);
    }).catch(() => {});
    load();
    window.addEventListener("touchstart", load, { passive: true });
    return () => {
      active = false;
      window.removeEventListener("touchstart", load);
    };
  }, [isProductPage]);

  useEffect(() => {
    if (isProductPage) {
      const timer = window.setTimeout(() => setIsMounted(true), 0);
      return () => window.clearTimeout(timer);
    }

    const timer = window.setTimeout(() => setIsMounted(false), 720);
    return () => window.clearTimeout(timer);
  }, [isProductPage]);

  if (!isMounted) return null;

  return (
    <div className="swipe-home-preview" aria-hidden="true" inert>
      <SiteGarland />
      {catalog && <HomeCatalog products={catalog.products} settings={catalog.settings} />}
    </div>
  );
}
