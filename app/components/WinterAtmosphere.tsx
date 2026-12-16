"use client";

import { useEffect, useRef, type CSSProperties } from "react";

type SnowLayerProps = { layer: "behind" | "in-front" };

function SnowLayer({ layer }: SnowLayerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d", { alpha: true });
    if (!canvas || !context) return;

    let width = 0;
    let height = 0;
    let frame = 0;
    let lastFrame = 0;
    let flakes: Array<{
      x: number;
      y: number;
      radius: number;
      speed: number;
      drift: number;
      sway: number;
      phase: number;
      rotation: number;
      spin: number;
      alpha: number;
      crystal: boolean;
    }> = [];

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") lastFrame = 0;
    };

    function resize() {
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.25);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas!.width = Math.round(width * pixelRatio);
      canvas!.height = Math.round(height * pixelRatio);
      canvas!.style.width = `${width}px`;
      canvas!.style.height = `${height}px`;
      context!.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

      const areaCount = Math.round((width * height) / 14500);
      const count = layer === "in-front"
        ? Math.min(135, Math.max(42, areaCount))
        : Math.min(76, Math.max(25, Math.round(areaCount * 0.56)));
      flakes = Array.from({ length: count }, () => {
        const size = 0.7 + Math.random() * (layer === "in-front" ? 2.15 : 1.65);
        return {
          x: Math.random() * width,
          y: Math.random() * height,
          radius: size,
          speed: 20 + Math.random() * 46,
          drift: -9 + Math.random() * 18,
          sway: 5 + Math.random() * 17,
          phase: Math.random() * Math.PI * 2,
          rotation: Math.random() * Math.PI,
          spin: (Math.random() - 0.5) * 0.8,
          alpha: 0.17 + Math.random() * (layer === "in-front" ? 0.36 : 0.24),
          crystal: size > (layer === "in-front" ? 1.5 : 1.9) && Math.random() > 0.28,
        };
      });
    }

    function drawFlake(flake: (typeof flakes)[number], delta: number) {
      flake.phase += delta * (0.6 + flake.sway / 18);
      if (!reducedMotion.matches) {
        flake.x += (flake.drift + Math.sin(flake.phase) * flake.sway) * delta;
        flake.y += flake.speed * delta;
        flake.rotation += flake.spin * delta;
      }
      if (flake.y > height + 8) {
        flake.y = -8 - Math.random() * 28;
        flake.x = Math.random() * width;
      }
      if (flake.x < -12) flake.x = width + 8;
      if (flake.x > width + 12) flake.x = -8;

      context!.save();
      context!.translate(flake.x, flake.y);
      context!.rotate(flake.rotation);
      context!.strokeStyle = `rgba(231, 246, 255, ${flake.alpha})`;
      context!.fillStyle = `rgba(244, 250, 255, ${flake.alpha})`;
      context!.lineWidth = Math.max(0.65, flake.radius * 0.42);
      if (flake.crystal) {
        const arm = flake.radius * 1.8;
        context!.beginPath();
        for (let branch = 0; branch < 6; branch += 1) {
          const angle = (Math.PI * branch) / 3;
          const x = Math.cos(angle) * arm;
          const y = Math.sin(angle) * arm;
          context!.moveTo(0, 0);
          context!.lineTo(x, y);
          context!.moveTo(x * 0.56, y * 0.56);
          context!.lineTo(x * 0.35 - y * 0.18, y * 0.35 + x * 0.18);
          context!.moveTo(x * 0.56, y * 0.56);
          context!.lineTo(x * 0.35 + y * 0.18, y * 0.35 - x * 0.18);
        }
        context!.stroke();
      } else {
        context!.beginPath();
        context!.arc(0, 0, flake.radius, 0, Math.PI * 2);
        context!.fill();
      }
      context!.restore();
    }

    function animate(time: number) {
      frame = window.requestAnimationFrame(animate);
      if (document.visibilityState === "hidden" || time - lastFrame < 32) return;
      const delta = lastFrame ? Math.min((time - lastFrame) / 1000, 0.05) : 0.032;
      lastFrame = time;
      context!.clearRect(0, 0, width, height);
      flakes.forEach((flake) => drawFlake(flake, delta));
    }

    resize();
    frame = window.requestAnimationFrame(animate);
    window.addEventListener("resize", resize, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [layer]);

  return <canvas ref={canvasRef} aria-hidden="true" className={`winter-snow-canvas winter-snow-${layer}`} />;
}

const garlandWidth = 1440;
const swagWidth = 180;
const garlandHeight = 190;

function garlandY(x: number) {
  const progress = (x % swagWidth) / swagWidth;
  return 18 + 2 * 154 * progress * (1 - progress);
}

const swagPaths = Array.from({ length: garlandWidth / swagWidth }, (_, index) => {
  const start = index * swagWidth;
  return `M ${start} 18 Q ${start + swagWidth / 2} 154 ${start + swagWidth} 18`;
}).join(" ");

const pineNeedlePaths = [0, 1, 2].map((shade) => {
  const paths: string[] = [];
  for (let x = -4 + shade * 7; x <= garlandWidth + 4; x += 22) {
    const y = garlandY(x);
    const reach = 8 + ((Math.floor(x / 22) + shade) % 3) * 2;
    paths.push(
      `M${x} ${y}l-${reach} -${reach + 3}`,
      `M${x} ${y}l-${Math.max(4, reach - 3)} -${reach + 8}`,
      `M${x} ${y}l${reach} -${reach + 3}`,
      `M${x} ${y}l${Math.max(4, reach - 3)} -${reach + 8}`,
      `M${x - 2} ${y + 1}l-3 7`,
      `M${x + 2} ${y + 1}l3 7`,
    );
  }
  return paths.join(" ");
});

const bulbColors = ["#ff6b6b", "#ffd166", "#7ddf92", "#78d8ff", "#ff91d1"];
const bulbs = Array.from({ length: Math.ceil(garlandWidth / 34) }, (_, index) => {
  const x = 12 + index * 34;
  return {
    x,
    y: garlandY(x) + 11,
    color: bulbColors[index % bulbColors.length],
    delay: `${-((index * 0.37) % 3.8)}s`,
  };
});

function HolidayGarland() {
  return (
    <svg
      aria-hidden="true"
      className="holiday-garland fixed left-0 top-0 z-30 h-[clamp(84px,11vw,172px)] w-full overflow-visible"
      viewBox={`0 0 ${garlandWidth} ${garlandHeight}`}
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id="holiday-frost" x1="0" y1="0" x2="0.2" y2="1">
          <stop offset="0" stopColor="#f5fbff" stopOpacity="0.58" />
          <stop offset="0.38" stopColor="#c8eaff" stopOpacity="0.24" />
          <stop offset="1" stopColor="#c8eaff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="holiday-frost-edge" x1="0" y1="0" x2="0.65" y2="1">
          <stop offset="0" stopColor="#f6fcff" stopOpacity="0.46" />
          <stop offset="0.55" stopColor="#b8e4ff" stopOpacity="0.16" />
          <stop offset="1" stopColor="#c8eaff" stopOpacity="0" />
        </linearGradient>
      </defs>

      <path d={`M0 0H${garlandWidth}V26Q1080 13 720 19T0 26Z`} fill="url(#holiday-frost)" />
      <path d="M0 0H280C222 33 238 65 195 91C161 112 166 145 137 177C113 148 125 120 96 101C69 83 55 123 32 93C17 74 34 42 0 24Z" fill="url(#holiday-frost-edge)" />
      <path d={`M${garlandWidth} 0H${garlandWidth - 280}C${garlandWidth - 222} 33 ${garlandWidth - 238} 65 ${garlandWidth - 195} 91C${garlandWidth - 161} 112 ${garlandWidth - 166} 145 ${garlandWidth - 137} 177C${garlandWidth - 113} 148 ${garlandWidth - 125} 120 ${garlandWidth - 96} 101C${garlandWidth - 69} 83 ${garlandWidth - 55} 123 ${garlandWidth - 32} 93C${garlandWidth - 17} 74 ${garlandWidth - 34} 42 ${garlandWidth} 24Z`} fill="url(#holiday-frost-edge)" />
      <path d="M0 18C40 28 58 41 96 42M0 35C48 43 61 61 97 64M1440 18C1400 28 1382 41 1344 42M1440 35C1392 43 1379 61 1343 64" fill="none" stroke="#e8f7ff" strokeOpacity="0.24" strokeWidth="2" />

      <path d={swagPaths} fill="none" stroke="#132319" strokeOpacity="0.8" strokeWidth="14" strokeLinecap="round" />
      <path d={swagPaths} fill="none" stroke="#2d5736" strokeWidth="8" strokeLinecap="round" />
      <path d={pineNeedlePaths[0]} fill="none" stroke="#174329" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <path d={pineNeedlePaths[1]} fill="none" stroke="#27613b" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d={pineNeedlePaths[2]} fill="none" stroke="#4b8050" strokeOpacity="0.88" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />

      {bulbs.map((bulb, index) => (
        <g key={`bulb-${index}`} className="holiday-bulb-group" style={{ color: bulb.color, "--bulb-delay": bulb.delay } as CSSProperties}>
          <path d={`M${bulb.x} ${bulb.y - 5}v5`} stroke="#27412c" strokeWidth="1.5" />
          <rect x={bulb.x - 2.4} y={bulb.y - 1.5} width="4.8" height="3.6" rx="1" fill="#27372b" />
          <circle className="holiday-bulb" cx={bulb.x} cy={bulb.y + 5} r="4.1" fill="currentColor" />
          <circle cx={bulb.x - 1.1} cy={bulb.y + 3.7} r="1.15" fill="#ffffff" fillOpacity="0.82" />
        </g>
      ))}
    </svg>
  );
}

export default function WinterAtmosphere() {
  return (
    <>
      <SnowLayer layer="behind" />
      <SnowLayer layer="in-front" />
      <HolidayGarland />
    </>
  );
}
