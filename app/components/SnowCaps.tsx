import type { CSSProperties } from "react";

type SnowCapsProps = {
  count: number;
  seed?: number;
  size?: "card" | "row" | "field" | "small";
};

const DRIFTS = [
  "M2 25 C15 22 18 15 31 14 C43 13 48 20 59 18 C72 16 76 8 90 9 C104 10 107 19 122 18 C137 17 145 10 160 12 C176 14 182 22 198 24 L198 31 L2 31 Z",
  "M2 25 C17 23 23 18 36 17 C49 16 54 10 68 10 C82 10 87 20 103 20 C117 20 123 13 138 13 C153 13 161 22 176 21 C185 21 191 23 198 25 L198 31 L2 31 Z",
  "M2 25 C12 23 21 18 32 19 C45 20 52 12 65 12 C78 12 85 21 98 20 C113 19 121 8 136 9 C152 10 159 21 171 20 C183 19 190 23 198 25 L198 31 L2 31 Z",
  "M2 25 C16 23 22 14 37 14 C51 14 56 21 72 20 C87 19 91 10 107 10 C122 10 128 20 141 20 C158 20 164 14 178 16 C187 18 192 22 198 25 L198 31 L2 31 Z",
];

export default function SnowCaps({ count, seed = 0, size = "card" }: SnowCapsProps) {
  const capCount = Math.max(1, Math.min(4, count));

  return (
    <span className="snow-cap-layer" aria-hidden="true">
      {Array.from({ length: capCount }, (_, index) => {
        const value = Math.imul(seed + 1, 1103515245) + Math.imul(index + 7, 12345);
        const random = ((value >>> 0) % 1000) / 1000;
        const segment = 100 / capCount;
        const widthRange = size === "row" ? [12, 20] : size === "small" ? [18, 28] : size === "field" ? [17, 27] : [20, 30];
        const width = widthRange[0] + random * (widthRange[1] - widthRange[0]);
        const left = Math.min(100 - width, Math.max(0, index * segment + random * Math.max(0, segment - width)));
        const top = index % 2 === 0 ? -2 : 0;
        const style = {
          left: `${left}%`,
          top: `${top}px`,
          width: `${width}%`,
          height: size === "row" ? "15px" : size === "small" ? "13px" : "17px",
          transform: `rotate(${(index + seed) % 2 ? 1.5 : -1.5}deg)`,
        } as CSSProperties;

        return (
          <svg
            key={`${seed}-${index}`}
            className="snow-cap"
            viewBox="0 0 200 32"
            preserveAspectRatio="none"
            style={style}
            focusable="false"
          >
            <path d={DRIFTS[(seed + index) % DRIFTS.length]} fill="#f7fcff" />
            <path
              d="M7 25 C24 22 32 19 49 20 C65 21 75 25 91 24 C109 23 119 19 137 19 C158 19 174 22 193 26 L193 31 L7 31 Z"
              fill="#c8e0ed"
              fillOpacity=".42"
            />
          </svg>
        );
      })}
    </span>
  );
}
