import { decodeProductImage } from "../../../../../lib/publicProductImages";
import { getProductBySlug } from "../../../../../lib/productStore";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ slug: string; slot: string }> }) {
  const { slug, slot } = await params;
  const product = await getProductBySlug(slug, { cached: true });
  let value: string | undefined;
  if (product && slot === "icon") value = product.icon;
  else if (product && slot === "offer-icon") value = product.offerIcon;
  else if (product && /^offer-\d{1,3}$/.test(slot)) {
    const offer = product.offers[Number(slot.slice(6))];
    if (offer && offer.type !== "divider") value = offer.icon;
  }
  const image = decodeProductImage(value);
  if (!image || new URL(request.url).searchParams.get("v") !== image.hash) {
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  return new Response(new Uint8Array(image.bytes), {
    headers: { "Content-Type": image.contentType, "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable" },
  });
}
