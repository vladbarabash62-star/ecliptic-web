import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getPublicProducts } from "../../../lib/publicProducts";
import { landingPageUrl, seoLandingPages, seoLandingPageShouldBeIndexed, type SeoLandingPage } from "../../../lib/seoLandingPages";
import { SITE_NAME, SITE_URL, stringifyJsonLd } from "../../../lib/seo";

type SearchLandingPageProps = {
  params: Promise<{ slug: string }>;
};

function findLandingPage(slug: string) {
  return seoLandingPages.find((page) => page.slug === slug);
}

function buildSearchPageJsonLd(page: SeoLandingPage) {
  const url = landingPageUrl(page.slug);
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: page.h1,
    url,
    description: page.description,
    inLanguage: "ru",
    isPartOf: {
      "@type": "WebSite",
      name: SITE_NAME,
      url: SITE_URL,
    },
    about: page.services.map((service) => ({
      "@type": "Thing",
      name: service,
    })),
  };
}

export async function generateStaticParams() {
  return seoLandingPages.map((page) => ({ slug: page.slug }));
}

export async function generateMetadata({ params }: SearchLandingPageProps): Promise<Metadata> {
  const { slug } = await params;
  const page = findLandingPage(slug);

  if (!page) return {};

  const title = page.title || page.h1;
  const canonical = landingPageUrl(page.slug);

  return {
    title,
    description: page.description,
    alternates: {
      canonical,
    },
    openGraph: {
      title: `${SITE_NAME} — ${page.h1}`,
      description: page.description,
      url: canonical,
      siteName: SITE_NAME,
      locale: "ru_RU",
      type: "website",
    },
    robots: {
      index: seoLandingPageShouldBeIndexed(page.slug),
      follow: true,
    },
  };
}

export default async function SearchLandingPage({ params }: SearchLandingPageProps) {
  const { slug } = await params;
  const page = findLandingPage(slug);

  if (!page) notFound();

  const product = page.productSlug ? (await getPublicProducts()).find((item) => item.slug === page.productSlug) : null;
  const jsonLd = buildSearchPageJsonLd(page);

  return (
    <main className="relative min-h-screen w-full overflow-x-hidden px-4 py-10 text-white sm:py-14">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: stringifyJsonLd(jsonLd),
        }}
      />

      <section className="mx-auto w-full max-w-[1080px]">
        <p className="text-sm font-bold uppercase tracking-[0.18em] text-emerald-300/85">
          {SITE_NAME}
        </p>
        <h1 className="mt-3 text-3xl font-black sm:text-5xl">{page.h1}</h1>
        <p className="mt-4 max-w-[780px] text-base leading-7 text-white/68">{page.intro}</p>

        <div className="mt-8 grid gap-4 md:grid-cols-[1.1fr_0.9fr]">
          <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-5">
            <h2 className="text-xl font-black">Как оформить заказ</h2>
            <p className="mt-3 text-sm leading-6 text-white/70">
              Выберите товар в каталоге, откройте нужный вариант и нажмите «Купить».
              Заявка отправится менеджеру Ecliptic Store в Telegram.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-5">
            <h2 className="text-xl font-black">Варианты заказа</h2>
            <ul className="mt-4 grid gap-2 text-sm text-white/72">
              {page.services.map((service) => (
                <li key={service}>• {service}</li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-7 flex flex-wrap gap-3">
          {product ? (
            <Link
              href={`/products/${product.slug}`}
              className="inline-flex rounded-xl bg-emerald-500 px-5 py-3 text-sm font-black text-white shadow-[0_10px_24px_rgba(16,185,129,0.24)] transition hover:bg-emerald-400"
            >
              Перейти к товару
            </Link>
          ) : null}
          <Link
            href="/"
            className="inline-flex rounded-xl border border-white/12 bg-white/[0.06] px-5 py-3 text-sm font-black text-white/82 transition hover:bg-white/[0.1] hover:text-white"
          >
            Открыть каталог Ecliptic Store
          </Link>
        </div>
      </section>
    </main>
  );
}
