import { getPublicProducts } from "../../../lib/publicProducts";
import { publicCatalogProducts } from "../../../lib/publicProductImages";
import { getSiteSettings } from "../../../lib/siteSettings";
import { defaultSiteSettings } from "../../../lib/siteSettingsDefaults";

export const revalidate = 300;

export async function GET() {
  const [products, settings] = await Promise.all([
    getPublicProducts(),
    getSiteSettings().catch(() => defaultSiteSettings),
  ]);
  return Response.json({ products: publicCatalogProducts(products), settings }, {
    headers: { "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=600" },
  });
}
