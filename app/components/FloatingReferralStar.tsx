/* eslint-disable @next/next/no-img-element */
"use client";

import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { getClientCustomerUser } from "../../lib/clientCustomerUser";

type CustomerUser = {
  id: string;
};

type StarPosition = {
  x: number;
  y: number;
  laneId: string;
};

type MotionState = {
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  lastSafeX: number;
  lastSafeY: number;
  scrollOffsetY: number;
  lastScrollY: number;
  nextTargetAt: number;
  lastRecoveryAt: number;
  lastLaneId: string;
  lastFrameAt: number;
  isDragging: boolean;
  inertiaX: number;
  inertiaY: number;
  lastDragX: number;
  lastDragY: number;
  lastDragAt: number;
};

type SafeLane = {
  id: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  weight: number;
};

const BLOCKER_SELECTOR = ".contact-float";

const CONTENT_SELECTOR = [
  ".products-grid",
  ".desktop-trust-panel",
  ".page-intro",
  ".home-reveal--filters",
  ".product-page-enter .product-icon-stage",
  ".product-page-enter h1",
  ".product-page-enter .offer-row",
  ".product-page-enter .category-divider",
].join(",");

function shouldShowOnCurrentPage(path: string) {
  return !path.startsWith("/admin") && !path.startsWith("/api");
}

function overlaps(left: number, top: number, width: number, height: number, rect: DOMRect, gap = 28) {
  return !(
    left + width + gap < rect.left ||
    left > rect.right + gap ||
    top + height + gap < rect.top ||
    top > rect.bottom + gap
  );
}

function visibleRects(selector: string) {
  return Array.from(document.querySelectorAll(selector))
    .filter((element) => !element.closest(".swipe-home-preview"))
    .map((element) => element.getBoundingClientRect())
    .filter((rect) => rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight);
}

function isSafePosition(left: number, top: number, width: number, height: number, blockers?: DOMRect[]) {
  const margin = window.innerWidth < 700 ? 10 : 18;
  const bottomInset = window.innerWidth < 700 ? 22 : 18;
  const effectiveBlockers = window.innerWidth < 760 ? [] : blockers || visibleRects(BLOCKER_SELECTOR);

  if (left < margin || top < 76) return false;
  if (left + width > window.innerWidth - margin) return false;
  if (top + height > window.innerHeight - bottomInset) return false;

  return effectiveBlockers.every((rect) => !overlaps(left, top, width, height, rect));
}

function randomBetween(min: number, max: number) {
  if (max <= min) return min;
  return min + Math.random() * (max - min);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function laneRoot(id: string) {
  return id.split("-")[0] || id;
}

function addSplitLanes(lanes: SafeLane[], id: string, left: number, right: number, top: number, bottom: number, weight: number) {
  if (right <= left || bottom <= top) return;
  const height = bottom - top;
  const minSegment = window.innerWidth < 700 ? 84 : 132;

  if (height < minSegment * 2.6) {
    lanes.push({ id, left, right, top, bottom, weight });
    return;
  }

  const segment = height / 3;
  lanes.push(
    { id: `${id}-top`, left, right, top, bottom: top + segment, weight },
    { id: `${id}-middle`, left, right, top: top + segment, bottom: top + segment * 2, weight },
    { id: `${id}-bottom`, left, right, top: top + segment * 2, bottom, weight }
  );
}

function rectCandidates(width: number, height: number) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = vw < 700 ? 10 : 18;
  const gap = vw < 700 ? 12 : 30;
  const top = vw < 700 ? 78 : 86;
  const bottom = Math.max(top, vh - height - (vw < 700 ? 18 : 20));

  if (vw < 760) {
    return [{
      id: "mobile-free",
      left: margin,
      right: vw - width - margin,
      top,
      bottom,
      weight: 1,
    }];
  }

  const contentRects = visibleRects(CONTENT_SELECTOR);
  const contentLeft = contentRects.length ? Math.min(...contentRects.map((rect) => rect.left)) : vw * 0.24;
  const contentRight = contentRects.length ? Math.max(...contentRects.map((rect) => rect.right)) : vw * 0.76;
  const contentTop = contentRects.length ? Math.min(...contentRects.map((rect) => rect.top)) : vh * 0.32;
  const contentBottom = contentRects.length ? Math.max(...contentRects.map((rect) => rect.bottom)) : vh * 0.72;
  const lanes: SafeLane[] = [];

  const leftRight = contentLeft - gap - width;
  if (leftRight > margin) addSplitLanes(lanes, "left", margin, leftRight, top, bottom, 4);

  const rightLeft = contentRight + gap;
  const rightRight = vw - width - margin;
  if (rightRight > rightLeft) addSplitLanes(lanes, "right", rightLeft, rightRight, top, bottom, 4);

  const topBottom = contentTop - gap - height;
  if (topBottom > top) {
    addSplitLanes(lanes, "top", margin, vw - width - margin, top, topBottom, 2);
  }

  const bottomTop = contentBottom + gap;
  if (bottom > bottomTop) {
    addSplitLanes(lanes, "bottom", margin, vw - width - margin, bottomTop, bottom, 2);
  }

  return lanes;
}

function pickSafePosition(
  width: number,
  height: number,
  previous?: StarPosition,
  mode: "any" | "same-root" | "different-root" = "any"
): StarPosition | null {
  const blockers = window.innerWidth < 760 ? [] : visibleRects(BLOCKER_SELECTOR);
  const lanes = rectCandidates(width, height);
  const previousRoot = previous?.laneId ? laneRoot(previous.laneId) : "";
  let laneChoices = lanes;

  if (previousRoot && mode === "same-root") {
    laneChoices = lanes.filter((lane) => laneRoot(lane.id) === previousRoot);
  }

  if (previousRoot && mode === "different-root" && lanes.length > 1) {
    laneChoices = lanes.filter((lane) => laneRoot(lane.id) !== previousRoot);
  }

  if (!laneChoices.length) laneChoices = lanes;

  const weightedLanes = laneChoices.flatMap((lane) => Array.from({ length: lane.weight }, () => lane));

  for (let attempt = 0; attempt < 130; attempt += 1) {
    const lane = weightedLanes[Math.floor(Math.random() * weightedLanes.length)] || lanes[Math.floor(Math.random() * lanes.length)];
    if (!lane) break;
    const x = Math.round(randomBetween(lane.left, lane.right));
    const y = Math.round(randomBetween(lane.top, lane.bottom));
    const minHorizontalShift = window.innerWidth < 700 ? 70 : 145;
    const minVerticalShift = window.innerWidth < 700 ? 58 : 96;
    if (
      previous &&
      attempt < 95 &&
      Math.abs(previous.x - x) < minHorizontalShift &&
      Math.abs(previous.y - y) < minVerticalShift
    ) {
      continue;
    }
    if (isSafePosition(x, y, width, height, blockers)) {
      if (previous && isSafePosition(previous.x, previous.y, width, height, blockers)) {
        const steps = Math.ceil(Math.hypot(x - previous.x, y - previous.y) / 8);
        let clearPath = true;
        for (let step = 1; step <= steps; step += 1) {
          const progress = step / steps;
          if (!isSafePosition(previous.x + (x - previous.x) * progress, previous.y + (y - previous.y) * progress, width, height, blockers)) {
            clearPath = false;
            break;
          }
        }
        if (!clearPath) continue;
      }
      return { x, y, laneId: lane.id };
    }
  }

  // Never hide the referral control when a page has no free lane.
  const margin = window.innerWidth < 700 ? 10 : 18;
  const top = window.innerWidth < 700 ? 78 : 86;
  const bottomInset = window.innerWidth < 700 ? 22 : 18;
  return {
    x: margin,
    y: Math.max(top, window.innerHeight - height - bottomInset),
    laneId: "fallback-visible",
  };
}

export default function FloatingReferralStar() {
  const pathname = usePathname();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const frameRef = useRef<number | null>(null);
  const isReadyRef = useRef(false);
  const motionRef = useRef<MotionState>({
    x: 18,
    y: 220,
    targetX: 18,
    targetY: 220,
    lastSafeX: 18,
    lastSafeY: 220,
    scrollOffsetY: 0,
    lastScrollY: 0,
    nextTargetAt: 0,
    lastRecoveryAt: 0,
    lastLaneId: "",
    lastFrameAt: 0,
    isDragging: false,
    inertiaX: 0,
    inertiaY: 0,
    lastDragX: 0,
    lastDragY: 0,
    lastDragAt: 0,
  });
  const dragOffsetRef = useRef({ x: 0, y: 0 });
  const dragPointerIdRef = useRef<number | null>(null);
  const draggedRef = useRef(false);
  const suppressClickRef = useRef(false);
  const [user, setUser] = useState<CustomerUser | null>(null);
  const [locationSearch, setLocationSearch] = useState("");
  const [isLocationReady, setIsLocationReady] = useState(false);
  const isVisible = useMemo(() => {
    if (!isLocationReady) return false;
    return shouldShowOnCurrentPage(pathname || "/");
  }, [isLocationReady, pathname]);

  async function refreshUser(force = false) {
    setUser(await getClientCustomerUser(force));
  }

  useEffect(() => {
    const refreshTimer = window.setTimeout(() => void refreshUser(), 0);

    const handleAuthChange = () => void refreshUser(true);
    window.addEventListener("ecliptic-auth-changed", handleAuthChange);
    return () => {
      window.clearTimeout(refreshTimer);
      window.removeEventListener("ecliptic-auth-changed", handleAuthChange);
    };
  }, []);

  useEffect(() => {
    const locationTimer = window.setTimeout(() => {
      setLocationSearch(window.location.search);
      setIsLocationReady(true);
    }, 0);
    return () => window.clearTimeout(locationTimer);
  }, [pathname]);

  useEffect(() => {
    if (!isVisible) return;

    let cancelled = false;
    const motion = motionRef.current;
    isReadyRef.current = false;
    motion.lastLaneId = "";
    motion.nextTargetAt = 0;
    motion.isDragging = false;
    motion.inertiaX = 0;
    motion.inertiaY = 0;
    if (buttonRef.current) {
      buttonRef.current.style.opacity = "0";
      buttonRef.current.style.pointerEvents = "none";
    }
    motion.lastScrollY = window.scrollY;
    motion.lastFrameAt = 0;

    const readSize = () => {
      const rect = buttonRef.current?.getBoundingClientRect();
      return {
        width: Math.max(window.innerWidth < 700 ? 70 : 116, rect?.width || (window.innerWidth < 700 ? 86 : 142)),
        height: Math.max(window.innerWidth < 700 ? 98 : 148, rect?.height || (window.innerWidth < 700 ? 112 : 166)),
      };
    };
    let size = readSize();
    let blockers = window.innerWidth < 760 ? [] : visibleRects(BLOCKER_SELECTOR);
    const measure = () => size;
    const resizeObserver = new ResizeObserver(() => { size = readSize(); });
    if (buttonRef.current) resizeObserver.observe(buttonRef.current);

    const chooseTarget = (force = false) => {
      const { width, height } = measure();
      const laneMode = !motion.lastLaneId || force
        ? "any"
        : Math.random() < 0.66
          ? "same-root"
          : "different-root";
      const picked = pickSafePosition(
        width,
        height,
        isReadyRef.current ? { x: motion.x, y: motion.y, laneId: motion.lastLaneId } : undefined,
        laneMode
      );
      if (!picked) {
        if (buttonRef.current) {
          buttonRef.current.style.opacity = "0";
          buttonRef.current.style.pointerEvents = "none";
        }
        return;
      }

      motion.targetX = picked.x;
      motion.targetY = picked.y;
      motion.lastLaneId = picked.laneId;
      // Keep the motion obvious on a short mobile visit without teleporting the button.
      motion.nextTargetAt = performance.now() + 3000 + Math.random() * 2800;
      if (!isReadyRef.current) {
        motion.x = picked.x;
        motion.y = picked.y;
        motion.lastSafeX = picked.x;
        motion.lastSafeY = picked.y;
        isReadyRef.current = true;
      }
      if (buttonRef.current) buttonRef.current.style.pointerEvents = "auto";
    };

    const onScroll = () => {
      const delta = window.scrollY - motion.lastScrollY;
      motion.lastScrollY = window.scrollY;
      if (Math.abs(delta) < 1) return;
      const limit = window.innerHeight * 0.26;
      motion.scrollOffsetY = Math.max(-limit, Math.min(limit, motion.scrollOffsetY - delta * 0.58));
    };

    const tick = (time: number) => {
      if (cancelled) return;
      const element = buttonRef.current;
      if (!element) {
        frameRef.current = window.requestAnimationFrame(tick);
        return;
      }

      if (motion.isDragging) {
        element.style.left = `${Math.round(motion.x)}px`;
        element.style.top = `${Math.round(motion.y)}px`;
        element.style.opacity = "1";
        frameRef.current = window.requestAnimationFrame(tick);
        return;
      }

      if (motion.lastFrameAt && time - motion.lastFrameAt < 32) {
        frameRef.current = window.requestAnimationFrame(tick);
        return;
      }

      const { width, height } = measure();
      if (!motion.nextTargetAt || time > motion.nextTargetAt) chooseTarget();

      const dt = Math.min(0.04, motion.lastFrameAt ? (time - motion.lastFrameAt) / 1000 : 1 / 60);
      motion.lastFrameAt = time;
      const dx = motion.targetX - motion.x;
      const dy = motion.targetY - motion.y;
      const distance = Math.hypot(dx, dy);
      const travel = Math.min(distance, 52 * dt);
      const margin = window.innerWidth < 700 ? 10 : 18;
      const bottomInset = window.innerWidth < 700 ? 22 : 18;
      const nextX = motion.x + (distance ? dx / distance * travel : 0) + motion.inertiaX * dt;
      let nextY = motion.y + (distance ? dy / distance * travel : 0) + motion.inertiaY * dt + clamp(motion.scrollOffsetY, -70, 70) * dt;
      const minY = 76;
      const maxY = window.innerHeight - height - bottomInset;
      if (nextY <= minY && motion.inertiaY < 0) {
        nextY = minY;
        motion.inertiaY = Math.abs(motion.inertiaY) * 0.42;
      } else if (nextY >= maxY && motion.inertiaY > 0) {
        nextY = maxY;
        motion.inertiaY = -Math.abs(motion.inertiaY) * 0.42;
      }
      if (nextX <= margin && motion.inertiaX < 0) motion.inertiaX = Math.abs(motion.inertiaX) * 0.42;
      if (nextX >= window.innerWidth - width - margin && motion.inertiaX > 0) motion.inertiaX = -Math.abs(motion.inertiaX) * 0.42;
      motion.inertiaX *= Math.exp(-3.8 * dt);
      motion.inertiaY *= Math.exp(-3.2 * dt);
      motion.scrollOffsetY *= Math.exp(-3 * dt);
      if (Math.abs(motion.scrollOffsetY) < 0.25) motion.scrollOffsetY = 0;

      const renderX = clamp(nextX, margin, window.innerWidth - width - margin);
      const renderY = clamp(nextY, 76, window.innerHeight - height - bottomInset);

      if (isSafePosition(renderX, renderY, width, height, blockers)) {
        motion.x = renderX;
        motion.y = renderY;
        motion.lastSafeX = renderX;
        motion.lastSafeY = renderY;
        element.style.left = `${Math.round(renderX)}px`;
        element.style.top = `${Math.round(renderY)}px`;
        element.style.opacity = isReadyRef.current ? "1" : "0";
        element.style.pointerEvents = "auto";
      } else {
        if (time - motion.lastRecoveryAt > 900) {
          chooseTarget();
          motion.lastRecoveryAt = time;
        }
        const currentIsSafe = isSafePosition(motion.x, motion.y, width, height, blockers);
        if (!currentIsSafe) {
          motion.x = renderX;
          motion.y = renderY;
        }
        element.style.left = `${motion.x}px`;
        element.style.top = `${motion.y}px`;
        element.style.opacity = currentIsSafe ? "1" : "0";
        element.style.pointerEvents = currentIsSafe ? "auto" : "none";
      }

      frameRef.current = window.requestAnimationFrame(tick);
    };

    const onResize = () => {
      size = readSize();
      blockers = window.innerWidth < 760 ? [] : visibleRects(BLOCKER_SELECTOR);
      chooseTarget(true);
    };

    const startTimer = window.setTimeout(() => {
      chooseTarget(true);
      frameRef.current = window.requestAnimationFrame(tick);
    }, 180);

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);

    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
      if (frameRef.current) window.cancelAnimationFrame(frameRef.current);
      resizeObserver.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
    };
  }, [isVisible, pathname, locationSearch]);

  function handlePointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    const element = buttonRef.current;
    if (!element) return;

    const rect = element.getBoundingClientRect();
    const motion = motionRef.current;
    motion.isDragging = true;
    motion.targetX = motion.x;
    motion.targetY = motion.y;
    motion.nextTargetAt = Number.POSITIVE_INFINITY;
    motion.inertiaX = 0;
    motion.inertiaY = 0;
    motion.lastDragX = event.clientX;
    motion.lastDragY = event.clientY;
    motion.lastDragAt = performance.now();
    dragOffsetRef.current = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
    dragPointerIdRef.current = event.pointerId;
    draggedRef.current = false;
    element.setPointerCapture?.(event.pointerId);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!motionRef.current.isDragging || dragPointerIdRef.current !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    const element = buttonRef.current;
    if (!element) return;

    const width = element.offsetWidth;
    const height = element.offsetHeight;
    const nextX = clamp(event.clientX - dragOffsetRef.current.x, 10, window.innerWidth - width - 10);
    const nextY = clamp(event.clientY - dragOffsetRef.current.y, 86, window.innerHeight - height - 22);
    const motion = motionRef.current;

    // Dragging follows the finger exactly; releasing must not launch the star.
    motion.inertiaX = 0;
    motion.inertiaY = 0;
    if (Math.abs(nextX - motion.x) > 2 || Math.abs(nextY - motion.y) > 2) draggedRef.current = true;
    motion.x = nextX;
    motion.y = nextY;
    motion.targetX = nextX;
    motion.targetY = nextY;
    motion.lastSafeX = nextX;
    motion.lastSafeY = nextY;
    element.style.left = `${Math.round(nextX)}px`;
    element.style.top = `${Math.round(nextY)}px`;
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLButtonElement>) {
    if (dragPointerIdRef.current !== event.pointerId) return;
    event.stopPropagation();
    const element = buttonRef.current;
    const wasDragged = draggedRef.current;
    motionRef.current.isDragging = false;
    motionRef.current.inertiaX = 0;
    motionRef.current.inertiaY = 0;
    motionRef.current.nextTargetAt = performance.now() + 2500;
    dragPointerIdRef.current = null;
    if (element?.hasPointerCapture?.(event.pointerId)) element.releasePointerCapture(event.pointerId);
    if (wasDragged) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 300);
    }
  }

  function openReferral() {
    if (user) {
      window.location.href = "/account#referral";
      return;
    }
    window.dispatchEvent(new Event("ecliptic-open-auth"));
  }

  if (!isVisible) return null;

  return (
    <button
      ref={buttonRef}
      type="button"
      className="floating-referral-star"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onClick={() => {
        if (suppressClickRef.current) return;
        openReferral();
      }}
      aria-label="Получить звёзды бесплатно"
    >
      <span className="floating-referral-star__image">
        <img src="/referral-star.png" alt="" draggable={false} />
      </span>
      <span className="floating-referral-star__copy">
        <span className="floating-referral-star__label">Получить звёзды</span>
        <span className="floating-referral-star__free">Бесплатно</span>
      </span>
    </button>
  );
}
