"use client";

import { useEffect, useRef } from "react";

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
      window.cancelAnimationFrame(frame);
      lastFrame = 0;
      if (document.visibilityState === "visible" && !reducedMotion.matches) {
        frame = window.requestAnimationFrame(animate);
      }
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

      const areaCount = Math.round((width * height) / 9800);
      const count = layer === "in-front"
        ? Math.min(230, Math.max(60, areaCount))
        : Math.min(130, Math.max(34, Math.round(areaCount * 0.58)));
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
      if (reducedMotion.matches) {
        context!.clearRect(0, 0, width, height);
        flakes.forEach((flake) => drawFlake(flake, 0));
      }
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
    if (!reducedMotion.matches && document.visibilityState === "visible") {
      frame = window.requestAnimationFrame(animate);
    }
    window.addEventListener("resize", resize, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    reducedMotion.addEventListener("change", onVisibilityChange);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reducedMotion.removeEventListener("change", onVisibilityChange);
    };
  }, [layer]);

  return <canvas ref={canvasRef} aria-hidden="true" className={`winter-snow-canvas winter-snow-${layer}`} />;
}

export default function WinterAtmosphere() {
  return (
    <>
      <SnowLayer layer="behind" />
      <SnowLayer layer="in-front" />
    </>
  );
}
