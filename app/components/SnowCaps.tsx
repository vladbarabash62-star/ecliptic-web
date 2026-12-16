import type { CSSProperties } from "react";

type SnowCapsProps = {
  count: number;
  seed?: number;
  size?: "card" | "row" | "field" | "small";
};

// Smooth, tapered SVG profiles keep the snow crisp while varying each drift.
const DRIFTS = [
  [
    { path: "M0 40 C115 40 175 34 266 26 C354 18 416 12 501 18 C593 24 638 35 721 34 C819 33 891 31 1000 40 L1000 40 L0 40 Z" },
    { path: "M0 40 C108 40 184 33 276 27 C368 21 425 14 510 19 C605 24 651 36 741 34 C834 32 914 34 1000 40 L1000 40 L0 40 Z" },
    { path: "M0 40 C96 40 174 36 262 28 C354 20 432 13 520 20 C608 27 676 35 759 32 C843 29 914 34 1000 40 L1000 40 L0 40 Z" },
  ],
  [
    { path: "M0 40 C68 40 118 32 195 25 C271 18 323 22 389 32 C442 40 478 37 533 29 C593 20 644 16 708 23 C776 30 814 37 882 36 C930 35 968 38 1000 40 L1000 40 L0 40 Z" },
    { path: "M0 40 C80 40 130 34 208 26 C284 18 336 20 400 31 C451 39 487 38 545 30 C607 22 654 17 718 24 C782 31 830 38 892 36 C934 35 974 38 1000 40 L1000 40 L0 40 Z" },
    { path: "M0 40 C64 40 122 35 204 27 C279 20 329 21 395 32 C448 40 488 36 544 28 C606 19 656 16 720 24 C787 32 827 38 894 36 C943 35 976 38 1000 40 L1000 40 L0 40 Z" },
  ],
  [
    { path: "M0 40 C44 40 68 34 125 29 C182 24 218 26 263 34 C306 41 337 37 379 31 C426 24 464 18 511 24 C562 30 604 38 652 34 C705 30 739 21 792 21 C847 21 882 31 925 36 C953 39 978 40 1000 40 L1000 40 L0 40 Z" },
    { path: "M0 40 C48 40 72 35 130 30 C187 25 222 26 268 34 C309 41 338 37 382 31 C432 24 466 19 515 24 C566 29 606 38 656 34 C708 30 745 22 798 21 C851 20 886 31 929 36 C956 39 980 40 1000 40 L1000 40 L0 40 Z" },
    { path: "M0 40 C40 40 72 35 128 30 C182 25 220 27 264 35 C308 42 342 37 386 30 C433 23 471 18 518 24 C570 30 610 38 660 34 C714 30 748 21 802 21 C855 21 890 32 932 37 C960 40 982 40 1000 40 L1000 40 L0 40 Z" },
  ],
];

export default function SnowCaps({ count, seed = 0, size = "card" }: SnowCapsProps) {
  const moundCount = Math.max(1, Math.min(3, Math.floor(count)));
  const drift = DRIFTS[moundCount - 1][Math.abs(Math.floor(seed)) % 3];
  const height = size === "small" || size === "row" ? 16 : 18;
  const style = { height: `${height}px` } as CSSProperties;

  return (
    <span className="snow-cap-layer" aria-hidden="true">
      <svg className="snow-bank" viewBox="0 0 1000 40" preserveAspectRatio="none" style={style} focusable="false" shapeRendering="geometricPrecision">
        <defs>
          <linearGradient id={`snow-${moundCount}-${Math.abs(Math.floor(seed))}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="70%" stopColor="#edf6fc" />
            <stop offset="100%" stopColor="#d6e8f2" />
          </linearGradient>
        </defs>
        <path d={drift.path} fill={`url(#snow-${moundCount}-${Math.abs(Math.floor(seed))})`} />
      </svg>
    </span>
  );
}
