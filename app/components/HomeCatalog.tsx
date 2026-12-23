import Image from "next/image";
import type { CSSProperties } from "react";
import ProductSearchGrid from "./ProductSearchGrid";
import type { SiteSettings } from "../../lib/siteSettingsDefaults";
import type { Product } from "../../lib/products";

const giveawayLabel = "УЧАСТВОВАТЬ В РОЗЫГРЫШЕ";

const silverLettering: CSSProperties = {
  display: "block",
  backgroundImage: "linear-gradient(180deg, #ffffff 4%, #c5ccd3 25%, #737d88 47%, #f8fafc 52%, #c4cbd2 74%, #ffffff 98%)",
  backgroundClip: "text",
  WebkitBackgroundClip: "text",
  WebkitTextFillColor: "transparent",
  WebkitTextStroke: "0.45px #d5dce3",
};

const greetingFont = `
  @font-face {
    font-family: "Great Vibes Holiday";
    src: url("/fonts/great-vibes-cyrillic.woff2") format("woff2");
    font-style: normal;
    font-weight: 400;
    font-display: swap;
    unicode-range: U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116;
  }
  @font-face {
    font-family: "Great Vibes Holiday";
    src: url("/fonts/great-vibes-latin.woff2") format("woff2");
    font-style: normal;
    font-weight: 400;
    font-display: swap;
    unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD;
  }
`;

export type HomeCatalogProduct = Pick<Product, "name" | "slug" | "icon" | "iconScale">;

export default function HomeCatalog({
  products,
  settings,
}: {
  products: HomeCatalogProduct[];
  settings: SiteSettings;
}) {
  return (
    <main className="home-page relative min-h-screen w-full overflow-x-hidden bg-transparent px-4 py-3 text-white sm:py-6 sm:pt-2">
      <div className="mx-auto w-full max-w-[1400px]">
        <div className="home-reveal home-reveal--intro page-intro mb-6 text-center sm:mb-8">
          <h1 className="flex items-center justify-center gap-2 text-4xl font-bold sm:gap-3 sm:text-5xl md:text-7xl">
            <span>Ecliptic Store</span>
            <Image src="/loading-icon.png" alt="" width={80} height={80} className="h-[1.45em] w-[1.45em] object-contain" />
          </h1>
          <style>{greetingFont}</style>
          <h2 className="mx-auto mt-3 text-center" style={{
            fontFamily: '"Great Vibes Holiday", cursive',
            fontSize: "clamp(42px, 7vw, 104px)",
            fontWeight: 400,
            lineHeight: 1.3,
            color: "#ffffff",
          }}>
            С Новым Годом!
          </h2>
        </div>

        <div className="home-reveal home-reveal--trust desktop-trust-panel mx-auto mb-7 hidden w-full max-w-[680px] items-center justify-center gap-5 rounded-2xl border border-white/10 px-6 py-4 text-[17px] font-bold uppercase shadow-[0_18px_70px_rgba(14,165,233,0.14)] md:flex">
          <a href="https://t.me/Ecliptic_Store_Reviews" target="_blank" rel="noopener noreferrer" data-analytics="reviews_click" className="rounded-full bg-white/12 px-5 py-2 text-white shadow-inner transition hover:bg-white/18">Отзывы</a>
          <span className="tracking-wide text-white/95">{settings.reviewsCountLabel} успешных покупок <span className="text-lg text-emerald-300">✓</span></span>
          <a href="https://t.me/x_pmr/32" target="_blank" rel="noopener noreferrer" data-analytics="x_pmr_click" className="rounded-full bg-white/12 px-5 py-2 text-white shadow-inner transition hover:bg-white/18">X — PMR</a>
        </div>

        <div className="home-reveal home-reveal--trust mx-auto mb-8 flex justify-center">
          <a href="https://t.me/Ecliptic_Store" target="_blank" rel="noopener noreferrer" data-analytics="giveaway_click" className="giveaway-cta inline-flex w-full max-w-[360px] items-center justify-center rounded-xl border border-cyan-300/45 bg-slate-950/90 px-5 py-3 text-center text-xs font-extrabold uppercase tracking-wide text-white shadow-[0_10px_34px_rgba(34,211,238,0.16),inset_0_0_24px_rgba(59,130,246,0.12)] backdrop-blur-md transition hover:border-cyan-200/75 hover:bg-slate-900 hover:shadow-[0_12px_42px_rgba(34,211,238,0.28),inset_0_0_28px_rgba(59,130,246,0.18)] active:scale-[0.98] sm:px-7 sm:py-3 sm:text-sm">
            <span aria-hidden="true" className="giveaway-emoji">🎁</span>
            <span aria-label={giveawayLabel}>{Array.from(giveawayLabel).map((character, index) => <span key={`${character}-${index}`} aria-hidden="true" className={character === " " ? "giveaway-letter giveaway-space" : "giveaway-letter"} style={{ "--giveaway-letter-index": index } as CSSProperties}>{character}</span>)}</span>
          </a>
        </div>

        <p className="mx-auto mb-8 max-w-[1200px] text-center" style={{
          fontFamily: 'Georgia, "Times New Roman", serif',
          fontSize: "clamp(22px, 3.5vw, 52px)",
          fontWeight: 400,
          lineHeight: 1.12,
          textTransform: "uppercase",
          color: "#e5e7eb",
        }}>
          <span style={silverLettering}>Новогодние скидки на все товары до</span>
          <span style={{ ...silverLettering, fontSize: "1.7em", lineHeight: 1.05 }}>20%!</span>
        </p>
        <ProductSearchGrid products={products} />
      </div>
    </main>
  );
}
