import type { CSSProperties } from "react";

type SnowCapsProps = {
  count: number;
  seed?: number;
  size?: "card" | "row" | "field" | "small";
};

// Ends dip over the rim; each entry varies the number, shape, and width.
const DRIFTS = [
  [
    { path: "M0 25 C120 25 170 17 280 12 C390 7 470 14 540 21 C635 28 710 24 785 20 C865 16 928 22 1000 26 L1000 28 L0 28 Z", width: 96, align: "center" },
    { path: "M0 26 C90 25 170 22 270 16 C370 10 435 12 520 20 C620 29 740 24 830 20 C900 18 955 23 1000 26 L1000 28 L0 28 Z", width: 82, align: "left" },
    { path: "M0 25 C115 23 190 16 305 15 C420 14 500 23 610 23 C740 23 800 10 1000 25 L1000 28 L0 28 Z", width: 88, align: "right" },
  ],
  [
    { path: "M0 25 C55 25 105 17 185 15 C275 13 320 23 405 23 C490 23 525 13 625 11 C725 9 765 22 845 22 C910 22 955 24 1000 26 L1000 28 L0 28 Z", width: 100, align: "left" },
    { path: "M0 26 C100 24 130 13 225 12 C315 11 360 23 455 22 C555 21 585 15 685 14 C785 13 850 23 1000 25 L1000 28 L0 28 Z", width: 86, align: "center" },
    { path: "M0 25 C90 24 125 16 225 16 C325 16 355 23 460 23 C555 23 605 9 720 11 C835 13 885 23 1000 26 L1000 28 L0 28 Z", width: 94, align: "right" },
  ],
  [
    { path: "M0 25 C45 25 68 16 140 14 C220 12 245 23 320 23 C395 23 422 12 500 11 C580 10 605 23 680 23 C760 23 790 14 870 14 C940 14 965 23 1000 26 L1000 28 L0 28 Z", width: 100, align: "left" },
    { path: "M0 26 C55 24 82 12 155 12 C230 12 260 23 335 22 C415 21 445 14 520 13 C600 12 630 24 705 23 C785 22 815 11 885 13 C950 15 975 23 1000 25 L1000 28 L0 28 Z", width: 90, align: "center" },
    { path: "M0 25 C50 24 85 17 165 17 C245 17 275 23 355 23 C435 23 465 10 545 10 C625 10 650 23 730 23 C810 23 845 15 920 15 C960 15 985 22 1000 26 L1000 28 L0 28 Z", width: 96, align: "right" },
  ],
];

export default function SnowCaps({ count, seed = 0, size = "card" }: SnowCapsProps) {
  const moundCount = Math.max(1, Math.min(3, Math.floor(count)));
  const drift = DRIFTS[moundCount - 1][Math.abs(Math.floor(seed)) % 3];
  const height = size === "small" || size === "row" ? 8 : 9;
  const left = drift.align === "center" ? (100 - drift.width) / 2 : drift.align === "right" ? 100 - drift.width : 0;
  const style = {
    height: `${height}px`,
    width: `${drift.width}%`,
    left: `${left}%`,
    transform: `translateY(-${height}px)`,
  } as CSSProperties;

  return (
    <span className="snow-cap-layer" aria-hidden="true">
      <svg className="snow-bank" viewBox="0 0 1000 28" preserveAspectRatio="none" style={style} focusable="false">
        <path d={drift.path} fill="#f4f9fd" />
        <path
          d="M0 26 C125 26 185 22 300 22 C420 22 455 26 580 25 C710 24 810 21 900 23 C950 24 980 26 1000 27 L1000 28 L0 28 Z"
          fill="#c9dfeb"
          fillOpacity=".46"
        />
      </svg>
    </span>
  );
}
