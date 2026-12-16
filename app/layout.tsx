import type { Metadata } from "next";
import Image from "next/image";
import AnalyticsTracker from "./components/AnalyticsTracker";
import ContactButton from "./components/ContactButton";
import FloatingReferralStar from "./components/FloatingReferralStar";
import HomeButton from "./components/HomeButton";
import SiteFooter from "./components/SiteFooter";
import SwipeHomeGesture from "./components/SwipeHomeGesture";
import SwipeHomePreview from "./components/SwipeHomePreview";
import TelegramStartRouter from "./components/TelegramStartRouter";
import UserAuthButton from "./components/UserAuthButton";
import SpaceScene from "../components/space-scene";
import WinterAtmosphere from "./components/WinterAtmosphere";
import {
  buildSeoKeywords,
  buildStoreJsonLd,
  SITE_DESCRIPTION,
  SITE_IMAGE,
  SITE_KEYWORDS,
  SITE_NAME,
  SITE_TITLE,
  SITE_URL,
  stringifyJsonLd,
} from "../lib/seo";
import "./globals.css";

const seoKeywordBase = [
  ...SITE_KEYWORDS,
  "Ecliptic Store",
  "ecliptic.website",
  "интернет магазин ПМР",
  "интернет магазин Приднестровье",
  "цифровые товары ПМР",
  "цифровые товары Приднестровье",
  "донат ПМР",
  "донат Приднестровье",
  "пополнение игр ПМР",
  "пополнение игр Приднестровье",
  "покупка подписок ПМР",
  "подписки Приднестровье",
  "Telegram магазин ПМР",
  "магазин цифровых товаров",
  "игровые товары онлайн",
  "пополнение Steam ПМР",
  "Telegram Premium ПМР",
  "купить донат ПМР",
  "купить донат Приднестровье",
  "оплата интернет покупок ПМР",
  "оформление интернет покупок Приднестровье",
];

const seoProducts = [
  "Steam",
  "Telegram Premium",
  "Telegram Stars",
  "Telegram аккаунт",
  "Epic Games",
  "PlayStation",
  "Standoff 2",
  "TikTok",
  "PUBG Mobile",
  "Brawl Stars",
  "Clash of Clans",
  "Clash Royale",
  "Mobile Legends",
  "Roblox",
  "Free Fire",
  "Minecraft",
  "GTA 5 RP",
  "Majestic RP",
  "Radmir RP",
  "Amazing RP",
  "Black Russia",
  "World of Tanks",
  "TikTok",
  "Spotify Premium",
  "ChatGPT Plus",
  "Fortnite",
  "Genshin Impact",
  "Valorant",
  "Discord Nitro",
  "Boosty",
  "Twitch",
];

const seoKeywords = Array.from(
  new Set([
    ...seoKeywordBase,
    ...seoProducts,
    ...buildSeoKeywords(1000),
  ])
).slice(0, 1000);

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: SITE_TITLE,
    template: `%s | Ecliptic Store PMR`,
  },
  description: SITE_DESCRIPTION,
  keywords: seoKeywords,
  alternates: {
    canonical: "./",
  },
  icons: {
    icon: [
      { url: "/google-favicon.png", type: "image/png", sizes: "512x512" },
      { url: "/favicon.ico" },
      { url: "/icon.png", type: "image/png", sizes: "512x512" },
    ],
    shortcut: [{ url: "/google-favicon.png", type: "image/png", sizes: "512x512" }],
    apple: [{ url: "/apple-icon.png", sizes: "512x512" }],
  },
  openGraph: {
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: SITE_URL,
    siteName: SITE_NAME,
    locale: "ru_RU",
    type: "website",
    images: [
      {
        url: SITE_IMAGE,
        alt: `${SITE_NAME} - Эклиптик Стор`,
        width: 640,
        height: 640,
        type: "image/png",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    images: [SITE_IMAGE],
  },
  robots: {
    index: true,
    follow: true,
  },
};

const rootJsonLd = [
  {
    "@context": "https://schema.org",
    "@type": "OnlineStore",
    name: SITE_NAME,
    url: SITE_URL,
    description: SITE_DESCRIPTION,
  },
  ...buildStoreJsonLd(),
];

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="ru"
      className="h-full antialiased"
      suppressHydrationWarning
    >
      <body
        className="relative min-h-screen overflow-x-hidden bg-black text-white"
        suppressHydrationWarning
      >
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: stringifyJsonLd(rootJsonLd),
          }}
        />

        {/* ЗВЕЗДЫ */}
        <SpaceScene />
        <WinterAtmosphere />

        {/* Плавающие элементы интерфейса */}
        <HomeButton />
        <UserAuthButton />
        <FloatingReferralStar />
        <ContactButton />
        <SwipeHomeGesture />
        <TelegramStartRouter />
        <AnalyticsTracker />

        {/* КОНТЕНТ */}
        <SwipeHomePreview />
        <div className="site-content relative z-10 flex min-h-screen w-full flex-col">
          <picture className="block w-full shrink-0">
            <source
              media="(max-width: 767px)"
              srcSet="/holiday-garland-mobile.png"
              width={1408}
              height={352}
            />
            <Image
              src="/holiday-garland-desktop.png"
              alt=""
              aria-hidden="true"
              width={2816}
              height={176}
              sizes="100vw"
              loading="eager"
              fetchPriority="high"
              unoptimized
              className="block h-auto w-full"
            />
          </picture>
          {children}
          <SiteFooter />
        </div>

      </body>
    </html>
  );
}
