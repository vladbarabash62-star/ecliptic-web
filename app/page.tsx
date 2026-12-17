import HomeCatalog from "./components/HomeCatalog";
import HomeQueryGate from "./components/HomeQueryGate";
import { getProducts } from "../lib/productStore";
import { withOptimizedProductsImages } from "../lib/optimizedImages";
import { getSiteSettings } from "../lib/siteSettings";
import { defaultSiteSettings } from "../lib/siteSettingsDefaults";

export const revalidate = 300;

export default async function HomePage() {
  const [allProducts, settings] = await Promise.all([
    getProducts({ cached: true }),
    getSiteSettings().catch(() => defaultSiteSettings),
  ]);
  const products = withOptimizedProductsImages(allProducts).map((product) => ({
    name: product.name,
    slug: product.slug,
    icon: product.icon,
    iconScale: product.iconScale,
  }));

  return <HomeQueryGate><HomeCatalog products={products} settings={settings} /></HomeQueryGate>;
}
