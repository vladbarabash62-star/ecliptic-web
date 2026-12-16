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
      className="holiday-garland fixed left-0 top-[-12px] z-30 h-[clamp(64px,5.5vw,82px)] w-full overflow-visible"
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

      <path d={swagPaths} fill="none" stroke="#173522" strokeWidth="4.5" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <path d={swagPaths} fill="none" stroke="#3d7848" strokeWidth="2.3" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <path d={pineNeedlePaths[0]} fill="none" stroke="#174329" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <path d={pineNeedlePaths[1]} fill="none" stroke="#34734a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <path d={pineNeedlePaths[2]} fill="none" stroke="#78a766" strokeOpacity="0.78" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />

      {bulbs.map((bulb, index) => (
        <g key={`bulb-${index}`} className="holiday-bulb-group" style={{ color: bulb.color, "--bulb-delay": bulb.delay } as CSSProperties}>
          <path d={`M${bulb.x} ${bulb.y - 5}v5`} stroke="#27412c" strokeWidth="1.5" />
          <rect x={bulb.x - 2.4} y={bulb.y - 1.5} width="4.8" height="3.6" rx="1" fill="#27372b" />
          <ellipse className="holiday-bulb" cx={bulb.x} cy={bulb.y + 5} rx="3.5" ry="7" fill="currentColor" />
          <ellipse cx={bulb.x - 1.1} cy={bulb.y + 2.8} rx="0.8" ry="2" fill="#ffffff" fillOpacity="0.82" />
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
