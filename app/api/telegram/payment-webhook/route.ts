import { STEAM_PRICE_PER_DOLLAR } from "../../../../lib/steamPricing";
﻿import { after, NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  getManagerChatId,
  rememberBusinessManagerChat,
  rememberManagerChat,
} from "../../../../lib/telegramManagerStore";
import {
  getPendingTelegramOrder,
  clearPendingTelegramOrder,
  claimPaymentNotification,
  releasePaymentNotificationClaim,
  savePendingTelegramOrder,
  type PendingTelegramOrder,
} from "../../../../lib/telegramPendingOrderStore";
import {
  getTelegramAccountNoticeTemplate,
  saveTelegramAccountNoticeTemplateDirect,
} from "../../../../lib/telegramCustomEmojiStore";
import { claimDailyGreeting, claimInactiveChatNotice, claimWelcomeWithin, noteTelegramChatActivity } from "../../../../lib/telegramDailyGreetingStore";
import { markTelegramChatOrder, noteTelegramCustomerMessage } from "../../../../lib/telegramChatHistoryStore";
import { getTelegramProductContext, saveTelegramProductContext } from "../../../../lib/telegramProductContextStore";
import { compactProductCode } from "../../../../lib/orderCode";
import { getProducts } from "../../../../lib/productStore";
import { TELEGRAM_COLLOQUIAL_ALIASES } from "../../../../lib/telegramColloquialAliases";
import { isStandaloneTelegramQuery, matchTelegramAlias, isUnspecifiedAccountRequest } from "../../../../lib/telegramProductMatching";
import { isTelegramNftRequest, TELEGRAM_NFT_ITEMS, telegramNftCaption } from "../../../../lib/telegramNftCatalog";
import type { Product } from "../../../../lib/products";
import { SITE_URL } from "../../../../lib/seo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type TelegramMessage = {
  message_id?: number;
  chat?: { id?: number };
  from?: { id?: number; is_bot?: boolean; username?: string; first_name?: string; last_name?: string };
  sender_business_bot?: { id?: number; username?: string; first_name?: string };
  business_connection_id?: string;
  media_group_id?: string;
  text?: string;
  entities?: Array<{ type?: string; offset?: number; length?: number; custom_emoji_id?: string }>;
  caption?: string;
  sticker?: { file_id: string; is_animated?: boolean; is_video?: boolean };
  photo?: Array<{ file_id: string; width?: number; height?: number }>;
  document?: { file_id: string; mime_type?: string; file_name?: string };
};

type TelegramUpdate = {
  message?: TelegramMessage;
  business_message?: TelegramMessage;
  business_connection?: { id?: string; user_chat_id?: number; is_enabled?: boolean };
  callback_query?: {
    id?: string;
    data?: string;
    from?: { id?: number; username?: string };
    message?: TelegramMessage & { message_id?: number };
  };
};

type TelegramBusinessConnection = {
  id?: string;
  user_chat_id?: number;
  can_reply?: boolean;
};

const BUSINESS_CONNECTION_CACHE_TTL_MS = 10 * 60 * 1000;
const businessConnectionCache = new Map<string, { connection: TelegramBusinessConnection; expiresAt: number }>();
const businessConnectionRequests = new Map<string, Promise<TelegramBusinessConnection | undefined>>();

function token() {
  // All Telegram flows intentionally use one primary bot. Legacy payment-bot
  // tokens are excluded so an old webhook cannot silently create a second bot.
  return process.env.TELEGRAM_LOGIN_BOT_TOKEN
    || process.env.TELEGRAM_BOT_TOKEN
    || process.env.TELEGRAM_WEBAPP_BOT_TOKEN
    || "";
}

async function telegram(method: string, body: Record<string, unknown>) {
  const botToken = token();
  if (!botToken) return null;
  const response = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8_000),
  }).catch(() => null);
  if (!response) {
    console.error("Telegram API request failed", method);
    return null;
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.ok === false) {
    console.error("Telegram API rejected request", method, response.status, payload?.description || "unknown error");
    return null;
  }
  return payload;
}

async function refreshBusinessConnection(connectionId: string) {
  const cached = businessConnectionCache.get(connectionId);
  if (cached && cached.expiresAt > Date.now()) return cached.connection;
  const existing = businessConnectionRequests.get(connectionId);
  if (existing) return existing;

  const request = (async () => {
    const payload = await telegram("getBusinessConnection", { business_connection_id: connectionId });
    const connection = payload?.result as TelegramBusinessConnection | undefined;
    if (connection) businessConnectionCache.set(connectionId, { connection, expiresAt: Date.now() + BUSINESS_CONNECTION_CACHE_TTL_MS });
    return connection;
  })().finally(() => businessConnectionRequests.delete(connectionId));
  businessConnectionRequests.set(connectionId, request);
  return request;
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function sleep(milliseconds: number) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

const DEFAULT_AUTO_REPLY_DELAY_MS = 1000;

async function showTyping(chatId: number, businessConnectionId?: string) {
  await telegram("sendChatAction", {
    chat_id: chatId,
    ...(businessConnectionId ? { business_connection_id: businessConnectionId } : {}),
    action: "typing",
  });
  await sleep(DEFAULT_AUTO_REPLY_DELAY_MS);
}

function isReadyQuickReply(text?: string) {
  return Boolean(text?.trim().match(/^готово\s*✅?$/i));
}

function timeGreetingForManagerReply() {
  const hour = Number(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Chisinau",
    hour: "2-digit",
    hourCycle: "h23",
  }).format(new Date()));
  if (hour >= 6 && hour < 16) return "Хорошего дня!";
  if (hour >= 16) return "Приятного вечера!";
  return "Доброй ночи!";
}

async function sendReadyQuickReplyGreeting(chatId: number, businessConnectionId: string) {
  await showTyping(chatId, businessConnectionId);
  const response = await telegram("sendMessage", {
    chat_id: chatId,
    business_connection_id: businessConnectionId,
    text: timeGreetingForManagerReply(),
  });
  return Boolean(response);
}

function isOutgoingBusinessMessage(message: TelegramMessage) {
  // Telegram echoes messages sent by a connected business bot as business_message
  // updates. They must never be treated as a new customer order.
  return Boolean(message.sender_business_bot || message.from?.is_bot);
}

function isAccountNoticeTemplate(text?: string) {
  return Boolean(text && /Важно!\s*Прочтите\s+перед\s+входом\s+в\s+аккаунт/i.test(text));
}

function isDesiredAccountNoticeTemplate(text?: string) {
  return Boolean(text
    && /Прочтите\s+перед\s+входом\s+в\s+аккаунт/i.test(text)
    && /ключ\s+доступа/i.test(text)
    && /облачн(?:ый|ого)\s+парол/i.test(text)
    && /Не\s+спамьте\s+и\s+не\s+делайте\s+рассылок/i.test(text));
}

function accountNoticeEntities(message: TelegramMessage) {
  return (message.entities || [])
    .filter((entity) => entity.type && Number.isFinite(entity.offset) && Number.isFinite(entity.length))
    .map((entity) => ({
      type: entity.type as string,
      offset: Number(entity.offset),
      length: Number(entity.length),
      ...(entity.custom_emoji_id ? { custom_emoji_id: entity.custom_emoji_id } : {}),
    }));
}

function extractOrderAmount(message: string) {
  const payment = message.match(/К оплате\s*:\s*([^\n]+)/i);
  if (payment?.[1]) return payment[1].trim();
  const fallback = message.match(/(?:оплате|Сумма)\s*:\s*([^\n]+)/i);
  return fallback?.[1]?.trim() || "уточняется";
}

function displayPaymentAmount(amount: string, product?: Product) {
  if (product?.slug !== "sbp-payment") return amount;
  return amount.replace(/\s*р\s*ПМР\b/i, " рублей");
}

function extractOrderField(message: string, field: string) {
  const match = message.match(new RegExp(`${field}\\s*:\\s*([^\\n]+)`, "i"));
  return match?.[1]?.trim() || "не указан";
}

function extractOrderCategory(message: string) {
  const service = extractOrderField(message, "Сервис");
  if (service !== "не указан") return { label: "Сервис", value: service };

  const platform = extractOrderField(message, "Платформа");
  if (platform !== "не указан") return { label: "Сервис", value: platform };

  const game = extractOrderField(message, "Игра");
  if (game !== "не указан") return { label: "Игра", value: game };

  return { label: "Сервис", value: "не указан" };
}

function extractOrderProduct(message: string) {
  const product = extractOrderField(message, "Товар");
  const category = extractOrderCategory(message);
  const region = extractOrderField(message, "Регион");
  if (product !== "не указан") {
    if (category.value.toLowerCase() === "telegram" && region !== "не указан") {
      return `Telegram ${product} ${region}`;
    }
    return product;
  }
  const service = category.value;
  const tariff = extractOrderField(message, "Тариф");
  const period = extractOrderField(message, "Период");
  if (tariff !== "не указан" && period !== "не указан") return `${tariff}, ${period}`;
  if (tariff !== "не указан") return tariff;
  const balance = message.match(/Сумма\s*:\s*([^\n]+)/i)?.[1]?.trim();
  if (balance && /steam/i.test(service)) return `Пополнение баланса ${balance}`;
  const amountLine = message.match(/(Количество золота|Количество монет|Сумма пополнения)\s*:\s*([^\n]+)/i);
  if (amountLine?.[2]) return `${amountLine[1]} ${amountLine[2].trim()}`;
  if (balance) return `Пополнение ${balance}`;
  return service !== "не указан" ? service : "Заказ";
}

function extractOrderCode(message: string) {
  return message.match(/\b(?:E-[A-Z0-9]{5}-(?:\d+|NA)-[A-Z0-9]{4}|ECL-[A-Z0-9]+(?:-[A-Z0-9]+){2,})\b/i)?.[0] || "";
}

function isGreetingText(message: string) {
  const value = message.trim().toLowerCase().replace(/ё/g, "е");
  return /^(привет(?:ствую)?|здравствуйте|здрасьте|здарова|сап|салют|добрый\s+(?:день|вечер|утро)|доброе\s+утро|ку|hello|hi)(?:\s|[!,.?]|$)/i.test(value);
}

function isPaymentDetailsRequest(message: string) {
  const value = normalizeSearchText(message);
  return /(?:куда|как)\s+(?:платить|кидать|переводить|оплачивать)|(?:скиньте|скинь|пришлите|пришли|дайте|дай|отправьте|отправь).{0,24}(?:реквизит|номер|оплат|перевод)|реквизит(?:ы)?/i.test(value);
}

function isQuietHours() {
  const hour = Number(new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Chisinau",
    hour: "2-digit",
    hourCycle: "h23",
    hour12: false,
  }).format(new Date()));
  return hour >= 0 && hour < 8;
}

function normalizeSearchText(value: string) {
  return value.toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9]+/gi, " ").trim();
}

function normalizeProductQuery(value: string) {
  return normalizeSearchText(value)
    .replace(/(^|\s)(?:тг|tg)(?=\s|$)/g, "$1телеграм")
    .replace(/(^|\s)(?:акк|акки|аккаунты?)(?=\s|$)/g, "$1аккаунт")
    .replace(/(^|\s)тк(?=\s|$)/g, "$1телеграм")
    .replace(/(^|\s)зв(?=\s|$)/g, "$1звезды")
    .replace(/(^|\s)бс(?=\s|$)/g, "$1brawl stars")
    .replace(/(^|\s)тгп(?=\s|$)/g, "$1телеграм премиум")
    .replace(/(^|\s)кулю(?=\s|$)/g, "$1куплю")
    .replace(/(^|\s)прем(?=\s|$)/g, "$1премиум")
    .replace(/(^|\s)скоко(?=\s|$)/g, "$1сколько")
    .replace(/(^|\s)скока(?=\s|$)/g, "$1сколько")
    .replace(/(^|\s)скок(?=\s|$)/g, "$1сколько")
    .replace(/(^|\s)по\s*чем(?=\s|$)/g, "$1почем")
    .replace(/(^|\s)спотифай(?=\s|$)/g, "$1spotify")
    .replace(/(^|\s)спотик(?:а|е|у)?(?=\s|$)/g, "$1spotify")
    .replace(/(^|\s)премк(?:а|у|е)?(?=\s|$)/g, "$1премиум")
    .replace(/(^|\s)звезд(?:а|ы|е|у|ой|ами)?(?=\s|$)/g, "$1звезды")
    .replace(/(^|\s)(?:зывызды|заезд|заезды|звездочки|звездочк(?:а|и)|старс)(?=\s|$)/g, "$1звезды")
    .replace(/(^|\s)(?:фри\s*фаер|фрифайер|фрифайр|фрифаир|ff)(?=\s|$)/g, "$1free fire")
    .replace(/(^|\s)(?:стендофф?|стендоф|стендов|станофф|standoff2|so2|stn)(?=\s|$)/g, "$1standoff 2")
    .replace(/(^|\s)(?:роблокс|роблок|рб|rb)(?=\s|$)/g, "$1roblox")
    .replace(/(^|\s)(?:радмир|радмир\s*рп|radmir)(?=\s|$)/g, "$1radmir rp")
    .replace(/(^|\s)(?:амазинг|амазинг\s*рп|amazing)(?=\s|$)/g, "$1amazing rp")
    .replace(/(^|\s)(?:блэк\s*раша|блек\s*раша|блэк\s*руссия|черная\s*россия|чёрная\s*россия|black\s*russia|br)(?=\s|$)/g, "$1black russia")
    .replace(/(^|\s)(?:форнайт|фортнайт)(?=\s|$)/g, "$1fortnite")
    .replace(/(^|\s)(?:чат\s*gpt|чатгпт|чаджипити|чатжпт)(?=\s|$)/g, "$1chatgpt")
    .replace(/(^|\s)(?:майнкрафт|маинкрафт|minecraft)(?=\s|$)/g, "$1minecraft")
    .replace(/\s+/g, " ")
    .trim();
}

function isInstantPurchaseRequest(message: string, product?: Product) {
  if (!product) return false;
  const normalized = normalizeProductQuery(message);
  return /(?:куп(?:лю|ить|и)|заказать|закажи|оформить|оформи|хочу|нужн|пополн|можн)/i.test(normalized);
}

function isContextFollowUp(message: string) {
  const value = normalizeProductQuery(message).replace(/[!?.,]+$/g, "").trim();
  if (!value || value.split(/\s+/).length > 7) return false;
  // A context lookup must still contain a clear commercial request. Neutral
  // replies such as "ок", "да" or "хорошо" must never produce a link.
  return /^(?:сколько(?:\s+стоит)?|почем|цена|ссылк\w*|куп(?:ить|лю)|оформ(?:ить|и)|оплат(?:ить|а)|реквизит\w*|как\s+оплатить|хочу\s+(?:купить|оформить)|(?:кинь|скинь|дай|отправь|пришли)\s+(?:ссылк\w*|реквизит\w*|номер|оплат\w*))(?:\s|$)/i.test(value);
}

function hasProductRequestIntent(message: string) {
  const normalized = normalizeProductQuery(message);
  return /(?:куп(?:лю|ить|и)|заказать|закажи|оформить|оформи|хочу|нужн|пополн|можн|прод(?:ай|ать|аешь|аете|аж[аиу]?)|сколько|стоимость|цена|почем|ссылк|где\s+(?:купить|оформить)|как\s+(?:купить|заказать|оформить))/i.test(normalized);
}

const PRODUCT_REQUEST_ALIASES: Record<string, string[]> = {
  netflix: ["нетфликс", "нетфлик", "netflix"],
  "delta-force": ["дельта", "дельта форс", "delta force", "дф", "df"],
  steam: ["стим", "steam"],
  "telegram-stars": ["телеграм звезд", "телега звезд", "звезд", "звезды", "зывызды", "заезд", "заезды", "звездочки", "stars", "старс", "зв"],
  "telegram-premium": ["телеграм премиум", "телега премиум", "тг прем", "тгп", "tg premium", "tg prem", "премка", "премк", "премиум", "premium"],
  "telegram-accounts": ["телеграм аккаунт", "телеграм аккаунты", "аккаунт телеграм", "аккаунт в телеграм", "аккаунт в телеге", "аккаунт в тг", "аккаунт в тк", "акк в тк", "тг аккаунт", "акк тг", "тг акк", "тг акки", "акк", "акки", "аккаунты", "аккаунт", "tg account", "tg acc"],
  "world-of-tanks": ["танки", "мир танков", "world of tanks", "wot"],
  "chatgpt-plus": ["чатгпт", "чат gpt", "чаджипити", "чатжпт", "chatgpt", "chat gpt"],
  "brawl-stars": ["бс", "бравл", "бравл старс", "бравл стар", "brawl", "brawl stars", "brawl pass", "brawl pass plus", "бравл пасс", "бравл пас"],
  roblox: ["роблокс", "роблок", "роблоксe", "робукс", "робукса", "робуксов", "робуксы", "рб", "rb", "robux"],
  "standoff-2": ["стендофф", "стендоф", "стендов", "станофф", "стано", "standoff", "standoff 2", "standoff2", "stn", "so2"],
  tiktok: ["тик ток", "тикток", "тик ток", "tiktok", "тт"],
  "youtube-premium": ["ютуб", "ютуб премиум", "youtube", "youtube premium"],
  "spotify-premium": ["спотифай", "спотик", "споти", "spotify"],
  "pubg-mobile": ["пабг", "пабджи", "пубг", "pubg", "пабг мобайл"],
  "discord-nitro": ["дискорд", "дискорд нитро", "discord", "discord nitro"],
  "mobile-legends": ["мобайл легендс", "мобайл легенд", "мл", "mobile legends"],
  "clash-of-clans": ["клеш оф кланс", "клаш оф кланс", "кок", "clash of clans", "coc"],
  "clash-royale": ["клеш рояль", "клаш рояль", "clash royale", "cr"],
  "free-fire": ["фрифаер", "фри файер", "фрифайр", "фрифаир", "free fire", "ff"],
  "gta-5-rp-majestic-rp": ["маджестик", "маджестик рп", "majestic", "majestic rp"],
  "radmir-rp": ["радмир", "радмир рп", "radmir", "radmir rp"],
  "amazing-rp": ["амазинг", "амазинг рп", "amazing", "amazing rp"],
  "black-russia": ["блэк раша", "блек раша", "блэк руссия", "черная россия", "чёрная россия", "black russia", "br"],
  "epic-games-topup": ["эпик геймс", "эпик", "epic games"],
  fortnite: ["фортнайт", "форнайт", "fortnite"],
  minecraft: ["майнкрафт", "маинкрафт", "майн", "minecraft", "mc"],
  oxide: ["оксайд", "oxide"],
  "site-topups": [
    "пополнение сайтов",
    "пополнение сайта",
    "пополнение баланса сайта",
    "пополнить баланс на сайте",
    "пополнить баланс сайта",
    "пополнить баланс",
    "донат",
    "донат сайтов",
  ],
  "sbp-payment": ["сбп", "система быстрых платежей"],
  nft: ["нфт", "nft"],
  ton: ["тон", "ton"],
  playstation: ["плейстейшен", "плейстейшн", "playstation"],
  boosty: ["бусти", "boosty"],
  twitch: ["твич", "twitch"],
  "call-of-duty-mobile": ["колда", "код мобайл", "call of duty", "call of duty mobile", "codm"],
};

function levenshteinDistance(left: string, right: string) {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    let diagonal = previous[0];
    previous[0] = row;
    for (let column = 1; column <= right.length; column += 1) {
      const above = previous[column];
      previous[column] = Math.min(
        previous[column] + 1,
        previous[column - 1] + 1,
        diagonal + (left[row - 1] === right[column - 1] ? 0 : 1),
      );
      diagonal = above;
    }
  }
  return previous[right.length];
}

function matchesProductAlias(message: string, alias: string) {
  const normalizedMessage = normalizeProductQuery(message);
  const normalizedAlias = normalizeProductQuery(alias);
  if (!normalizedAlias) return false;
  if (normalizedMessage.includes(normalizedAlias)) return true;

  const aliasTokens = normalizedAlias.split(" ").filter((token) => token.length >= 3);
  if (aliasTokens.length !== 1) return false;
  return normalizedMessage.split(" ").some((token) => {
    if (token.length < 5 || Math.abs(token.length - aliasTokens[0].length) > 2) return false;
    const limit = token.length >= 8 ? 2 : 1;
    return levenshteinDistance(token, aliasTokens[0]) <= limit;
  });
}

function parseOrderCode(orderCode: string) {
  const compact = orderCode.match(/^E-([A-Z0-9]{5})-(\d+|NA)-([A-Z0-9]{4})$/i);
  if (compact) {
    return {
      alias: compact[1].toUpperCase(),
      priceRub: compact[2].toUpperCase() === "NA" ? undefined : Number(compact[2]),
    };
  }

  const legacy = orderCode.match(/^ECL-([A-Z0-9]+)-(?:(\d+)R|NA)-[A-Z0-9]+$/i);
  return legacy
    ? { legacyPrefix: legacy[1].toLowerCase(), priceRub: legacy[2] ? Number(legacy[2]) : undefined }
    : null;
}

type ResolvedOrderPayment = {
  amount: string;
  product?: Product;
  offerLabel?: string;
  sitePrice?: number;
  hasPayment: boolean;
  priceOnly?: boolean;
  quoteOnly?: boolean;
};

const MANAGER_CONTACT_SLUGS = new Set([
  "minecraft",
  "chatgpt-plus",
  "discord-nitro",
  "netflix",
  "epic-games-topup",
  "call-of-duty-mobile",
  "card-withdrawal-rf",
  "card-withdrawal-md",
  "nft",
  "busd",
  "twitch",
  "ton",
]);

function replyPolicy(product?: Product, hasPayment = false) {
  const slug = product?.slug.toLowerCase() || "";
  const hasSellableOffers = Boolean(product?.offers.some((offer) =>
    offer.type !== "divider" && typeof offer.priceRub === "number" && offer.priceRub > 0
  ));

  // A concrete order code with a resolved amount is a payment request even if
  // the catalog lookup is temporarily stale. Keep only explicit manager-only
  // products on the manual-contact path.
  if (hasPayment && (!product || !MANAGER_CONTACT_SLUGS.has(slug))) return "payment" as const;

  // A concrete site offer is always paid through the fixed payment block.
  // Manager-only replies are reserved for products without a selectable price.
  if (MANAGER_CONTACT_SLUGS.has(slug) && !hasSellableOffers) return "manager" as const;
  if (!hasSellableOffers) return "manager" as const;
  return hasPayment ? "payment" as const : "manager" as const;
}

function catalogOfferPrice(product: Product, offer: Extract<Product["offers"][number], { priceRub: number }>) {
  if (product.slug.toLowerCase() === "steam") {
    const dollars = Number(offer.label.match(/(\d+(?:[.,]\d+)?)\s*\$/)?.[1]?.replace(",", "."));
    if (Number.isFinite(dollars) && dollars > 0) return dollars * STEAM_PRICE_PER_DOLLAR;
  }
  return offer.priceRub;
}

async function resolveOrderPayment(orderMessage: string, orderCode: string): Promise<ResolvedOrderPayment> {
  const parsed = parseOrderCode(orderCode);
  if (!parsed) return { amount: "", hasPayment: false };

  const products = await getProducts({ cached: true }).catch(() => []);
  const product = products.find((candidate) => {
    if (parsed.alias) return compactProductCode(candidate.slug) === parsed.alias;
    return candidate.slug.toLowerCase().replace(/[^a-z0-9]/g, "").startsWith(parsed.legacyPrefix || "");
  });
  if (!product) {
    const amount = parsed.priceRub && parsed.priceRub > 0 ? `${parsed.priceRub} р ПМР` : "";
    return { amount, hasPayment: Boolean(amount) };
  }

  const offers = product.offers.filter((offer): offer is Extract<Product["offers"][number], { priceRub: number }> =>
    offer.type !== "divider" && typeof offer.priceRub === "number" && offer.priceRub > 0
  );
  const isDynamicPaymentProduct = product.slug === "sbp-payment" || product.slug === "site-topups";
  if (isDynamicPaymentProduct && parsed.priceRub && parsed.priceRub > 0) {
    return {
      amount: `${parsed.priceRub} р ПМР`,
      product,
      sitePrice: parsed.priceRub,
      hasPayment: true,
    };
  }
  const orderProductText = normalizeProductQuery(extractOrderProduct(orderMessage));
  const offerByLabel = [...offers]
    .sort((left, right) => normalizeProductQuery(right.label).length - normalizeProductQuery(left.label).length)
    .find((candidate) => orderProductText.includes(normalizeProductQuery(candidate.label)));
  const offer = offerByLabel
    || offers.find((candidate) => catalogOfferPrice(product, candidate) === parsed.priceRub)
    || offers.find((candidate) => orderMessage.toLowerCase().includes(candidate.label.toLowerCase()))
    || (offers.length === 1 ? offers[0] : undefined);
  // The order code is the authoritative snapshot of the price selected on the
  // site. The catalog is used only to identify the product and offer label;
  // re-resolving the amount from a changed catalog can select another tariff.
  const orderPrice = offer?.priceRub;
  const resolvedOrderPrice = parsed.priceRub && parsed.priceRub > 0
    ? parsed.priceRub
    : (offer ? catalogOfferPrice(product, offer) : orderPrice);
  if (resolvedOrderPrice) return {
    amount: `${resolvedOrderPrice} р ПМР`,
    product,
    offerLabel: offer?.label,
    sitePrice: resolvedOrderPrice,
    hasPayment: true,
  };

  // A concrete order code already carries the price selected on the site.
  // If the catalog changed after the order was created, keep ordinary paid
  // products on the payment path instead of falling back to a manager reply.
  // Manager-only products remain intentionally manual.
  if (parsed.priceRub && parsed.priceRub > 0 && !MANAGER_CONTACT_SLUGS.has(product.slug.toLowerCase())) {
    return {
      amount: `${parsed.priceRub} р ПМР`,
      product,
      sitePrice: parsed.priceRub,
      hasPayment: true,
    };
  }

  return { amount: "", product, hasPayment: false };
}

function offerQuantity(label: string) {
  const quantity = label.match(/\d+(?:[.,]\d+)?/)?.[0];
  return quantity ? Number(quantity.replace(",", ".")) : 0;
}

function chooseBudgetBundle(
  offers: Array<Extract<Product["offers"][number], { priceRub: number }>>,
  budgetPmr: number
) {
  const limit = Math.floor(budgetPmr);
  if (limit <= 0) return undefined;

  type Bundle = { stars: number; cost: number; labels: string[] };
  const bestByCost: Array<Bundle | undefined> = Array.from({ length: limit + 1 });
  bestByCost[0] = { stars: 0, cost: 0, labels: [] };

  for (let cost = 0; cost <= limit; cost += 1) {
    const current = bestByCost[cost];
    if (!current) continue;
    for (const offer of offers) {
      const nextCost = cost + offer.priceRub;
      const quantity = offerQuantity(offer.label);
      if (nextCost > limit || quantity <= 0) continue;
      const candidate: Bundle = {
        stars: current.stars + quantity,
        cost: nextCost,
        labels: [...current.labels, offer.label],
      };
      const existing = bestByCost[nextCost];
      if (!existing || candidate.stars > existing.stars) bestByCost[nextCost] = candidate;
    }
  }

  const best = bestByCost.filter((bundle): bundle is Bundle => Boolean(bundle)).reduce<Bundle | undefined>(
    (currentBest, candidate) => {
      if (!currentBest || candidate.stars > currentBest.stars) return candidate;
      if (candidate.stars === currentBest.stars && candidate.cost > currentBest.cost) return candidate;
      return currentBest;
    },
    undefined
  );
  if (!best || best.labels.length === 0) return undefined;

  const labels = best.labels.reduce<string[]>((result, label) => {
    const index = result.findIndex((entry) => entry === label);
    if (index === -1) result.push(label);
    return result;
  }, []);
  const labelCounts = labels.map((label) => {
    const count = best.labels.filter((entry) => entry === label).length;
    return count > 1 ? `${label} x${count}` : label;
  });
  return { label: labelCounts.join(" + "), priceRub: best.cost };
}

async function resolveProductRequest(orderMessage: string): Promise<ResolvedOrderPayment> {
  // Product names can appear in ordinary conversation. Never turn a casual
  // mention into a catalog link or payment flow without a clear request.
  const hasIntent = hasProductRequestIntent(orderMessage);
  const standalone = !hasIntent && isStandaloneTelegramQuery(orderMessage, [
    ...Object.values(TELEGRAM_COLLOQUIAL_ALIASES).flat(),
    ...Object.values(PRODUCT_REQUEST_ALIASES).flat(),
  ]);
  if (!hasIntent && !standalone) return { amount: "", hasPayment: false };
  const normalizedMessage = normalizeProductQuery(orderMessage);
  const isPriceQuestion = /(сколько\s+(?:стоит|стоят|это|будет|нужно|нужен|выходит)|сколько\s+.+?\s+сто(?:ит|ят)|какая\s+цена|стоимость|почем|цена|во\s+сколько)/i.test(normalizedMessage);

  // Bot traffic must use the short-lived catalog cache. A live Cloudflare
  // state read can take several seconds or fail during a cold start; an empty
  // result here makes the bot look random even though the catalog is healthy.
  const products = await getProducts({ cached: true }).catch(() => []);
  const matchedProducts = products.map((product) => {
    const aliases = [
      product.name,
      product.slug.replace(/[-_]+/g, " "),
      ...(PRODUCT_REQUEST_ALIASES[product.slug] || []),
      ...(TELEGRAM_COLLOQUIAL_ALIASES[product.slug] || []),
    ];
    const matchedAlias = matchTelegramAlias(orderMessage, aliases);
    return matchedAlias ? { product, matchedAlias } : null;
  })
    .filter((entry): entry is { product: Product; matchedAlias: { alias: string; score: number } } => Boolean(entry))
    .sort((left, right) => right.matchedAlias.score - left.matchedAlias.score);

  for (const { product } of matchedProducts) {
    if (standalone) return { amount: "", product, hasPayment: false, priceOnly: true };

    const offers = product.offers.filter((offer): offer is Extract<Product["offers"][number], { priceRub: number }> =>
      offer.type !== "divider" && typeof offer.priceRub === "number" && offer.priceRub > 0
    );
    if (product.slug === "sbp-payment") {
      const rublesMatch = normalizedMessage.match(/(\d+(?:[.,]\d+)?)\s*(?:р|руб|рубл(?:ь|я|ей)|рублей)/i);
      const rubles = rublesMatch ? Number(rublesMatch[1].replace(",", ".")) : 0;
      if (Number.isFinite(rubles) && rubles > 0) {
        const pmr = Math.round(rubles * 0.3 * 100) / 100;
        const displayPmr = Number.isInteger(pmr) ? String(pmr) : pmr.toFixed(2).replace(/0+$/, "");
        return {
          amount: `${displayPmr} рублей`,
          product,
          sitePrice: pmr,
          hasPayment: true,
          priceOnly: true,
        };
      }
    }
    const budgetMatch = product.slug === "telegram-stars"
      ? normalizedMessage.match(/(?:на|за)\s+(\d+(?:[.,]\d+)?)\s*(?:р|руб|рубл(?:ь|я|ей))/i)
      : null;
    const budgetPmr = budgetMatch ? Number(budgetMatch[1].replace(",", ".")) : undefined;
    const messageQuantities = normalizedMessage.match(/\d+(?:[.,]\d+)?/g) || [];
    const hasOfferQualifier = messageQuantities.length > 0
      || /(месяц|месяч|год|индивидуал|семейн|регион|вход|логин|росси|украин|другой регион|pass|пасс)/i.test(normalizedMessage);
    const budgetBundle = budgetPmr && budgetPmr > 0
      ? chooseBudgetBundle(offers, budgetPmr)
      : undefined;
    const textualOffer = [...offers]
      .sort((left, right) => normalizeProductQuery(right.label).length - normalizeProductQuery(left.label).length)
      .find((candidate) => matchesProductAlias(normalizedMessage, candidate.label));
    const requestedStars = product.slug === "telegram-stars"
      ? messageQuantities.map((value) => Number(value.replace(",", "."))).find((value) => value > 0)
      : undefined;
    const nearestStarsOffer = requestedStars
      ? [...offers]
        .filter((candidate) => offerQuantity(candidate.label) >= requestedStars)
        .sort((left, right) => offerQuantity(left.label) - offerQuantity(right.label))[0]
      : undefined;
    const offer = budgetBundle ? undefined : textualOffer || offers.find((candidate) => {
      const quantityTokens = candidate.label.match(/\d+(?:[.,]\d+)?/g) || [];
      return quantityTokens.some((token) => messageQuantities.some(
        (messageQuantity) => Number(messageQuantity.replace(",", ".")) === Number(token.replace(",", "."))
      ));
    }) || nearestStarsOffer
      || (hasOfferQualifier && offers.length === 1 ? offers[0] : undefined);
    if (!budgetBundle && !offer) {
      // A recognized product name is enough to return its canonical page link,
      // even when the customer did not include the word "купить".
      return { amount: "", product, hasPayment: false, priceOnly: true };
    }

    // Never recalculate a price from the customer's wording. Both a concrete
    // offer and a Telegram Stars bundle are composed from current site offers.
    const paymentPrice = budgetBundle?.priceRub ?? offer?.priceRub;
    const resolvedPaymentPrice = offer ? catalogOfferPrice(product, offer) : paymentPrice;
    const offerLabel = budgetBundle?.label || offer?.label;

    return {
      amount: `${resolvedPaymentPrice} р ПМР`,
      product,
      offerLabel,
      sitePrice: resolvedPaymentPrice,
      hasPayment: true,
      priceOnly: isPriceQuestion,
      quoteOnly: isPriceQuestion && hasOfferQualifier,
    };
  }

  return { amount: "", hasPayment: false };
}

let nftFileIds: string[] | undefined;
const scheduledNftMessages = new Map<string, number>();

async function sendNftAlbum(chatId: number, businessConnectionId?: string) {
  const business = businessConnectionId ? { business_connection_id: businessConnectionId } : {};
  const media = TELEGRAM_NFT_ITEMS.map((_, index) => ({ type: "photo", media: nftFileIds?.[index] || ("attach://nft" + index), ...(index === 0 ? { caption: telegramNftCaption(), parse_mode: "HTML" } : {}) }));
  if (nftFileIds) return Boolean(await telegram("sendMediaGroup", { chat_id: chatId, ...business, media }));
  const botToken = token();
  if (!botToken) return false;
  try {
    const form = new FormData();
    form.set("chat_id", String(chatId));
    if (businessConnectionId) form.set("business_connection_id", businessConnectionId);
    form.set("media", JSON.stringify(media));
    const files = await Promise.all(TELEGRAM_NFT_ITEMS.map(({ image }) => readFile(join(process.cwd(), "public", "nft", image))));
    files.forEach((file, index) => form.set("nft" + index, new Blob([new Uint8Array(file)], { type: "image/jpeg" }), TELEGRAM_NFT_ITEMS[index].image));
    const response = await fetch("https://api.telegram.org/bot" + botToken + "/sendMediaGroup", { method: "POST", body: form, signal: AbortSignal.timeout(30000) });
    const payload = await response.json() as { ok?: boolean; result?: Array<{ photo?: Array<{ file_id?: string }> }> };
    if (!response.ok || !payload.ok) return false;
    const ids = payload.result?.map((item) => item.photo?.at(-1)?.file_id);
    if (ids?.length === TELEGRAM_NFT_ITEMS.length && ids.every((id): id is string => Boolean(id))) nftFileIds = ids;
    return true;
  } catch {
    // Telegram may have accepted the album before a timeout. Never send a second price message.
    console.error("Telegram NFT album delivery failed");
    return false;
  }
}

function scheduleNftAlbum(chatId: number, messageId?: number, businessConnectionId?: string) {
  const key = typeof messageId === "number" ? [businessConnectionId || "bot", chatId, messageId].join(":") : "";
  const now = Date.now();
  if (key && (scheduledNftMessages.get(key) || 0) > now) return;
  if (scheduledNftMessages.size > 5000) {
    for (const [id, expires] of scheduledNftMessages) if (expires <= now) scheduledNftMessages.delete(id);
    if (scheduledNftMessages.size > 5000) scheduledNftMessages.delete(scheduledNftMessages.keys().next().value!);
  }
  if (key) scheduledNftMessages.set(key, now + 600000);
  after(async () => {
    if (!(await sendNftAlbum(chatId, businessConnectionId))) console.error("Telegram NFT album delivery was not confirmed");
  });
}

async function sendPriceAnswer(
  chatId: number,
  payment: ResolvedOrderPayment,
  businessConnectionId?: string
) {
  if (!payment.product) return false;
  await showTyping(chatId, businessConnectionId);
  const productUrl = `${SITE_URL}/products/${encodeURIComponent(payment.product.slug)}`;
  const linkLabel = payment.product.slug === "telegram-stars"
    ? "Купить звёзды"
    : `Купить ${payment.product.name}`;
  const text = payment.priceOnly && !payment.quoteOnly
    ? `<b><a href="${productUrl}">${escapeHtml(linkLabel)}</a></b>`
    : payment.offerLabel && payment.amount
      ? `<b>${escapeHtml(payment.product.name)}</b>\n<b>${escapeHtml(payment.offerLabel)}</b>\n\n<b>Стоимость: ${escapeHtml(payment.amount)}</b>\n\n<b><a href="${productUrl}">${escapeHtml(linkLabel)}</a></b>`
      : "";
  if (!text) return false;
  const response = await telegram("sendMessage", {
    chat_id: chatId,
    ...(businessConnectionId ? { business_connection_id: businessConnectionId } : {}),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    text,
  });
  return Boolean(response);
}

async function sendOrderInstructions(
  chatId: number,
  orderMessage: string,
  businessConnectionId?: string,
  paymentAmount?: string,
  hasPayment = false,
  productData?: Product,
  offerLabel?: string,
  suppressWelcome = false,
  replyNotBefore?: number
) {
  if (replyNotBefore !== undefined) {
    const remaining = replyNotBefore - Date.now();
    if (remaining > 0) await sleep(remaining);
  } else {
    await showTyping(chatId, businessConnectionId);
  }
  const category = extractOrderCategory(orderMessage);
  const product = extractOrderProduct(orderMessage);
  const displayCategory = category.value === "не указан" ? productData?.name || category.value : category.value;
  const displayProduct = product === "Заказ" ? offerLabel || productData?.name || product : product;
  const policy = replyPolicy(productData, hasPayment);
  const isTelegramAccount = displayCategory.trim().toLowerCase() === "telegram" && /аккаунт/i.test(displayProduct);
  const fallbackAccountSafetyNotice = isTelegramAccount
    ? [
        "❗️ <b>Важно! Прочтите перед входом в аккаунт</b> ❗️",
        "",
        "После передачи аккаунта <b>ответственность за его дальнейшее использование несете только вы.</b>",
        "",
        "<b>Обязательно:</b>",
        "",
        "⏳ <b>Первые 48 часов</b> минимизируйте  действия в аккаунте.",
        "",
        "🛡 <b>Установите ключ доступа</b> (физический или виртуальный)",
        "",
        "😎 <b>Включите облачный пароль</b> для защиты аккаунта",
        "",
        "❌ <b>Не спамьте и не делайте рассылок</b>",
        "",
        "❗️ При нарушении правил мы не несём ответственности за блокировки, ограничения и сохранность аккаунта. Дополнительно.",
      ].join("\n")
    : "";
  const welcomeText = "<b>Здравствуйте, добро пожаловать в Ecliptic Store!</b>";
  const workingHoursNotice = isQuietHours()
    ? [
        "",
        "<b>Рабочее время: с 08:00 до 00:00.</b>",
        "<b>В нерабочее время могу ответить не сразу, так как отдыхаю.</b>",
      ].join("\n")
    : "";
  if (policy === "manager") {
    const response = await telegram("sendMessage", {
      chat_id: chatId,
      ...(businessConnectionId ? { business_connection_id: businessConnectionId } : {}),
      parse_mode: "HTML",
      text: suppressWelcome
        ? `<b>В ближайшее время с вами свяжется менеджер.</b>${workingHoursNotice}`
        : `${welcomeText}\n\n<b>В ближайшее время с вами свяжется менеджер.</b>${workingHoursNotice}`,
    });
    return Boolean(response);
  }
  const paymentLines = [
    `<b>${category.label}: ${escapeHtml(displayCategory)}</b>`,
    `<b>Товар: ${escapeHtml(displayProduct)}</b>`,
    "",
    "<b>Реквизиты для оплаты переводилкой:</b>",
    "",
    "<b>Номер получателя: <code>77534682</code></b>",
    "<b>Получатель: Владислав Б</b>",
    `<b>Сумма к оплате: ${escapeHtml(displayPaymentAmount(paymentAmount || extractOrderAmount(orderMessage), productData))}</b>`,
  ];
  if (productData?.slug.toLowerCase() === "world-of-tanks") {
    paymentLines.push("", "<b>После оплаты отправьте данные вашего аккаунта: логин и пароль.</b>");
  } else {
    paymentLines.push("", "<b>После оплаты отправьте сюда скриншот операции.</b>");
  }
  if (workingHoursNotice) paymentLines.push(workingHoursNotice);
  const paymentText = paymentLines.join("\n");
  if (suppressWelcome) {
    const response = await telegram("sendMessage", {
      chat_id: chatId,
      ...(businessConnectionId ? { business_connection_id: businessConnectionId } : {}),
      parse_mode: "HTML",
      text: paymentText,
    });
    if (!response || !isTelegramAccount) return Boolean(response);
    const customTemplate = await getTelegramAccountNoticeTemplate();
    const notice = customTemplate && isDesiredAccountNoticeTemplate(customTemplate.text)
      ? customTemplate
      : { text: fallbackAccountSafetyNotice, entities: [] };
    const noticeResponse = await telegram("sendMessage", {
      chat_id: chatId,
      ...(businessConnectionId ? { business_connection_id: businessConnectionId } : {}),
      text: notice.text,
      ...(notice.entities.length ? { entities: notice.entities } : { parse_mode: "HTML" }),
    });
    return Boolean(noticeResponse);
  }
  await telegram("sendMessage", {
    chat_id: chatId,
    ...(businessConnectionId ? { business_connection_id: businessConnectionId } : {}),
    parse_mode: "HTML",
    text: welcomeText,
  });

  // The payment details follow immediately after the short greeting delay.
  const response = await telegram("sendMessage", {
    chat_id: chatId,
    ...(businessConnectionId ? { business_connection_id: businessConnectionId } : {}),
    parse_mode: "HTML",
    text: paymentText,
  });
  if (!response || !isTelegramAccount) return Boolean(response);
  const customTemplate = await getTelegramAccountNoticeTemplate();
  const notice = customTemplate && isDesiredAccountNoticeTemplate(customTemplate.text)
    ? customTemplate
    : { text: fallbackAccountSafetyNotice, entities: [] };
  const noticeResponse = await telegram("sendMessage", {
    chat_id: chatId,
    ...(businessConnectionId ? { business_connection_id: businessConnectionId } : {}),
    text: notice.text,
    ...(notice.entities.length ? { entities: notice.entities } : { parse_mode: "HTML" }),
  });
  return Boolean(noticeResponse);
}

async function sendDailyGreeting(chatId: number, businessConnectionId?: string) {
  const text = "Здравствуйте, добро пожаловать в Ecliptic Store. Напишите, какой товар или услугу вы хотите оформить.";
  await showTyping(chatId, businessConnectionId);
  const response = await telegram("sendMessage", {
    chat_id: chatId,
    ...(businessConnectionId ? { business_connection_id: businessConnectionId } : {}),
    text,
  });
  return Boolean(response);
}

async function sendQuietHoursNotice(chatId: number, businessConnectionId?: string) {
  const text = "Здравствуйте! Сейчас нерабочее время. Рабочее время — с 08:00 до 00:00. Я могу не ответить сразу, потому что отдыхаю. Напишите свой вопрос или заказ — отвечу в рабочее время. Спасибо за понимание!";
  const response = await telegram("sendMessage", {
    chat_id: chatId,
    ...(businessConnectionId ? { business_connection_id: businessConnectionId } : {}),
    text,
  });
  return Boolean(response);
}

type PaymentAttachment = { kind: "photo" | "document"; fileId: string };

const paymentBatches = new Map<string, PaymentAttachment[]>();
const paymentBatchJobs = new Map<string, Promise<boolean>>();

async function notifyManagerAboutPayment(
  message: TelegramMessage,
  pending: PendingTelegramOrder,
  attachments: PaymentAttachment[] = []
) {
  const managerChatId = await getManagerChatId();
  const customerChatId = Number(message.chat?.id);
  if (!managerChatId || !Number.isFinite(customerChatId)) return false;

  const sender = [message.from?.first_name, message.from?.last_name].filter(Boolean).join(" ") || "не указано";
  const username = message.from?.username ? `@${message.from.username}` : "не указан";
  const category = extractOrderCategory(pending.orderMessage);
  const managerText = [
    "💳 <b>Клиент отправил скриншот оплаты</b>",
    "",
    `Клиент: <b>${escapeHtml(sender)}</b>`,
    `Telegram: <b>${escapeHtml(username)}</b>`,
    `Chat ID: <code>${customerChatId}</code>`,
    `${category.label}: <b>${escapeHtml(category.value)}</b>`,
    `Товар: <b>${escapeHtml(extractOrderProduct(pending.orderMessage))}</b>`,
    `Сумма: <b>${escapeHtml(pending.amount)}</b>`,
  ].join("\n");
  const callbackBase = [String(customerChatId), pending.businessConnectionId || ""].filter(Boolean).join(":");
  const replyMarkup = {
    inline_keyboard: [[
      { text: "✅ Подтвердить оплату", callback_data: `pay:approve:${callbackBase}` },
      { text: "❌ Отклонить", callback_data: `pay:reject:${callbackBase}` },
    ]],
  };

  const attachmentKind = attachments[0]?.kind;
  if (attachments.length > 1 && attachmentKind && attachments.every((item) => item.kind === attachmentKind)) {
    const media = attachments.slice(0, 10).map((item, index) => ({
      type: attachmentKind,
      media: item.fileId,
      ...(index === 0 ? { caption: managerText, parse_mode: "HTML" } : {}),
    }));
    const album = await telegram("sendMediaGroup", {
      chat_id: managerChatId,
      media,
    });
    const firstMessageId = album?.result?.[0]?.message_id;
    if (!firstMessageId) return false;
    const edited = await telegram("editMessageReplyMarkup", {
      chat_id: managerChatId,
      message_id: firstMessageId,
      reply_markup: replyMarkup,
    });
    return Boolean(edited);
  }

  if (message.photo?.length) {
    const largest = message.photo[message.photo.length - 1];
    return Boolean(await telegram("sendPhoto", {
      chat_id: managerChatId,
      photo: largest.file_id,
      caption: managerText,
      parse_mode: "HTML",
      reply_markup: replyMarkup,
    }));
  }

  if (message.document?.file_id) {
    return Boolean(await telegram("sendDocument", {
      chat_id: managerChatId,
      document: message.document.file_id,
      caption: managerText,
      parse_mode: "HTML",
      reply_markup: replyMarkup,
    }));
  }

  return false;
}

async function queuePaymentScreenshot(message: TelegramMessage, pending: PendingTelegramOrder) {
  const customerChatId = String(message.chat?.id || "");
  const key = `${customerChatId}:${pending.orderCode}`;
  const attachments = paymentBatches.get(key) || [];
  const nextAttachment = message.photo?.length
    ? { kind: "photo" as const, fileId: message.photo[message.photo.length - 1].file_id }
    : message.document?.file_id
      ? { kind: "document" as const, fileId: message.document.file_id }
      : null;
  if (!nextAttachment) return false;
  if (!attachments.some((item) => item.fileId === nextAttachment.fileId)) attachments.push(nextAttachment);
  paymentBatches.set(key, attachments);

  const existingJob = paymentBatchJobs.get(key);
  if (existingJob) return existingJob;

  const job = (async () => {
    // Telegram sends album items almost together. Keep only a short window for
    // collecting them while letting a normal single screenshot notify the manager immediately.
    await sleep(message.media_group_id ? 350 : 0);
    const batch = paymentBatches.get(key) || [];
    paymentBatches.delete(key);
    const claimed = await claimPaymentNotification(Number(customerChatId));
    if (!claimed) return false;
    const notified = await notifyManagerAboutPayment(message, pending, batch);
    if (!notified) await releasePaymentNotificationClaim(Number(customerChatId));
    return notified;
  })();
  paymentBatchJobs.set(key, job);
  try {
    return await job;
  } finally {
    paymentBatchJobs.delete(key);
  }
}

async function handleDecision(update: TelegramUpdate) {
  const callback = update.callback_query;
  const data = callback?.data || "";
  if (!callback || !/^pay:(approve|reject):/.test(data)) return false;
  const managerChatId = await getManagerChatId();
  const callbackChatId = String(callback?.message?.chat?.id || "");
  if (!callback || callbackChatId !== String(managerChatId)) return false;

  const match = data.match(/^pay:(approve|reject):(-?\d+)(?::([A-Za-z0-9_-]+))?$/);
  if (!match) return false;
  const [, decision, customerChatId, businessConnectionId] = match;
  const approved = decision === "approve";
  await telegram("answerCallbackQuery", {
    callback_query_id: callback.id,
    text: approved ? "Оплата подтверждена" : "Оплата отклонена",
    show_alert: false,
  });
  await telegram("editMessageReplyMarkup", {
    chat_id: callbackChatId,
    message_id: callback.message?.message_id,
    reply_markup: { inline_keyboard: [] },
  });
  await telegram("sendMessage", {
    chat_id: customerChatId,
    ...(businessConnectionId ? { business_connection_id: businessConnectionId } : {}),
    text: approved
      ? "✅ Оплата принята. Заказ передан в работу."
      : "❌ Не удалось подтвердить оплату. Проверьте сумму и отправьте актуальный скриншот операции.",
  });
  await clearPendingTelegramOrder(Number(customerChatId)).catch(() => undefined);
  if (!approved) await releasePaymentNotificationClaim(Number(customerChatId));
  return true;
}

export async function processTelegramPaymentUpdate(update: TelegramUpdate) {
  const receivedAt = Date.now();
  const botToken = token();
  if (!botToken) return NextResponse.json({ ok: false, error: "TELEGRAM_BOT_TOKEN is not configured" }, { status: 500 });
  const connectionUpdate = update.business_connection;
  if (connectionUpdate?.id) {
    if (connectionUpdate.is_enabled === false) businessConnectionCache.delete(connectionUpdate.id);
    else if (connectionUpdate.user_chat_id) {
      businessConnectionCache.set(connectionUpdate.id, {
        connection: { id: connectionUpdate.id, user_chat_id: connectionUpdate.user_chat_id },
        expiresAt: Date.now() + BUSINESS_CONNECTION_CACHE_TTL_MS,
      });
    }
  }
  if (connectionUpdate?.is_enabled && connectionUpdate.user_chat_id) {
    await rememberBusinessManagerChat(connectionUpdate.user_chat_id).catch(() => undefined);
  }
  if (await handleDecision(update)) return NextResponse.json({ ok: true, decision: true });

  const message = update.business_message || update.message;
  if (!message?.chat?.id) return NextResponse.json({ ok: true, ignored: true });
  if (!message.business_connection_id && !update.business_message) {
    if (message.text && !message.from?.is_bot && !message.text.startsWith("/")) {
      if (isTelegramNftRequest(message.text)) {
        scheduleNftAlbum(message.chat.id, message.message_id);
        return NextResponse.json({ ok: true, nftAlbum: "scheduled" });
      }
      const payment = await resolveProductRequest(message.text);
      const replied = payment.product
        ? await sendPriceAnswer(message.chat.id, { ...payment, priceOnly: true, quoteOnly: false })
        : false;
      return NextResponse.json({ ok: true, productLink: replied });
    }
    return NextResponse.json({ ok: true, ignored: "orders-bot-manager-only" });
  }
  if (!message.text && !message.photo?.length && !message.document?.file_id && !message.sticker) {
    return NextResponse.json({ ok: true, ignored: "unsupported-message-type" });
  }
  // Telegram may echo a business-account quick reply as an outgoing business
  // message. Capture its original entities before the outgoing-message guard,
  // otherwise premium custom emoji IDs are discarded.
  if (message.business_connection_id && isAccountNoticeTemplate(message.text)) {
    await saveTelegramAccountNoticeTemplateDirect(message.text!, accountNoticeEntities(message)).catch(() => undefined);
  }
  if (isOutgoingBusinessMessage(message)) {
    await noteTelegramChatActivity(message.chat.id).catch(() => undefined);
    return NextResponse.json({ ok: true, ignored: "outgoing" });
  }
  if (message.business_connection_id && message.from?.id === message.chat.id && message.text && !message.photo?.length && !message.document?.file_id && isTelegramNftRequest(message.text)) {
    scheduleNftAlbum(message.chat.id, message.message_id, message.business_connection_id);
    return NextResponse.json({ ok: true, nftAlbum: "scheduled" });
  }
  const incomingOrderCode = message.text && !message.photo?.length && !message.document?.file_id
    ? extractOrderCode(message.text)
    : "";
  const [businessConnection, earlyPayment] = await Promise.all([
    message.business_connection_id
      ? refreshBusinessConnection(message.business_connection_id).catch(() => undefined)
      : Promise.resolve(undefined),
    incomingOrderCode && message.text
      ? resolveOrderPayment(message.text, incomingOrderCode)
      : Promise.resolve(undefined),
  ]);
  if (businessConnection?.user_chat_id) {
    await rememberBusinessManagerChat(businessConnection.user_chat_id).catch(() => undefined);
    // A manual message from the connected business account is not a customer
    // message and must never trigger an automatic reply.
    if (message.from?.id === businessConnection.user_chat_id) {
      if (message.business_connection_id && isReadyQuickReply(message.text)) {
        const replied = await sendReadyQuickReplyGreeting(message.chat.id, message.business_connection_id);
        return NextResponse.json({ ok: true, ignored: "manager-message", quickReplyGreeting: replied });
      }
      await noteTelegramChatActivity(message.chat.id).catch(() => undefined);
      return NextResponse.json({ ok: true, ignored: "manager-message" });
    }
  }
  const chatHistory = await noteTelegramCustomerMessage(message.chat.id, message.message_id, message.text).catch(() => ({
    messageCount: 0,
    established: false,
    duplicate: false,
    accountClarified: false,
  }));
  if (chatHistory.duplicate) return NextResponse.json({ ok: true, ignored: "duplicate-update" });
  await rememberManagerChat(message.from?.username, message.chat.id).catch(() => undefined);
  if (message.text?.trim() && !message.photo?.length && !message.document?.file_id) {
    if (isTelegramNftRequest(message.text)) {
      scheduleNftAlbum(message.chat.id, message.message_id, message.business_connection_id);
      return NextResponse.json({ ok: true, nftAlbum: "scheduled" });
    }
    const orderCode = extractOrderCode(message.text);
    if (orderCode) {
      // Resolve the order and reserve the welcome concurrently. Context and
      // activity writes can follow the reply without delaying payment details.
      const [payment, shouldWelcome] = await Promise.all([
        earlyPayment ? Promise.resolve(earlyPayment) : resolveOrderPayment(message.text, orderCode),
        claimWelcomeWithin(message.chat.id).catch(() => true),
      ]);
      const replied = await sendOrderInstructions(
        message.chat.id, message.text, message.business_connection_id,
        payment.amount, payment.hasPayment, payment.product, payment.offerLabel,
        !shouldWelcome, receivedAt + DEFAULT_AUTO_REPLY_DELAY_MS
      );
      if (payment.product) {
        await saveTelegramProductContext(message.chat.id, {
          productSlug: payment.product.slug,
          offerLabel: payment.offerLabel || "",
          amount: payment.amount || "",
          sitePrice: payment.sitePrice,
          sourceMessage: message.text,
        }).catch(() => undefined);
      }
      if (replied && payment.hasPayment) {
        await savePendingTelegramOrder({
          chatId: message.chat.id,
          businessConnectionId: message.business_connection_id,
          orderCode,
          amount: payment.amount,
          orderMessage: message.text,
          createdAt: new Date().toISOString(),
        });
        await markTelegramChatOrder(message.chat.id).catch(() => undefined);
      }
      await noteTelegramChatActivity(message.chat.id).catch(() => undefined);
      return NextResponse.json({ ok: true, replied, awaitingPayment: replied });
    }
    if (isUnspecifiedAccountRequest(message.text)) {
      return NextResponse.json({ ok: true, ignored: "awaiting-account-service" });
    }
    let resolvedPayment = await resolveProductRequest(chatHistory.accountClarified ? "аккаунт тг" : message.text);

    // Keep a short-lived product context for this chat. It helps with natural
    // follow-ups such as "сколько?", "ссылка" or "да", without letting an old
    // product silently turn an unrelated message into an order.
    if (resolvedPayment.product) {
      await saveTelegramProductContext(message.chat.id, {
        productSlug: resolvedPayment.product.slug,
        offerLabel: resolvedPayment.offerLabel || "",
        amount: resolvedPayment.amount || "",
        sitePrice: resolvedPayment.sitePrice,
        sourceMessage: message.text,
      }).catch(() => undefined);
    } else if (!orderCode && isContextFollowUp(message.text)) {
      const context = await getTelegramProductContext(message.chat.id).catch(() => null);
      if (context) {
        const products = await getProducts({ cached: true }).catch(() => []);
        const product = products.find((candidate) => candidate.slug === context.productSlug);
        if (product) {
          const asksForPayment = isInstantPurchaseRequest(message.text, product) || isPaymentDetailsRequest(message.text);
          resolvedPayment = {
            amount: context.amount,
            product,
            offerLabel: context.offerLabel || undefined,
            sitePrice: context.sitePrice,
            hasPayment: Boolean(context.amount),
            priceOnly: !asksForPayment,
          };
        }
      }
    }
    if (!orderCode && isPaymentDetailsRequest(message.text)) {
      const pendingOrder = await getPendingTelegramOrder(message.chat.id).catch(() => null);
      const context = await getTelegramProductContext(message.chat.id).catch(() => null);
      if (!pendingOrder && !context?.amount) {
        await noteTelegramChatActivity(message.chat.id).catch(() => undefined);
        return NextResponse.json({ ok: true, ignored: "payment-details-without-order" });
      }
      if (context) {
        const products = await getProducts({ cached: true }).catch(() => []);
        const product = products.find((candidate) => candidate.slug === context.productSlug);
        if (product) {
          const contextPayment: ResolvedOrderPayment = {
            amount: context.amount,
            product,
            offerLabel: context.offerLabel,
            sitePrice: context.sitePrice,
            hasPayment: true,
          };
          const replied = await sendOrderInstructions(
            message.chat.id,
            context.sourceMessage,
            message.business_connection_id,
            contextPayment.amount,
            true,
            contextPayment.product,
            contextPayment.offerLabel,
            !(await claimWelcomeWithin(message.chat.id).catch(() => true))
          );
          if (replied && chatHistory.established) {
            await savePendingTelegramOrder({
              chatId: message.chat.id,
              businessConnectionId: message.business_connection_id,
              orderCode: `TEXT-${message.message_id || Date.now()}`,
              amount: contextPayment.amount,
              orderMessage: context.sourceMessage,
              createdAt: new Date().toISOString(),
            });
          }
          await noteTelegramChatActivity(message.chat.id).catch(() => undefined);
          return NextResponse.json({ ok: true, replied, awaitingPayment: replied, paymentDetails: true });
        }
      }
    }
    if (!orderCode && resolvedPayment.priceOnly) {
      // A concrete offer is enough to provide payment details. Do not gate
      // this on chat history: a first-time customer can place a precise order.
      const shouldSendPaymentDetails = Boolean(
        resolvedPayment.hasPayment
        && (
          isInstantPurchaseRequest(message.text, resolvedPayment.product)
          || resolvedPayment.product?.slug === "sbp-payment"
        )
      );
      const isManagerOnlyProduct = Boolean(
        resolvedPayment.product
        && MANAGER_CONTACT_SLUGS.has(resolvedPayment.product.slug.toLowerCase())
      );
      const replied = shouldSendPaymentDetails
        ? await sendOrderInstructions(
            message.chat.id,
            message.text,
            message.business_connection_id,
            resolvedPayment.amount,
            true,
            resolvedPayment.product,
            resolvedPayment.offerLabel,
            !(await claimWelcomeWithin(message.chat.id).catch(() => true))
          )
        : isManagerOnlyProduct
          ? await sendOrderInstructions(
              message.chat.id,
              message.text,
              message.business_connection_id,
              "",
              false,
              resolvedPayment.product,
              undefined,
              !(await claimWelcomeWithin(message.chat.id).catch(() => true))
            )
        : await sendPriceAnswer(message.chat.id, resolvedPayment, message.business_connection_id);
      if (replied && shouldSendPaymentDetails) {
        await savePendingTelegramOrder({
          chatId: message.chat.id,
          businessConnectionId: message.business_connection_id,
          orderCode: `TEXT-${message.message_id || Date.now()}`,
          amount: resolvedPayment.amount,
          orderMessage: message.text,
          createdAt: new Date().toISOString(),
        });
        await markTelegramChatOrder(message.chat.id).catch(() => undefined);
      }
      await noteTelegramChatActivity(message.chat.id).catch(() => undefined);
      return NextResponse.json({ ok: true, replied, priceAnswer: replied });
    }
    if (!orderCode && !resolvedPayment.hasPayment) {
      const shouldSendQuietHoursNotice = isQuietHours()
        ? await claimInactiveChatNotice(message.chat.id).catch(() => false)
        : false;
      const shouldGreet = !shouldSendQuietHoursNotice && isGreetingText(message.text)
        ? await claimDailyGreeting(message.chat.id).catch(() => false)
        : false;
      const replied = shouldSendQuietHoursNotice
        ? await sendQuietHoursNotice(message.chat.id, message.business_connection_id)
        : shouldGreet
          ? await sendDailyGreeting(message.chat.id, message.business_connection_id)
        : false;
      await noteTelegramChatActivity(message.chat.id).catch(() => undefined);
      return NextResponse.json({ ok: true, replied, ignored: "not-an-order" });
    }
    const replied = await sendOrderInstructions(
      message.chat.id,
      message.text,
      message.business_connection_id,
      resolvedPayment.amount,
      resolvedPayment.hasPayment,
      resolvedPayment.product,
      resolvedPayment.offerLabel,
      !(await claimWelcomeWithin(message.chat.id).catch(() => true))
    );
    if (replied && resolvedPayment.hasPayment) {
      await savePendingTelegramOrder({
        chatId: message.chat.id,
        businessConnectionId: message.business_connection_id,
        orderCode: orderCode || `TEXT-${message.message_id || Date.now()}`,
        amount: resolvedPayment.amount,
        orderMessage: message.text,
        createdAt: new Date().toISOString(),
      });
      await markTelegramChatOrder(message.chat.id).catch(() => undefined);
    }
    await noteTelegramChatActivity(message.chat.id).catch(() => undefined);
    return NextResponse.json({ ok: true, replied, awaitingPayment: replied });
  }

  if (message.photo?.length || message.document?.file_id) {
    const pending = await getPendingTelegramOrder(message.chat.id);
    if (!pending) return NextResponse.json({ ok: true, ignored: "no-pending-order" });
    const notified = await queuePaymentScreenshot(message, pending);
    await noteTelegramChatActivity(message.chat.id).catch(() => undefined);
    return NextResponse.json({ ok: true, paymentScreenshot: true, notified });
  }

  if (message.sticker) {
    const shouldSendQuietHoursNotice = isQuietHours()
      ? await claimInactiveChatNotice(message.chat.id).catch(() => false)
      : false;
    const shouldGreet = !shouldSendQuietHoursNotice
      ? await claimDailyGreeting(message.chat.id).catch(() => false)
      : false;
    const replied = shouldSendQuietHoursNotice
      ? await sendQuietHoursNotice(message.chat.id, message.business_connection_id)
      : shouldGreet
        ? await sendDailyGreeting(message.chat.id, message.business_connection_id)
      : false;
    await noteTelegramChatActivity(message.chat.id).catch(() => undefined);
    return NextResponse.json({ ok: true, replied, ignored: "sticker" });
  }

  return NextResponse.json({ ok: true, ignored: "not-an-order" });
}

export async function POST(request: Request) {
  const expectedSecret = process.env.PAYMENT_TELEGRAM_WEBHOOK_SECRET || process.env.TELEGRAM_WEBHOOK_SECRET || "";
  if (expectedSecret && request.headers.get("x-telegram-bot-api-secret-token") !== expectedSecret) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const update = await request.json().catch(() => ({})) as TelegramUpdate;
  return processTelegramPaymentUpdate(update);
}
