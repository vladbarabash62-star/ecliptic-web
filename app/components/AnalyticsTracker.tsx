"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { playButtonHaptic, playBuyHaptic, playFieldHaptic, playLaunchHaptic, playProductHaptic } from "./haptics";

type AnalyticsEvent = {
  type: string;
  path: string;
  url?: string;
  title?: string;
  product?: string;
  offer?: string;
  price?: number;
  referralCode?: string;
  authProvider?: string;
  authUserName?: string;
  authUsername?: string;
  time: string;
  visitorId?: string;
  sessionId?: string;
  referrer?: string;
  language?: string;
  timezone?: string;
  screen?: string;
};

const STORAGE_KEY = "ecliptic_analytics_events_v2";
const VISITOR_KEY = "ecliptic_visitor_id";
const SESSION_KEY = "ecliptic_session_id";
const SITE_VISIT_KEY = "ecliptic_site_visit_recorded_v1";
const AUTH_USER_KEY = "ecliptic_authenticated_user_v1";
const RECOVERY_KEY = "ecliptic_recovered_runtime_error";
const ANALYTICS_BATCH_SIZE = 8;
const ANALYTICS_BATCH_DELAY_MS = 8_000;
const pendingAnalyticsEvents: AnalyticsEvent[] = [];
let analyticsFlushTimer: number | undefined;

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        ready?: () => void;
        expand?: () => void;
        HapticFeedback?: {
          impactOccurred?: (style: "light" | "medium" | "heavy" | "rigid" | "soft") => void;
          selectionChanged?: () => void;
        };
        initDataUnsafe?: {
          user?: {
            id?: number;
            username?: string;
            first_name?: string;
          };
        };
      };
    };
  }
}

function readEvents(): AnalyticsEvent[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  } catch {
    return [];
  }
}

function writeEvent(event: AnalyticsEvent) {
  try {
    const events = readEvents();
    events.push(event);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(events.slice(-700)));
  } catch {
    // Analytics must never break the storefront.
  }
}

function scheduleAnalyticsFlush(delay = ANALYTICS_BATCH_DELAY_MS) {
  if (analyticsFlushTimer !== undefined) return;
  analyticsFlushTimer = window.setTimeout(() => {
    analyticsFlushTimer = undefined;
    flushAnalyticsEvents();
  }, delay);
}

function flushAnalyticsEvents(preferBeacon = false) {
  if (analyticsFlushTimer !== undefined) {
    window.clearTimeout(analyticsFlushTimer);
    analyticsFlushTimer = undefined;
  }
  if (!pendingAnalyticsEvents.length) return;
  const batch = pendingAnalyticsEvents.splice(0, 40);
  const payload = JSON.stringify(batch);
  if (preferBeacon && typeof navigator.sendBeacon === "function") {
    try {
      if (navigator.sendBeacon("/api/analytics", new Blob([payload], { type: "application/json" }))) return;
    } catch {
      // Fall back to fetch below.
    }
  }

  fetch("/api/analytics", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: payload,
    keepalive: true,
  }).then((response) => {
    if (!response.ok) throw new Error("Analytics request failed");
  }).catch(() => {
    pendingAnalyticsEvents.unshift(...batch);
    if (pendingAnalyticsEvents.length > 40) pendingAnalyticsEvents.length = 40;
    scheduleAnalyticsFlush(15_000);
  });
}

function trackEvent(event: AnalyticsEvent) {
  writeEvent(event);
  pendingAnalyticsEvents.push(event);
  if (pendingAnalyticsEvents.length >= ANALYTICS_BATCH_SIZE) flushAnalyticsEvents();
  else scheduleAnalyticsFlush();
}

function getOrCreateId(key: string) {
  let value = "";

  try {
    value = sessionStorage.getItem(key) || localStorage.getItem(key) || "";
  } catch {
    value = "";
  }

  if (!value) {
    value =
      typeof globalThis.crypto?.randomUUID === "function"
        ? globalThis.crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

    try {
      if (key === SESSION_KEY) {
        sessionStorage.setItem(key, value);
      } else {
        localStorage.setItem(key, value);
      }
    } catch {
      // Private/locked storage is fine; keep the in-memory value for this event.
    }
  }

  return value;
}

function enrichEvent(event: Omit<AnalyticsEvent, "visitorId" | "sessionId">) {
  let timezone: string | undefined;
  let storedAuth: { name?: string; username?: string; provider?: string } = {};

  try {
    const parsed = JSON.parse(localStorage.getItem(AUTH_USER_KEY) || "null");
    if (parsed && typeof parsed === "object") storedAuth = parsed;
  } catch {
    storedAuth = {};
  }

  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    timezone = undefined;
  }

  return {
    ...event,
    authProvider: event.authProvider || storedAuth.provider,
    authUserName: event.authUserName || storedAuth.name,
    authUsername: event.authUsername || storedAuth.username,
    url: event.url || window.location.href,
    title: event.title || document.title || undefined,
    visitorId: getOrCreateId(VISITOR_KEY),
    sessionId: getOrCreateId(SESSION_KEY),
    referrer: document.referrer || undefined,
    language: navigator.language,
    timezone,
    screen: window.screen ? `${window.screen.width}x${window.screen.height}` : undefined,
  };
}

function productSlugFromPath(path: string) {
  const match = path.match(/^\/products\/([^/?#]+)/);
  return match ? decodeURIComponent(match[1]) : undefined;
}

function fullCurrentPath() {
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

function cleanReferralCode(value: string | null) {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 32);
}

function referralCodeFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return cleanReferralCode(params.get("use") || params.get("ref"));
}

function playClickHaptic(target: HTMLElement) {
  const hasDirectHaptic = target.closest("[data-haptic-direct='true']");
  const isBuyClick = target.closest("[data-analytics='buy_click']");
  const isProductClick = target.closest("[data-analytics='product_open']");
  const isField = target.closest("input, textarea, select");

  if (hasDirectHaptic) return;

  try {
    if (isField) {
      playFieldHaptic();
      return;
    }

    if (isBuyClick) {
      playBuyHaptic();
      return;
    }

    if (isProductClick) {
      playProductHaptic();
      return;
    }

    playButtonHaptic();
  } catch {
    // Haptics should never block the tap.
  }
}

function isEditableTarget(target: EventTarget | null) {
  const element = target instanceof HTMLElement ? target : null;
  if (!element) return false;

  return Boolean(
    element.closest("input, textarea, select, [contenteditable='true']")
  );
}

function shouldLoadTelegramScript() {
  if (window.Telegram?.WebApp) return false;

  const source = `${window.location.search} ${window.location.hash} ${navigator.userAgent}`.toLowerCase();
  return source.includes("telegram") || source.includes("tgwebapp") || new URLSearchParams(window.location.search).get("app") === "1";
}

function loadTelegramScript() {
  return new Promise<void>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>("script[data-telegram-webapp]");
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => resolve(), { once: true });
      resolve();
      return;
    }

    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-web-app.js";
    script.async = true;
    script.dataset.telegramWebapp = "true";
    script.onload = () => resolve();
    script.onerror = () => resolve();
    document.head.appendChild(script);
  });
}

function recoverFromRuntimeLoadError(error: unknown) {
  const text =
    error instanceof Error
      ? `${error.name} ${error.message} ${error.stack || ""}`
      : String(error || "");

  if (!/ChunkLoadError|Loading chunk|dynamically imported module|Minified React error #418|Hydration failed|server rendered HTML/i.test(text)) {
    return;
  }

  try {
    if (sessionStorage.getItem(RECOVERY_KEY) === "1") return;
    sessionStorage.setItem(RECOVERY_KEY, "1");
  } catch {
    // If storage is blocked, still try a single plain reload.
  }

  const url = new URL(window.location.href);
  url.searchParams.set("_fresh", Date.now().toString(36));
  window.location.replace(url.toString());
}

export default function AnalyticsTracker() {
  const pathname = usePathname();

  useEffect(() => {
    const flushOnHide = () => flushAnalyticsEvents(true);
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") flushAnalyticsEvents(true);
    };
    window.addEventListener("pagehide", flushOnHide);
    document.addEventListener("visibilitychange", flushWhenHidden);
    return () => {
      window.removeEventListener("pagehide", flushOnHide);
      document.removeEventListener("visibilitychange", flushWhenHidden);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const activateTelegram = () => {
      if (cancelled) return;

      try {
        window.Telegram?.WebApp?.ready?.();
        window.Telegram?.WebApp?.expand?.();
      } catch {
        // Telegram bridge is optional outside Telegram.
      }

      document.documentElement.classList.toggle(
        "is-telegram-webapp",
        Boolean(window.Telegram?.WebApp)
      );
    };

    if (shouldLoadTelegramScript()) {
      loadTelegramScript().then(activateTelegram);
    } else {
      activateTelegram();
    }

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (pathname !== "/") return;

    const play = () => {
      window.setTimeout(playLaunchHaptic, 220);
    };
    const timer = window.setTimeout(playLaunchHaptic, 520);
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) play();
    };

    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [pathname]);

  useEffect(() => {
    if (pathname.startsWith("/admin")) return;

    try {
      if (sessionStorage.getItem(SITE_VISIT_KEY) === "1") return;
      sessionStorage.setItem(SITE_VISIT_KEY, "1");
      trackEvent(enrichEvent({
        type: "site_visit",
        path: fullCurrentPath(),
        time: new Date().toISOString(),
      }));
    } catch {
      // Visit analytics is best-effort and must never block the storefront.
    }
  }, [pathname]);

  useEffect(() => {
    let timer: number | undefined;

    const sendProductOpen = () => {
      try {
        const product = productSlugFromPath(pathname);
        if (!product) return;

        trackEvent(enrichEvent({
          type: "product_open",
          path: pathname,
          product,
          time: new Date().toISOString(),
        }));
      } catch {
        // Product open tracking is best-effort.
      }
    };

    try {
      timer = window.setTimeout(sendProductOpen, shouldLoadTelegramScript() ? 300 : 0);
    } catch {
      sendProductOpen();
    }

    return () => {
      if (timer) window.clearTimeout(timer);
    };
  }, [pathname]);

  useEffect(() => {
    const trackPageContext = () => {
      try {
        const fullPath = fullCurrentPath();
        const referralCode = referralCodeFromUrl();

        if (referralCode && window.location.pathname === "/") {
          trackEvent(enrichEvent({
            type: "referral_landing_open",
            path: fullPath,
            referralCode,
            time: new Date().toISOString(),
          }));
          return;
        }

        if (window.location.pathname === "/account" && window.location.hash === "#referral") {
          trackEvent(enrichEvent({
            type: "referral_account_open",
            path: fullPath,
            time: new Date().toISOString(),
          }));
          return;
        }

        if (window.location.pathname === "/account") {
          trackEvent(enrichEvent({
            type: "account_open",
            path: fullPath,
            time: new Date().toISOString(),
          }));
        }
      } catch {
        // Page context analytics is best-effort.
      }
    };

    trackPageContext();
    window.addEventListener("hashchange", trackPageContext);
    return () => window.removeEventListener("hashchange", trackPageContext);
  }, [pathname]);

  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const element = target?.closest<HTMLElement>("[data-analytics]");
      if (!element) return;

      try {
        if (element.dataset.analytics === "product_open") return;

        const href = element instanceof HTMLAnchorElement ? element.getAttribute("href") || "" : "";
        const path = href.startsWith("/") ? href.split("?")[0] : window.location.pathname;
        trackEvent(enrichEvent({
          type: element.dataset.analytics || "click",
          path,
          url: href
            ? new URL(href, window.location.href).toString()
            : window.location.href,
          product: element.dataset.product || productSlugFromPath(path),
          offer: element.dataset.offer,
          price: element.dataset.price ? Number(element.dataset.price) : undefined,
          referralCode: element.dataset.referralCode,
          authProvider: element.dataset.authProvider,
          time: new Date().toISOString(),
        }));
      } catch {
        // Click tracking is best-effort.
      }
    };

    document.addEventListener("click", handleClick);
    return () => document.removeEventListener("click", handleClick);
  }, []);

  useEffect(() => {
    const handleCustomAnalytics = (event: Event) => {
      const detail = (event as CustomEvent<Partial<AnalyticsEvent>>).detail || {};

      try {
        trackEvent(enrichEvent({
          type: String(detail.type || "custom_event").slice(0, 64),
          path: detail.path || fullCurrentPath(),
          url: detail.url || window.location.href,
          title: detail.title || document.title || undefined,
          product: detail.product,
          offer: detail.offer,
          price: detail.price,
          referralCode: detail.referralCode,
          authProvider: detail.authProvider,
          authUserName: detail.authUserName,
          authUsername: detail.authUsername,
          time: detail.time || new Date().toISOString(),
        }));
      } catch {
        // Custom analytics is best-effort.
      }
    };

    window.addEventListener("ecliptic-track-analytics", handleCustomAnalytics);
    return () => window.removeEventListener("ecliptic-track-analytics", handleCustomAnalytics);
  }, []);

  useEffect(() => {
    const handleInteractiveClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const interactive = target?.closest<HTMLElement>("a, button, input, textarea, select, [role='button']");
      if (!interactive) return;

      playClickHaptic(interactive);
    };

    document.addEventListener("click", handleInteractiveClick);
    return () => document.removeEventListener("click", handleInteractiveClick);
  }, []);

  useEffect(() => {
    const blockCopy = (event: ClipboardEvent) => {
      if (!isEditableTarget(event.target)) event.preventDefault();
    };
    const blockSelect = (event: Event) => {
      if (!isEditableTarget(event.target)) event.preventDefault();
    };
    const blockContextMenu = (event: MouseEvent) => {
      if (!isEditableTarget(event.target)) event.preventDefault();
    };

    document.addEventListener("copy", blockCopy);
    document.addEventListener("cut", blockCopy);
    document.addEventListener("selectstart", blockSelect);
    document.addEventListener("contextmenu", blockContextMenu);

    return () => {
      document.removeEventListener("copy", blockCopy);
      document.removeEventListener("cut", blockCopy);
      document.removeEventListener("selectstart", blockSelect);
      document.removeEventListener("contextmenu", blockContextMenu);
    };
  }, []);

  useEffect(() => {
    const handleError = (event: ErrorEvent) => recoverFromRuntimeLoadError(event.error || event.message);
    const handleRejection = (event: PromiseRejectionEvent) => recoverFromRuntimeLoadError(event.reason);

    window.addEventListener("error", handleError);
    window.addEventListener("unhandledrejection", handleRejection);

    return () => {
      window.removeEventListener("error", handleError);
      window.removeEventListener("unhandledrejection", handleRejection);
    };
  }, []);

  return null;
}
