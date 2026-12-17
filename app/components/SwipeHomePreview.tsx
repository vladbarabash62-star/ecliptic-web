"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import SiteGarland from "./SiteGarland";

export default function SwipeHomePreview({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isProductPage = pathname.startsWith("/products/");
  const [isMounted, setIsMounted] = useState(isProductPage);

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
      {children}
    </div>
  );
}
