"use client";

import { useEffect, useState } from "react";

type GiftDrop = { id: number; left: number; top: number; palette: number; rotation: number };

const GIFT_PALETTES = [
  { box: "#e21d3d", lid: "#ff4054", ribbon: "#ffd76a" },
  { box: "#087e68", lid: "#10a887", ribbon: "#f5f3e9" },
  { box: "#d89a17", lid: "#f5bf38", ribbon: "#fff4cf" },
];

function Present({ palette }: { palette: number }) {
  const colors = GIFT_PALETTES[palette % GIFT_PALETTES.length];
  return (
    <svg viewBox="0 0 44 44" aria-hidden="true" className="h-9 w-9 sm:h-10 sm:w-10">
      <path d="M8 18h28v20H8z" fill={colors.box} stroke="#fff" strokeOpacity=".72" strokeWidth="1.5" />
      <path d="M6 13h32v8H6z" rx="2" fill={colors.lid} stroke="#fff" strokeOpacity=".8" strokeWidth="1.5" />
      <path d="M19 13h6v25h-6z" fill={colors.ribbon} />
      <path d="M20 13c-8 0-11-3-9-7 2-3 8-1 11 7Zm4 0c8 0 11-3 9-7-2-3-8-1-11 7Z" fill="none" stroke={colors.ribbon} strokeWidth="3.5" strokeLinecap="round" />
      <path d="M21 13h2" stroke="#fff" strokeWidth="1.5" />
    </svg>
  );
}

export default function SantaFlyby() {
  const [flightId, setFlightId] = useState(0);
  const [gifts, setGifts] = useState<GiftDrop[]>([]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let disposed = false;
    let nextId = 0;
    let activeId = 0;
    let firstFlight = 0;
    let interval = 0;
    const giftTimers: number[] = [];

    const startFlight = () => {
      if (disposed) return;
      activeId = ++nextId;
      setFlightId(activeId);

      [3500, 5500, 7500].forEach((delay, index) => {
        const timer = window.setTimeout(() => {
          if (disposed) return;
          const viewportWidth = window.innerWidth;
          const viewportHeight = window.innerHeight;
          const mobile = viewportWidth < 768;
          const sleighWidth = Math.max(260, Math.min(viewportWidth * (mobile ? 0.82 : 0.62), mobile ? 520 : 790));
          const sleighLeft = viewportWidth - ((viewportWidth + sleighWidth) * delay) / 10_000;
          const left = sleighLeft + sleighWidth * 0.88;
          const baseTop = Math.max(mobile ? 95 : 100, Math.min(viewportHeight * (mobile ? 0.21 : 0.19), 185));
          const top = baseTop + sleighWidth * (539 / 1888) * 0.72;
          const id = ++nextId;
          setGifts((current) => [...current.slice(-2), { id, left, top, palette: index, rotation: index % 2 ? -14 : 13 }]);
        }, delay);
        giftTimers.push(timer);
      });
    };

    firstFlight = window.setTimeout(() => {
      startFlight();
      interval = window.setInterval(startFlight, 30_000);
    }, 8000);

    return () => {
      disposed = true;
      window.clearTimeout(firstFlight);
      window.clearInterval(interval);
      giftTimers.forEach(window.clearTimeout);
    };
  }, []);

  return (
    <>
      {flightId > 0 ? (
        <div
          key={flightId}
          className="santa-flyby"
          onAnimationEnd={() => setFlightId((current) => current === flightId ? 0 : current)}
          aria-hidden="true"
        >
          <img src="/holiday-sleigh-white.png" alt="" draggable={false} />
        </div>
      ) : null}
      {gifts.map((gift) => (
        <div
          key={gift.id}
          className="santa-gift-drop"
          style={{ left: `${gift.left}px`, top: `${gift.top}px`, rotate: `${gift.rotation}deg` }}
          onAnimationEnd={() => setGifts((current) => current.filter((item) => item.id !== gift.id))}
          aria-hidden="true"
        >
          <Present palette={gift.palette} />
        </div>
      ))}
    </>
  );
}
