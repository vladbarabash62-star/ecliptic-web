import type { CSSProperties } from "react";

type SnowCapsProps = {
  count: number;
  seed?: number;
  size?: "card" | "row" | "field" | "small";
};

// Each snowbank spans its whole surface; the count selects one, two, or three
// broad rounded rises connected along one continuous edge.
const DRIFTS = [
  [
    "M0 20 C110 20 112 11 260 10 C410 9 420 20 570 19 C735 18 818 16 1000 20 L1000 28 L0 28 Z",
    "M0 20 C135 19 155 9 310 11 C465 13 475 19 610 18 C780 17 850 18 1000 20 L1000 28 L0 28 Z",
  ],
  [
    "M0 20 C80 20 96 12 205 11 C314 10 330 20 455 20 C548 20 562 10 690 9 C826 8 846 19 1000 20 L1000 28 L0 28 Z",
    "M0 20 C94 20 111 10 230 10 C350 10 365 19 480 19 C586 19 602 11 727 11 C855 11 878 20 1000 20 L1000 28 L0 28 Z",
  ],
  [
    "M0 20 C48 20 60 13 145 12 C230 11 244 20 326 20 C400 20 413 10 500 9 C588 8 603 20 680 20 C766 20 780 12 865 12 C939 12 952 20 1000 20 L1000 28 L0 28 Z",
    "M0 20 C55 20 71 11 158 11 C247 11 254 19 334 19 C424 19 432 9 516 10 C605 11 617 20 690 20 C776 20 786 13 870 12 C946 11 960 19 1000 20 L1000 28 L0 28 Z",
  ],
];

export default function SnowCaps({ count, seed = 0, size = "card" }: SnowCapsProps) {
  const moundCount = Math.max(1, Math.min(3, Math.floor(count)));
  const path = DRIFTS[moundCount - 1][Math.abs(seed) % 2];
  const height = size === "small" || size === "row" ? "12px" : "14px";
  const style = { height } as CSSProperties;

  return (
    <span className="snow-cap-layer" aria-hidden="true">
      <svg className="snow-bank" viewBox="0 0 1000 28" preserveAspectRatio="none" style={style} focusable="false">
        <path d={path} fill="#f4f9fd" />
        <path
          d="M0 22 C145 22 172 17 300 18 C430 19 449 23 576 22 C722 21 818 19 1000 22 L1000 28 L0 28 Z"
          fill="#c9dfeb"
          fillOpacity=".46"
        />
      </svg>
    </span>
  );
}
