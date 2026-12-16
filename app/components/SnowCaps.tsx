import type { CSSProperties } from "react";

type SnowCapsProps = {
  count: number;
  seed?: number;
  size?: "card" | "row" | "field" | "small";
};

const DRIFTS = [
  "M2 20 C15 18 18 12 31 12 C43 12 48 17 59 15 C72 13 76 7 90 9 C104 11 107 18 122 16 C137 14 145 8 160 11 C176 14 182 19 198 21 L198 27 L2 27 Z",
  "M2 21 C17 19 23 15 36 15 C49 15 54 9 68 10 C82 11 87 18 103 17 C117 16 123 11 138 12 C153 13 161 19 176 18 C185 18 191 20 198 22 L198 27 L2 27 Z",
  "M2 21 C12 20 21 16 32 17 C45 18 52 11 65 12 C78 13 85 18 98 17 C113 16 121 7 136 9 C152 11 159 18 171 17 C183 16 190 20 198 21 L198 27 L2 27 Z",
  "M2 21 C16 20 22 13 37 14 C51 15 56 19 72 17 C87 15 91 9 107 10 C122 11 128 17 141 17 C158 17 164 12 178 15 C187 17 192 20 198 21 L198 27 L2 27 Z",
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
          height: size === "row" ? "10px" : "12px",
          transform: `rotate(${(index + seed) % 2 ? 1.5 : -1.5}deg)`,
        } as CSSProperties;

        return (
          <svg
            key={`${seed}-${index}`}
            className="snow-cap"
            viewBox="0 0 200 28"
            preserveAspectRatio="none"
            style={style}
            focusable="false"
          >
            <path d={DRIFTS[(seed + index) % DRIFTS.length]} fill="#f7fcff" />
            <path
              d="M7 21 C28 18 38 14 54 16 C72 18 80 12 94 12 C111 12 119 18 137 16 C157 13 170 13 192 21"
              fill="none"
              stroke="#cfe8f5"
              strokeOpacity=".65"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        );
      })}
    </span>
  );
}
