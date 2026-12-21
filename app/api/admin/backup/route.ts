import { NextResponse } from "next/server";
import JSZip from "jszip";
import { createHash } from "node:crypto";
import { get, list } from "@vercel/blob";
import { readFallbackAnalyticsEvents, summarizeAnalyticsEvents } from "../../../../lib/analyticsFallbackStore";
import { hasCloudflareAnalytics, readCloudflareAnalyticsEvents } from "../../../../lib/cloudflareAnalytics";
import { buildProductStorage, getProducts } from "../../../../lib/productStore";
import type { Product, ProductOffer } from "../../../../lib/products";
import { getSiteSettings } from "../../../../lib/siteSettings";
import { defaultSiteSettings } from "../../../../lib/siteSettingsDefaults";
import { hasCloudflareState, readCloudflareState } from "../../../../lib/cloudflareStateStore";
import { validateAdminRequest } from "../../../../lib/security";
import { getManagerChatId } from "../../../../lib/telegramManagerStore";
import { getTelegramCustomEmojiIds } from "../../../../lib/telegramCustomEmojiStore";
import { TELEGRAM_SHORTHAND_DICTIONARY } from "../../../../lib/telegramShorthand";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SOURCE_ARCHIVE_URL = "https://github.com/vladbarabash62-star/ecliptic-web/archive/refs/heads/main.zip";

function timestampForFile() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function attachmentHeaders(filename: string, contentType: string) {
  return {
    "Content-Type": contentType,
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Cache-Control": "no-store",
  };
}

async function adminDataBackup() {
  const [products, settings, analyticsEvents, customerStore, telegramLogin, managerChat] = await Promise.all([
    getProducts(),
    getSiteSettings().catch(() => defaultSiteSettings),
    hasCloudflareAnalytics() ? readCloudflareAnalyticsEvents() : readFallbackAnalyticsEvents(),
    readCloudflareState("customer-store-v1").catch(() => null),
    readCloudflareState("telegram-login-v1").catch(() => null),
    readCloudflareState("telegram-manager-chat-v1").catch(() => null),
  ]);

  return {
    kind: "ecliptic-admin-backup",
    version: 1,
    generatedAt: new Date().toISOString(),
    site: {
      name: "Ecliptic Store",
      url: "https://www.ecliptic.website",
      sourceArchiveUrl: SOURCE_ARCHIVE_URL,
    },
    settings,
    products,
    productStorage: buildProductStorage(products),
    analytics: {
      summary: summarizeAnalyticsEvents(analyticsEvents),
      events: analyticsEvents,
    },
    customers: {
      store: customerStore,
      telegramLogin,
      managerChat,
    },
  };
}

async function recoverySnapshot() {
  const backup = await adminDataBackup();
  const storage: Record<string, string> = {};
  let cursor: string | undefined;
  while (process.env.BLOB_READ_WRITE_TOKEN) {
    const page = await list({ cursor, limit: 1000 });
    for (const blob of page.blobs) {
      const result = await get(blob.url, { access: "private", useCache: false });
      if (!result || result.statusCode !== 200 || !result.stream) throw new Error("Cannot export " + blob.pathname);
      storage[blob.pathname] = Buffer.from(await new Response(result.stream).arrayBuffer()).toString("base64");
    }
    cursor = page.hasMore ? page.cursor : undefined;
    if (!cursor) break;
  }
  const state: Record<string, unknown> = {};
  if (hasCloudflareState()) {
    const keys = [
      "customer-store-v1", "telegram-login-v1", "telegram-manager-chat-v1",
      "telegram-account-safety-emojis-v1", "telegram-stars-drafts-v1",
      "products-storage", "site-settings",
    ];
    await Promise.all(keys.map(async (key) => {
      state[key] = await readCloudflareState(key);
    }));
  }
  const environment: Record<string, string> = {};
  for (const key of [
    "ADMIN_SECRET_PATH", "ADMIN_PIN", "ADMIN_PASSWORD_HASH", "ADMIN_PASSWORD_SALT",
    "AUTH_SECRET", "CUSTOMER_SESSION_SECRET", "GOOGLE_CLIENT_ID", "NEXT_PUBLIC_GOOGLE_CLIENT_ID",
    "TELEGRAM_BOT_TOKEN", "TELEGRAM_LOGIN_BOT_TOKEN", "TELEGRAM_WEBAPP_BOT_TOKEN",
    "TELEGRAM_WEBHOOK_SECRET", "PAYMENT_TELEGRAM_WEBHOOK_SECRET", "TELEGRAM_MANAGER_CHAT_ID",
    "TELEGRAM_WEBAPP_SHORT_NAME", "NEXT_PUBLIC_TELEGRAM_WEBAPP_SHORT_NAME", "NEXT_PUBLIC_TELEGRAM_LOGIN_BOT_USERNAME",
    "STARS_BOT_TOKEN", "STARS_ADMIN_CHAT_ID", "STARS_WEBHOOK_SECRET", "STARS_DISPATCHER_URL", "STARS_DISPATCHER_SECRET",
    "ADMIN_CHAT_ID", "REFERRAL_MANAGER_CHAT_ID", "GEMINI_API_KEY", "GEMINI_KEY", "GOOGLE_API_KEY", "GEMINI_MODEL",
    "BLOB_STORE_ID", "BLOB_READ_WRITE_TOKEN", "KV_REST_API_URL", "KV_REST_API_TOKEN", "KV_REST_API_READ_ONLY_TOKEN",
    "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "STORAGE_REST_API_URL", "STORAGE_REST_API_TOKEN",
    "STORAGE_REST_URL", "STORAGE_REST_TOKEN", "REDIS_URL", "KV_URL",
    "CLOUDFLARE_ANALYTICS_URL", "CLOUDFLARE_ANALYTICS_SECRET"
  ]) {
    if (process.env[key]) environment[key] = process.env[key]!;
  }
  return { ...backup, storage, state, environment };
}

function restoreReadme() {
  return `Ecliptic Store full backup

Что внутри:
- исходный код сайта;
- backup-data/admin/products-storage.json — текущие товары, варианты, цены, иконки;
- backup-data/admin/site-settings.json — настройки главной страницы;
- backup-data/admin/analytics-events-v2.json — текущая аналитика;
- ecliptic-admin-data.json — полный читаемый экспорт админки.

Как запустить локально:
1. Распакуйте архив.
2. Откройте папку сайта в терминале.
3. Выполните: pnpm install
4. Выполните: pnpm dev
5. Откройте http://localhost:3000

На Windows можно просто запустить START-LOCAL-WINDOWS.bat.

Важно:
- Если запускать локально без Vercel Blob, сайт автоматически читает данные из папки backup-data.
- Поэтому товары и настройки должны открыться такими, какими они были на сайте в момент скачивания бэкапа.
- Для продакшена лучше использовать Vercel и подключенное Blob-хранилище.
`;
}

function windowsStartScript() {
  return `@echo off
cd /d "%~dp0"
echo Starting Ecliptic Store locally...
where pnpm >nul 2>nul
if errorlevel 1 (
  echo pnpm not found, trying corepack...
  corepack enable
)
pnpm install
if errorlevel 1 (
  echo Failed to install dependencies.
  pause
  exit /b 1
)
pnpm dev
pause
`;
}

function extensionFromContentType(contentType: string | null) {
  const type = String(contentType || "").toLowerCase();
  if (type.includes("svg")) return "svg";
  if (type.includes("webp")) return "webp";
  if (type.includes("png")) return "png";
  if (type.includes("jpeg") || type.includes("jpg")) return "jpg";
  return "bin";
}

function extensionFromDataUrl(value: string) {
  const match = value.match(/^data:image\/([a-z0-9.+-]+);base64,/i);
  if (!match) return "bin";
  if (match[1] === "jpeg") return "jpg";
  if (match[1] === "svg+xml") return "svg";
  return match[1];
}

function hashBuffer(buffer: Buffer) {
  return createHash("sha1").update(buffer).digest("hex").slice(0, 16);
}

async function addBackupAsset(zip: JSZip, root: string, value: string, cache: Map<string, string>, origin?: string) {
  if (!value) return value;
  if (cache.has(value)) return cache.get(value) || value;

  try {
    let buffer: Buffer;
    let extension = "bin";

    if (/^data:image\//i.test(value)) {
      const base64 = value.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, "");
      buffer = Buffer.from(base64, "base64");
      extension = extensionFromDataUrl(value);
    } else if (value.startsWith("/backup-assets/") && origin) {
      const response = await fetch(new URL(value, origin), { cache: "no-store" });
      if (!response.ok) return value;
      buffer = Buffer.from(await response.arrayBuffer());
      extension = value.split(".").pop() || "bin";
      const existingPath = `${root}public${value}`;
      zip.file(existingPath, buffer);
      cache.set(value, value);
      return value;
    } else if (/^https?:\/\//i.test(value)) {
      const response = await fetch(value, { cache: "no-store" });
      if (!response.ok) return value;
      buffer = Buffer.from(await response.arrayBuffer());
      extension = extensionFromContentType(response.headers.get("content-type"));
    } else {
      return value;
    }

    if (!buffer.length || buffer.length > 2_500_000) return value;

    const filename = `${hashBuffer(buffer)}.${extension}`;
    const zipPath = `${root}public/backup-assets/${filename}`;
    const publicPath = `/backup-assets/${filename}`;
    zip.file(zipPath, buffer);
    cache.set(value, publicPath);
    return publicPath;
  } catch {
    return value;
  }
}

async function localizeProductAssets(zip: JSZip, root: string, products: Product[], origin?: string) {
  const cache = new Map<string, string>();
  const localized = JSON.parse(JSON.stringify(products)) as Product[];

  for (const product of localized) {
    product.icon = await addBackupAsset(zip, root, product.icon, cache, origin);
    if (product.offerIcon) {
      product.offerIcon = await addBackupAsset(zip, root, product.offerIcon, cache, origin);
    }

    for (const offer of product.offers) {
      if (offer.type === "divider") continue;
      const item = offer as ProductOffer;
      if (item.icon) item.icon = await addBackupAsset(zip, root, item.icon, cache, origin);
    }
  }

  return {
    products: localized,
    assetCount: cache.size,
  };
}

async function fullSiteBackupZip(backup: Awaited<ReturnType<typeof adminDataBackup>>, origin: string) {
  const source = await fetch(SOURCE_ARCHIVE_URL, { cache: "no-store" });
  if (!source.ok) throw new Error("Source archive unavailable");

  const sourceBuffer = Buffer.from(await source.arrayBuffer());
  const zip = await JSZip.loadAsync(sourceBuffer);
  const firstFile = Object.keys(zip.files).find((name) => name.includes("/"));
  const root = firstFile ? firstFile.slice(0, firstFile.indexOf("/") + 1) : "";
  const dataRoot = `${root}backup-data/admin/`;
  const localized = await localizeProductAssets(zip, root, backup.products, origin);
  const localProductStorage = buildProductStorage(localized.products);
  const localBackup = {
    ...backup,
    products: localized.products,
    productStorage: localProductStorage,
    bundledAssets: localized.assetCount,
  };

  zip.file(`${root}ecliptic-admin-data.json`, JSON.stringify(localBackup, null, 2));
  zip.file(`${root}RESTORE-RUN-LOCAL.txt`, restoreReadme());
  zip.file(`${root}START-LOCAL-WINDOWS.bat`, windowsStartScript());
  zip.file(`${dataRoot}products-storage.json`, JSON.stringify(localProductStorage, null, 2));
  zip.file(`${dataRoot}site-settings.json`, JSON.stringify(backup.settings, null, 2));
  zip.file(`${dataRoot}analytics-events-v2.json`, JSON.stringify(backup.analytics.events, null, 2));
  zip.file(`${root}backup-data/customers/store-v1.json`, JSON.stringify(backup.customers.store, null, 2));
  zip.file(`${root}backup-data/customers/telegram-login-v1.json`, JSON.stringify(backup.customers.telegramLogin, null, 2));
  zip.file(`${root}backup-data/customers/telegram-manager-chat-v1.json`, JSON.stringify(backup.customers.managerChat, null, 2));
  zip.file(`${root}BACKUP-MANIFEST.txt`, [
    "Ecliptic Store backup manifest",
    `Generated at: ${backup.generatedAt}`,
    `Products: ${backup.products.length}`,
    `Analytics events: ${backup.analytics.events.length}`,
    `Bundled product images: ${localized.assetCount}`,
    "",
    "This archive intentionally does not include node_modules or .next.",
    "START-LOCAL-WINDOWS.bat installs dependencies and starts the local site.",
    "Product data in backup-data points to bundled /backup-assets files when the image could be downloaded.",
    "",
  ].join("\n"));
  zip.file(`${root}.env.local.example`, [
    "# Локально можно оставить пустым: сайт возьмет данные из backup-data.",
    "# Для продакшена подключите Vercel Blob или задайте BLOB_READ_WRITE_TOKEN.",
    "ADMIN_SECRET_PATH=",
    "ADMIN_PIN=Ecliptic-2706",
    "BLOB_READ_WRITE_TOKEN=",
    "",
  ].join("\n"));

  return await zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
}

export async function GET(request: Request) {
  const authError = await validateAdminRequest(request);
  if (authError) return authError;

  const url = new URL(request.url);
  const type = url.searchParams.get("type") || "admin";
  const stamp = timestampForFile();

  if (type === "bot") {
    const [managerChatId, accountNotice] = await Promise.all([
      getManagerChatId().catch(() => ""),
      getTelegramCustomEmojiIds().catch(() => null),
    ]);
    const backup = {
      kind: "ecliptic-telegram-bot-settings-backup",
      version: 1,
      generatedAt: new Date().toISOString(),
      site: "https://www.ecliptic.website",
      bot: {
        managerUsername: "ecliptic_store_pmr",
        managerChatId: managerChatId || null,
        accountNotice: accountNotice ? {
          emojiIds: accountNotice.ids,
          template: accountNotice.template || null,
          entities: accountNotice.entities || [],
        } : null,
        autoReplyDelayMs: 1000,
        aiSupport: {
          enabled: Boolean(process.env.GEMINI_API_KEY || process.env.GEMINI_KEY || process.env.GOOGLE_API_KEY),
          model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
          apiKeyIncluded: false,
        },
        shorthandDictionary: TELEGRAM_SHORTHAND_DICTIONARY,
      },
      excluded: ["API tokens and secrets", "customer records", "orders", "chat history", "analytics"],
    };
    return new Response(JSON.stringify(backup, null, 2), {
      headers: attachmentHeaders(`ecliptic-telegram-bot-settings-${stamp}.json`, "application/json; charset=utf-8"),
    });
  }

  if (type === "recovery") {
    try {
      return new Response(JSON.stringify(await recoverySnapshot()), {
        headers: attachmentHeaders(`ecliptic-recovery-${stamp}.json`, "application/json; charset=utf-8"),
      });
    } catch {
      return NextResponse.json({ ok: false, error: "Recovery export failed" }, { status: 502 });
    }
  }

  if (type === "site") {
    try {
      const backup = await adminDataBackup();
      const archive = await fullSiteBackupZip(backup, new URL(request.url).origin);

      return new Response(Buffer.from(archive), {
        headers: attachmentHeaders(`ecliptic-full-site-backup-${stamp}.zip`, "application/zip"),
      });
    } catch {
      return NextResponse.json(
        { ok: false, error: "Full site backup unavailable" },
        { status: 502 }
      );
    }
  }

  const backup = await adminDataBackup();
  return new Response(JSON.stringify(backup, null, 2), {
    headers: attachmentHeaders(`ecliptic-admin-data-${stamp}.json`, "application/json; charset=utf-8"),
  });
}
