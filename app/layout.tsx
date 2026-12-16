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
  buildStoreJsonLd,
  SITE_DESCRIPTION,
  SITE_IMAGE,
  SITE_NAME,
  SITE_TITLE,
  SITE_URL,
  stringifyJsonLd,
} from "../lib/seo";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: SITE_TITLE,
    template: `%s | Ecliptic Store`,
  },
  description: SITE_DESCRIPTION,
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
          <div className="site-garland w-full shrink-0">
            <Image
              src="/holiday-garland-mobile.png"
              alt=""
              aria-hidden="true"
              width={1408}
              height={352}
              loading="eager"
              fetchPriority="high"
              unoptimized
              className="site-garland-mobile block h-auto w-full"
            />
            <div className="site-garland-desktop" aria-hidden="true" />
          </div>
          {children}
          <SiteFooter />
        </div>

      </body>
    </html>
  );
}
