import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { addFallbackAnalyticsEvents } from "../../../lib/analyticsFallbackStore";
import { isExcludedAnalyticsVisitor } from "../../../lib/analyticsExclusions";
import { addCloudflareAnalyticsEvents, hasCloudflareAnalytics } from "../../../lib/cloudflareAnalytics";
import { checkRateLimit, getRedisConfig, redisPipeline } from "../../../lib/security";

export const runtime = "nodejs";

const ANALYTICS_KEY = "ecliptic:analytics:v2:events";
const ANALYTICS_TOTALS_KEY = "ecliptic:analytics:v2:totals";
const ANALYTICS_ACTIONS_KEY = "ecliptic:analytics:v2:actions";
const ANALYTICS_PRODUCTS_KEY = "ecliptic:analytics:v2:products";

type IncomingEvent = {
  type?: string;
  path?: string;
  url?: string;
  title?: string;
  product?: string;
  offer?: string;
  price?: number;
  referralCode?: string;
  authProvider?: string;
  authUserName?: string;
  authUsername?: string;
  time?: string;
  visitorId?: string;
  sessionId?: string;
  referrer?: string;
  language?: string;
  timezone?: string;
  screen?: string;
};

function hashIp(value: string | null) {
  if (!value) return undefined;
  return createHash("sha256").update(value).digest("hex").slice(0, 16);
}

function productSlugFromPath(path: string | undefined) {
  const match = String(path || "").match(/^\/products\/([^/?#]+)/);
  return match ? decodeURIComponent(match[1]).slice(0, 120) : undefined;
}

export async function POST(request: Request) {
  const debugStorage = request.headers.get("x-ecliptic-debug") === "1";
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 32_000) {
    return NextResponse.json({ ok: false, error: "Payload too large" }, { status: 413 });
  }

  const rateLimit = await checkRateLimit("analytics", 5000, 60);
  if (!rateLimit.allowed) {
    return NextResponse.json({ ok: false, error: "Too many requests" }, { status: 429 });
  }

  const payload = (await request.json().catch(() => ({}))) as IncomingEvent | IncomingEvent[];
  const batch = Array.isArray(payload) ? payload : [payload];
  if (!batch.length) return new Response(null, { status: 204 });
  if (batch.length > 40) return NextResponse.json({ ok: false, error: "Batch too large" }, { status: 413 });
  const headerList = await headers();
  const forwardedFor = headerList.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = headerList.get("x-real-ip") || headerList.get("cf-connecting-ip");
  const userAgent = headerList.get("user-agent") || undefined;
  const country = headerList.get("x-vercel-ip-country") || headerList.get("cf-ipcountry") || undefined;
  const region = headerList.get("x-vercel-ip-country-region") || undefined;
  const city = headerList.get("x-vercel-ip-city") || undefined;
  const ipAddress = forwardedFor || realIp || undefined;
  const ipHash = hashIp(forwardedFor || realIp || null);
  const events = batch.flatMap((body) => {
    if (!body || isExcludedAnalyticsVisitor(body.visitorId)) return [];
    const product = body.product ? String(body.product).slice(0, 120) : productSlugFromPath(body.path);
    let type = String(body.type || "unknown").slice(0, 64);
    if (type === "page_view") {
      if (!product) return [];
      type = "product_open";
    }

    return [{
      type,
      path: body.path || "/",
      url: body.url ? String(body.url).slice(0, 600) : undefined,
      title: body.title ? String(body.title).slice(0, 180) : undefined,
      product,
      offer: body.offer,
      price: Number.isFinite(Number(body.price)) ? Number(body.price) : undefined,
      referralCode: body.referralCode ? String(body.referralCode).slice(0, 64) : undefined,
      authProvider: body.authProvider ? String(body.authProvider).slice(0, 40) : undefined,
      authUserName: body.authUserName ? String(body.authUserName).slice(0, 120) : undefined,
      authUsername: body.authUsername ? String(body.authUsername).slice(0, 120) : undefined,
      time: body.time || new Date().toISOString(),
      visitorId: body.visitorId,
      sessionId: body.sessionId,
      referrer: body.referrer,
      language: body.language,
      timezone: body.timezone,
      screen: body.screen,
      ipAddress,
      ipHash,
      country,
      region,
      city,
      userAgent,
    }];
  });
  if (!events.length) return new Response(null, { status: 204 });

  if (hasCloudflareAnalytics()) {
    try {
      await addCloudflareAnalyticsEvents(events);
      return new Response(null, { status: 204 });
    } catch {
      // Continue to the configured fallback store when the analytics Worker is unavailable.
    }
  }

  const commands: unknown[][] = events.flatMap((event) => {
    const rows: unknown[][] = [
      ["LPUSH", ANALYTICS_KEY, JSON.stringify(event)],
      ["HINCRBY", ANALYTICS_TOTALS_KEY, "total", "1"],
      ["HINCRBY", ANALYTICS_ACTIONS_KEY, event.type, "1"],
    ];
    if (event.type === "product_open") rows.push(["HINCRBY", ANALYTICS_TOTALS_KEY, "views", "1"]);
    if (event.type === "buy_click") rows.push(["HINCRBY", ANALYTICS_TOTALS_KEY, "buys", "1"]);
    if (event.type.includes("telegram")) rows.push(["HINCRBY", ANALYTICS_TOTALS_KEY, "telegram", "1"]);
    if (event.type === "product_open" && event.product) rows.push(["HINCRBY", ANALYTICS_PRODUCTS_KEY, event.product, "1"]);
    return rows;
  });

  if (process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN) {
    await addFallbackAnalyticsEvents(events);
    return new Response(null, { status: 204 });
  }

  let redisError = "";

  try {
    const result = await redisPipeline(commands, { timeoutMs: 2500 });
    if (result) return new Response(null, { status: 204 });
  } catch (error) {
    redisError = error instanceof Error ? error.message : "Redis request failed";
    // Fall back below so analytics keeps working even while Redis/env is broken.
  }

  await addFallbackAnalyticsEvents(events);
  if (debugStorage && redisError) console.warn("Analytics Redis fallback:", getRedisConfig() ? redisError : "Redis is not configured");
  return new Response(null, { status: 204 });
}
