import HomeCatalog from "./components/HomeCatalog";
import HomeQueryGate from "./components/HomeQueryGate";
import { getPublicProducts } from "../lib/publicProducts";
import { publicCatalogProducts } from "../lib/publicProductImages";
import { getSiteSettings } from "../lib/siteSettings";
import { defaultSiteSettings } from "../lib/siteSettingsDefaults";

export const revalidate = 300;

export default async function HomePage() {
  const [allProducts, settings] = await Promise.all([
    getPublicProducts(),
    getSiteSettings().catch(() => defaultSiteSettings),
  ]);
  const products = publicCatalogProducts(allProducts);

  return <HomeQueryGate><HomeCatalog products={products} settings={settings} /></HomeQueryGate>;
}
