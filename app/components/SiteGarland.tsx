import Image from "next/image";

export default function SiteGarland() {
  return (
    <div className="site-garland w-full shrink-0">
      <Image
        src="/holiday-garland-mobile-v1.webp"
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
  );
}
