import { NextResponse } from "next/server";
import {
  getPendingCustomerReferralClaims,
  markCustomerReferralRewarded,
  markCustomerReferralClaimSent,
} from "../../../../lib/customerAuth";
import { rememberManagerChat } from "../../../../lib/telegramManagerStore";
import {
  configureNotificationCommands, formatNotificationDate, formatNotificationInputDate, formatNotificationStatus, isNotificationBot, isNotificationManager,
  notificationButtonMarkup,
  notificationBridge, parseNotificationDate,
} from "../../../../lib/telegramNotifications";
import { savePendingTelegramLogin } from "../../../../lib/telegramLoginStore";
import { createPendingTelegramLogin } from "../../../../lib/telegramLoginStore";
import {
  beginTelegramAccountNoticeEdit,
  saveTelegramAccountNoticeTemplate,
  saveTelegramCustomEmojiIds,
} from "../../../../lib/telegramCustomEmojiStore";
import {
  clearTelegramStarsDraft,
  getTelegramStarsDraft,
  saveTelegramStarsDraft,
} from "../../../../lib/telegramStarsStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const notificationRecipientLabelCache = new Map<number, { label: string; expiresAt: number }>();

function isStartCommand(text: string) {
  return /^(?:\/start|start)(?:\s|$)/i.test(text.trim());
}

type TelegramUpdate = {
  callback_query?: {
    id?: string;
    data?: string;
    from?: { id?: number; username?: string };
    message?: { chat?: { id?: number }; message_id?: number };
  };
  message?: {
    message_id?: number;
    text?: string;
    reply_to_message?: { message_id?: number };
    entities?: Array<{ type?: string; offset?: number; length?: number; custom_emoji_id?: string }>;
    chat?: {
      id?: number;
    };
    from?: {
      id?: number;
      username?: string;
      first_name?: string;
      last_name?: string;
      photo_url?: string;
    };
  };
  business_connection?: {
    id?: string;
    user_chat_id?: number;
    is_enabled?: boolean;
  };
  business_message?: {
    chat?: { id?: number };
    from?: { id?: number; is_bot?: boolean; username?: string; first_name?: string; last_name?: string };
    sender_business_bot?: { id?: number; username?: string };
    business_connection_id?: string;
    media_group_id?: string;
    text?: string;
    caption?: string;
    photo?: Array<{ file_id: string; width?: number; height?: number }>;
    document?: { file_id: string; mime_type?: string; file_name?: string };
  };
};

function botToken() {
  return process.env.TELEGRAM_LOGIN_BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN || process.env.TELEGRAM_WEBAPP_BOT_TOKEN || "";
}

async function sendTelegramMessage(
  chatId: number,
  text: string,
  token: string,
  loginToken: string,
  buttonText = "Войти в Ecliptic Store",
) {
  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: buttonText,
              url: `https://www.ecliptic.website/api/auth/telegram/complete?token=${encodeURIComponent(loginToken)}`,
            },
          ],
        ],
      },
    }),
  });

  return response.ok;
}

async function sendWelcomeMessage(chatId: number, token: string) {
  const text = [
    "Здравствуйте! Добро пожаловать в Ecliptic Store.",
    "",
    "У нас можно посмотреть цифровые товары, игровые пополнения, подписки и Telegram Stars. Ассортимент и актуальные цены доступны на сайте:",
    "https://www.ecliptic.website",
  ].join("\n");
  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: "Открыть сайт",
              url: "https://www.ecliptic.website",
            },
          ],
        ],
      },
    }),
  });

  return response.ok;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function sendPlainTelegramMessage(chatId: number, text: string, token: string, replyMarkup?: Record<string, unknown>) {
  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    }),
  }).catch(() => null);

  return Boolean(response?.ok);
}

async function getNotificationRecipientLabel(chatId: number, token: string) {
  const cached = notificationRecipientLabelCache.get(chatId);
  if (cached && cached.expiresAt > Date.now()) return cached.label;
  const label = await (async () => {
    try {
      const response = await fetch(`https://api.telegram.org/bot${token}/getChat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId }),
        signal: AbortSignal.timeout(5000),
      });
      const payload = await response.json() as {
        ok?: boolean;
        result?: { id?: number; username?: string; first_name?: string; last_name?: string };
      };
      if (!response.ok || !payload.ok || payload.result?.id !== chatId) return "Имя недоступно";
      const username = payload.result.username ? `@${payload.result.username.replace(/^@/, "")}` : "";
      const name = [payload.result.first_name, payload.result.last_name].filter(Boolean).join(" ").trim();
      return name && username ? `${name} (${username})` : username || name || "Имя недоступно";
    } catch {
      return "Имя недоступно";
    }
  })();
  notificationRecipientLabelCache.set(chatId, { label, expiresAt: Date.now() + 24 * 60 * 60 * 1000 });
  return label;
}

async function getNotificationRecipientLabels(chatIds: number[], token: string) {
  const labels: string[] = [];
  for (let index = 0; index < chatIds.length; index += 5) {
    labels.push(...await Promise.all(chatIds.slice(index, index + 5).map(chatId => getNotificationRecipientLabel(chatId, token))));
  }
  return labels;
}

async function showNotificationPreview(chatId: number, token: string) {
  const draft = await notificationBridge({ action: "get_preview", managerId: chatId });
  const markup = notificationButtonMarkup(draft.button);
  const response = await fetch(`https://api.telegram.org/bot${token}/copyMessage`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, from_chat_id: chatId, message_id: draft.messageId,
      ...(markup ? { reply_markup: markup } : {}) }),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  const result = await response?.json().catch(() => null) as { ok?: boolean } | null;
  if (!result?.ok) {
    await sendPlainTelegramMessage(chatId, "Не удалось показать предпросмотр. Проверьте исходное сообщение и ссылку.", token, {
      inline_keyboard: [[{ text: "Повторить предпросмотр", callback_data: "notify:preview" }], [{ text: "Отмена", callback_data: "notify:cancel" }]],
    });
    return;
  }
  const state = await notificationBridge({ action: "previewed", managerId: chatId });
  if (state.editing) {
    await sendPlainTelegramMessage(chatId, "Так будет выглядеть новая версия. Применить её к тем, кто ещё не получил рассылку?", token, {
      inline_keyboard: [[{ text: "Применить изменения", callback_data: "notify:edit-apply" }],
        [{ text: "Изменить кнопку", callback_data: "notify:button" }], [{ text: "Отмена", callback_data: "notify:cancel" }]],
    });
    return;
  }
  const suggested = formatNotificationInputDate(Date.now() + 5 * 60 * 1000);
  await sendPlainTelegramMessage(chatId, `Введите дату и время отправки по Кишинёву в формате <code>ДД.ММ.ГГГГ ЧЧ:ММ</code>.\n\nНапример, через пять минут: <code>${suggested}</code>`, token, {
    inline_keyboard: [[{ text: "Отмена", callback_data: "notify:cancel" }]],
  });
}

async function handleNotificationStep(chatId: number, result: Record<string, unknown>, token: string) {
  const cancel = [{ text: "Отмена", callback_data: "notify:cancel" }];
  if (result.step === "options") {
    await sendPlainTelegramMessage(chatId, "Добавить кнопку со ссылкой к сообщению?", token, {
      inline_keyboard: [[{ text: "Добавить кнопку", callback_data: "notify:button" }], [{ text: "Без кнопки", callback_data: "notify:skip" }], cancel],
    });
  } else if (result.step === "edit_options") {
    await sendPlainTelegramMessage(chatId, "Обновите текст рассылки. Кнопку можно оставить или заменить.", token, {
      inline_keyboard: [[{ text: "Оставить текущую кнопку", callback_data: "notify:edit-keep-button" }],
        [{ text: "Изменить кнопку", callback_data: "notify:button" }],
        [{ text: "Убрать кнопку", callback_data: "notify:edit-no-button" }], cancel],
    });
  } else if (result.step === "label" || result.step === "invalid_label") {
    await sendPlainTelegramMessage(chatId, "Введите текст на кнопке, до 64 символов.", token, { inline_keyboard: [cancel] });
  } else if (result.step === "url" || result.step === "invalid_url") {
    await sendPlainTelegramMessage(chatId, "Отправьте ссылку, которая откроется при нажатии кнопки. Например, https://www.ecliptic.website/", token, { inline_keyboard: [cancel] });
  } else if (result.step === "preview") {
    await showNotificationPreview(chatId, token);
  } else if (result.step === "invalid_date") {
    await sendPlainTelegramMessage(chatId, "Укажите будущую дату в формате ДД.ММ.ГГГГ ЧЧ:ММ по времени Кишинёва.", token);
  } else if (result.step === "confirm") {
    await sendPlainTelegramMessage(chatId, `Отправить рассылку ${formatNotificationDate(Number(result.at))} по времени Кишинёва? По одному сообщению не чаще чем раз в 3 секунды.`, token, {
      inline_keyboard: [[{ text: "Запланировать", callback_data: "notify:confirm" }], [{ text: "Изменить кнопку", callback_data: "notify:button" }], cancel],
    });
  }
}

async function editTelegramMessage(chatId: number, messageId: number | undefined, text: string, token: string, replyMarkup: Record<string, unknown>) {
  if (!messageId) return sendPlainTelegramMessage(chatId, text, token, replyMarkup);
  const response = await fetch(`https://api.telegram.org/bot${token}/editMessageText`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, message_id: messageId, text, parse_mode: "HTML", disable_web_page_preview: true, reply_markup: replyMarkup }),
  }).catch(() => null);
  if (response?.ok) return true;
  const payload = await response?.json().catch(() => null) as { description?: string } | null;
  return /message is not modified/i.test(payload?.description || "");
}

function notificationStatusKeyboard(campaign: unknown) {
  const state = campaign && typeof campaign === "object" ? String((campaign as { state?: unknown }).state || "") : "";
  return { inline_keyboard: [
    [{ text: "Обновить статус", callback_data: "notify:status" }],
    [{ text: "Список получивших рассылку", callback_data: "notify:recipients:0" }],
    ...(["scheduled", "running"].includes(state) ? [[{ text: "Изменить текущую рассылку", callback_data: "notify:edit" }], [{ text: "Остановить рассылку", callback_data: "notify:stop" }]] : []),
  ] };
}

async function showNotificationStatus(chatId: number, token: string, messageId?: number) {
  const result = await notificationBridge({ action: "status", managerId: chatId });
  return editTelegramMessage(chatId, messageId, formatNotificationStatus(result.campaign), token, notificationStatusKeyboard(result.campaign));
}

async function showNotificationMenu(chatId: number, token: string, messageId?: number) {
  const markup = { inline_keyboard: [[{ text: "Создать рассылку", callback_data: "notify:start" }], [{ text: "Статус рассылки", callback_data: "notify:status" }]] };
  return editTelegramMessage(chatId, messageId, "Меню управления", token, markup);
}

async function answerCallback(callbackId: string, token: string) {
  await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ callback_query_id: callbackId }),
  }).catch(() => undefined);
}

async function sendManagerMenu(
  chatId: number,
  token: string,
  manager: NonNullable<TelegramUpdate["message"]>["from"]
) {
  const loginToken = await createPendingTelegramLogin();
  const loginSaved = manager?.id
    ? await savePendingTelegramLogin(loginToken, manager)
    : false;

  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: "Меню управления Ecliptic Store",
      reply_markup: {
        inline_keyboard: [
          [{
            text: "Войти в аккаунт",
            url: loginSaved
              ? `https://www.ecliptic.website/api/auth/telegram/complete?token=${encodeURIComponent(loginToken)}`
              : "https://www.ecliptic.website",
          }],
          [{ text: "Аккаунты", callback_data: "edit_account_notice" }],
          [{ text: "Создать рассылку", callback_data: "notify:start" }],
          [{ text: "Команды", callback_data: "notify:menu" }],
        ],
      },
    }),
  }).catch(() => null);
  return Boolean(response?.ok);
}

async function flushPendingReferralClaims(chatId: number, token: string) {
  const pending = await getPendingCustomerReferralClaims(30);
  if (!pending.length) return;

  await sendPlainTelegramMessage(chatId, `Подключил уведомления Ecliptic Store. Ожидающих реферальных заявок: ${pending.length}.`, token);

  for (const item of pending) {
    const text = [
      "🎁 <b>Реферальная программа</b>",
      "",
      "Пользователь выполнил условия: 5 приглашённых друзей и хотя бы один заказ. Просит подарок до <b>50 Telegram Stars</b>.",
      `Имя: <b>${escapeHtml(item.user?.name || "не указано")}</b>`,
      `Telegram: <b>${escapeHtml(item.user?.username || "не указан")}</b>`,
      `Приглашено участников: <b>${item.claim.invitedCount}</b>`,
      `Заявка: <code>${escapeHtml(item.claim.id)}</code>`,
      `ID сайта: <code>${escapeHtml(item.user?.id || item.claim.userId)}</code>`,
    ].join("\n");

    const sent = await sendPlainTelegramMessage(chatId, text, token, {
      inline_keyboard: [[{ text: "Подарок выдан", callback_data: `referral_reward:${item.claim.userId}` }]],
    });
    if (sent) await markCustomerReferralClaimSent(item.claim.id);
  }
}

export async function POST(request: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET || "";
  if (secret && request.headers.get("x-telegram-bot-api-secret-token") !== secret) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }

  const update = await request.json().catch(() => null) as TelegramUpdate | null;
  if (!update || typeof update !== "object" || Array.isArray(update)) {
    return NextResponse.json({ ok: true, ignored: true });
  }
  const isRelevantUpdate =
    typeof update.message?.text === "string" ||
    Boolean(update.message?.message_id && isNotificationManager(update.message.from, update.message.chat?.id)) ||
    Boolean(update.callback_query || update.business_connection || update.business_message);
  if (!isRelevantUpdate) return NextResponse.json({ ok: true, ignored: true });

  const token = botToken();
  if (!token) return NextResponse.json({ ok: false }, { status: 500 });
  if (update.business_connection || update.business_message || update.callback_query?.data?.startsWith("pay:")) {
    const { processTelegramPaymentUpdate } = await import("../payment-webhook/route");
    return processTelegramPaymentUpdate(update as never);
  }
  const callback = update.callback_query;
  if (callback?.id) {
    await answerCallback(callback.id, token);
    if (callback.data?.startsWith("notify:")) {
      const chatId = callback.message?.chat?.id;
      if (!secret || !isNotificationManager(callback.from, chatId) || !chatId) return NextResponse.json({ ok: true, ignored: true });
      const action = callback.data.slice("notify:".length);
      const recipientPage = action.match(/^recipients:(\d+)$/);
      try {
        if (action === "confirm" && !await isNotificationBot(token)) {
          throw new Error("Токен не соответствует @Ecliptic_Store_BOT или Telegram недоступен. Рассылка не запущена.");
        }
        if (action === "menu") {
          await showNotificationMenu(chatId, token, callback.message?.message_id);
        } else if (action === "preview") {
          await showNotificationPreview(chatId, token);
        } else if (action === "stop") {
          await editTelegramMessage(chatId, callback.message?.message_id,
            "Остановить текущую рассылку? Уже отправленные сообщения отменить нельзя.", token, {
              inline_keyboard: [[{ text: "Да, остановить", callback_data: "notify:stop-confirm" }],
                [{ text: "Нет, оставить", callback_data: "notify:stop-cancel" }]],
            });
        } else if (["start", "cancel", "stop-confirm", "stop-cancel", "status", "confirm", "button", "skip", "edit", "edit-no-button", "edit-keep-button", "edit-apply"].includes(action) || recipientPage) {
          const workerAction = action === "stop-confirm" ? "stop" : action;
          const result = await notificationBridge({
            action: recipientPage ? "recipients" : workerAction,
            managerId: chatId,
            ...(recipientPage ? { offset: Number(recipientPage[1]) } : {}),
          });
          if (action === "start") {
            await sendPlainTelegramMessage(chatId, "Отправьте сообщение, которое нужно разослать. Можно текст, фото, видео или GIF с подписью.", token, {
              inline_keyboard: [[{ text: "Отмена", callback_data: "notify:cancel" }]],
            });
          } else if (action === "confirm") {
            await sendPlainTelegramMessage(chatId, `Рассылка запланирована. Получателей: ${Number(result.total)}. Интервал — не менее 3 секунд.`, token);
          } else if (action === "status") {
            await editTelegramMessage(chatId, callback.message?.message_id, formatNotificationStatus(result.campaign), token, notificationStatusKeyboard(result.campaign));
          } else if (action === "edit") {
            await sendPlainTelegramMessage(chatId, "Отправьте новое сообщение рассылки. Оно заменит текущий текст для получателей, которым рассылка ещё не отправлена.", token, {
              inline_keyboard: [[{ text: "Отмена", callback_data: "notify:cancel" }]],
            });
          } else if (action === "edit-no-button" || action === "edit-keep-button") {
            await handleNotificationStep(chatId, result, token);
          } else if (action === "edit-apply") {
            await sendPlainTelegramMessage(chatId, "Текущая рассылка обновлена. Новая версия будет отправлена оставшимся получателям.", token);
          } else if (action === "stop-confirm" || action === "stop-cancel") {
            await showNotificationStatus(chatId, token, callback.message?.message_id);
          } else if (action === "cancel") {
            if (result.editing) await showNotificationStatus(chatId, token);
            else await showNotificationMenu(chatId, token);
          } else if (recipientPage) {
            const recipients = Array.isArray(result.recipients) ? result.recipients.map(Number).filter(Number.isSafeInteger) : [];
            const total = Number(result.totalRecipients) || 0;
            const offset = Number(result.offset) || 0;
            const labels = await getNotificationRecipientLabels(recipients, token);
            const text = total
              ? `Получивших рассылку: ${total}\nПоказаны ${offset + 1}–${offset + recipients.length} из ${total}.\n\n${labels.map(label => `• ${escapeHtml(label)}`).join("\n")}`
              : "Пока нет подтверждённых доставок для текущей рассылки.";
            const navigation = [] as Array<{ text: string; callback_data: string }>;
            if (offset > 0) navigation.push({ text: "← Назад", callback_data: `notify:recipients:${Math.max(0, offset - 20)}` });
            if (offset + recipients.length < total) navigation.push({ text: "Дальше →", callback_data: `notify:recipients:${offset + 20}` });
            const replyMarkup = {
              inline_keyboard: [
                ...(navigation.length ? [navigation] : []),
                [{ text: "К статусу рассылки", callback_data: "notify:status" }],
              ],
            };
            await sendPlainTelegramMessage(chatId, text, token, replyMarkup);
          } else if (action === "button" || action === "skip") {
            await handleNotificationStep(chatId, result, token);
          }
        }
      } catch (error) {
        await sendPlainTelegramMessage(chatId, escapeHtml(error instanceof Error ? error.message : "Ошибка планировщика."), token);
      }
      return NextResponse.json({ ok: true, notification: true });
    }
    const callbackManager = String(callback.from?.username || "").replace(/^@/, "").toLowerCase() === "ecliptic_store_pmr";
    if (callbackManager && callback.message?.chat?.id && callback.data === "stars_start") {
      await saveTelegramStarsDraft({
        chatId: callback.message.chat.id,
        step: "username",
        updatedAt: new Date().toISOString(),
      });
      await sendPlainTelegramMessage(callback.message.chat.id, "Отправьте username получателя в формате @username.", token);
      return NextResponse.json({ ok: true, stars: "username" });
    }
    if (callbackManager && callback.message?.chat?.id && callback.data?.startsWith("stars_confirm:")) {
      const draft = await getTelegramStarsDraft(callback.message.chat.id);
      if (!draft?.username || !draft.amount) {
        await sendPlainTelegramMessage(callback.message.chat.id, "Заявка устарела. Нажмите «Звёзды» и начните заново.", token);
        return NextResponse.json({ ok: true, stars: "expired" });
      }
      await clearTelegramStarsDraft(callback.message.chat.id);
      await sendPlainTelegramMessage(
        callback.message.chat.id,
        `Заявка подтверждена: ${draft.amount} Stars для ${draft.username}. Откройте Fragment и завершите оплату вручную. Статус доставки отметьте только после подтверждения в Telegram.`,
        token,
        { inline_keyboard: [[{ text: "Открыть Fragment", url: "https://fragment.com/" }]] },
      );
      return NextResponse.json({ ok: true, stars: "confirmed" });
    }
    if (callbackManager && callback.message?.chat?.id && callback.data?.startsWith("stars_cancel:")) {
      await clearTelegramStarsDraft(callback.message.chat.id);
      await sendPlainTelegramMessage(callback.message.chat.id, "Заявка на отправку Stars отменена.", token);
      return NextResponse.json({ ok: true, stars: "cancelled" });
    }
    if (callback.data?.startsWith("referral_reward:") && callback.message?.chat?.id) {
      const manager = String(callback.from?.username || "").replace(/^@/, "").toLowerCase() === "ecliptic_store_pmr";
      if (manager) {
        const userId = callback.data.slice("referral_reward:".length);
        await sendPlainTelegramMessage(
          callback.message.chat.id,
          "Вы уверены, что хотите подтвердить выдачу подарка на 50 Telegram Stars?",
          token,
          {
            inline_keyboard: [[
              { text: "Да, подтвердить", callback_data: `referral_confirm:${userId}` },
              { text: "Отмена", callback_data: `referral_cancel:${userId}` },
            ]],
          },
        );
        if (callback.message.message_id) {
          await fetch(`https://api.telegram.org/bot${token}/editMessageReplyMarkup`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: callback.message.chat.id,
              message_id: callback.message.message_id,
              reply_markup: { inline_keyboard: [] },
            }),
          }).catch(() => undefined);
        }
      }
      return NextResponse.json({ ok: true, referralReward: manager, confirmationRequested: manager });
    }
    if (callback.data?.startsWith("referral_confirm:") && callback.message?.chat?.id) {
      const manager = String(callback.from?.username || "").replace(/^@/, "").toLowerCase() === "ecliptic_store_pmr";
      if (manager) {
        const userId = callback.data.slice("referral_confirm:".length);
        await markCustomerReferralRewarded(userId);
        if (callback.message.message_id) {
          await fetch(`https://api.telegram.org/bot${token}/editMessageReplyMarkup`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: callback.message.chat.id,
              message_id: callback.message.message_id,
              reply_markup: { inline_keyboard: [] },
            }),
          }).catch(() => undefined);
        }
        await sendPlainTelegramMessage(callback.message.chat.id, "✅ Подарок подтверждён и отмечен выданным. Статус на сайте обновлён. Отправьте 50 Stars получателю вручную через Telegram.", token);
      }
      return NextResponse.json({ ok: true, referralConfirmation: manager });
    }
    if (callback.data?.startsWith("referral_cancel:") && callback.message?.chat?.id) {
      const manager = String(callback.from?.username || "").replace(/^@/, "").toLowerCase() === "ecliptic_store_pmr";
      if (manager) {
        if (callback.message.message_id) {
          await fetch(`https://api.telegram.org/bot${token}/editMessageReplyMarkup`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: callback.message.chat.id,
              message_id: callback.message.message_id,
              reply_markup: { inline_keyboard: [] },
            }),
          }).catch(() => undefined);
        }
        await sendPlainTelegramMessage(callback.message.chat.id, "Отмена. Статус подарка не изменён.", token);
      }
      return NextResponse.json({ ok: true, referralCancellation: manager });
    }
    if (callback.data === "edit_account_notice" && callback.message?.chat?.id) {
      const manager = String(callback.from?.username || "").replace(/^@/, "").toLowerCase() === "ecliptic_store_pmr";
      if (manager) {
        await beginTelegramAccountNoticeEdit(callback.message.chat.id);
        await sendPlainTelegramMessage(callback.message.chat.id, "Отправьте следующим сообщением текст автоответа для Telegram-аккаунта. Эмодзи и premium emoji сохранятся.", token);
      }
    }
    return NextResponse.json({ ok: true, callback: true });
  }
  const message = update.message;
  const text = message?.text || "";

  if (!secret && message?.chat?.id && isNotificationManager(message.from, message.chat.id) &&
      /^\/(?:kom|com|commands|notifications)(?:@\w+)?\s*$/i.test(text.trim())) {
    await sendPlainTelegramMessage(message.chat.id, "Для уведомлений нужно настроить секрет вебхука Telegram.", token);
    return NextResponse.json({ ok: true, notificationUnavailable: true });
  }
  if (secret && message?.chat?.id && isNotificationManager(message.from, message.chat.id)) {
    const chatId = message.chat.id;
    if (/^\/(?:kom|com|commands|notifications)(?:@\w+)?\s*$/i.test(text.trim())) {
      if (!await isNotificationBot(token)) {
        await sendPlainTelegramMessage(chatId, "Токен этого бота не соответствует @Ecliptic_Store_BOT или Telegram недоступен.", token);
        return NextResponse.json({ ok: true, notificationBotMismatch: true });
      }
      await configureNotificationCommands(chatId, token);
      await sendPlainTelegramMessage(chatId, "Меню управления", token, {
        inline_keyboard: [[{ text: "Создать рассылку", callback_data: "notify:start" }], [{ text: "Статус рассылки", callback_data: "notify:status" }]],
      });
      return NextResponse.json({ ok: true, notificationMenu: true });
    }
    if (!text.startsWith("/") && message.message_id) {
      try {
        const result = await notificationBridge({ action: "input", managerId: chatId, messageId: message.message_id,
          text, at: parseNotificationDate(text) });
        await handleNotificationStep(chatId, result, token);
        if (result.step !== "inactive") return NextResponse.json({ ok: true, notification: result.step });
      } catch (error) {
        // Keep the existing manager tools available if the bridge is down.
        if (!text) return NextResponse.json({ ok: true, ignored: true });
        console.error("Notification draft lookup failed", error instanceof Error ? error.message : "unknown");
      }
    }
  }

  if (secret && message?.chat?.id && message.from?.id === message.chat.id && isStartCommand(text)) {
    await notificationBridge({ action: "register", managerId: message.chat.id }).catch(() => undefined);
  }

  // A private-chat reply can preview a campaign without broadcasting it.
  // Telegram copies the original entities and media, including custom emoji.
  if (/^\/preview_discount(?:@\w+)?\s*$/i.test(text.trim()) && message?.chat?.id &&
      message.from?.id === message.chat.id && message.reply_to_message?.message_id) {
    const response = await fetch(`https://api.telegram.org/bot${token}/copyMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: message.chat.id,
        from_chat_id: message.chat.id,
        message_id: message.reply_to_message.message_id,
        reply_markup: {
          inline_keyboard: [[{ text: "Получить скидку", url: "https://www.ecliptic.website/" }]],
        },
      }),
    }).catch(() => null);
    if (!response?.ok) {
      await sendPlainTelegramMessage(message.chat.id, "Не удалось скопировать сообщение для предпросмотра.", token);
    }
    return NextResponse.json({ ok: true, discountPreview: Boolean(response?.ok) });
  }

  // Keep the exact premium emoji used in the account-safety notice. Only the
  // known notice is accepted, so ordinary customer messages cannot overwrite it.
  if (/Важно!\s*Ознакомьтесь перед использованием аккаунта/i.test(text)) {
    const ids = (message?.entities || [])
      .filter((entity) => entity.type === "custom_emoji" && entity.custom_emoji_id)
      .map((entity) => String(entity.custom_emoji_id));
    if (ids.length) await saveTelegramCustomEmojiIds(ids);
  }
  const managerChat = Number(message?.chat?.id);
  const managerUsername = String(message?.from?.username || "").replace(/^@/, "").toLowerCase();
  const managerRemembered = await rememberManagerChat(message?.from?.username, message?.chat?.id);
  if (managerUsername === "ecliptic_store_pmr" && Number.isFinite(managerChat)) {
    if (isStartCommand(text)) {
      if (secret) await configureNotificationCommands(managerChat, token);
      await sendManagerMenu(managerChat, token, message?.from);
      return NextResponse.json({ ok: true, managerMenu: true });
    }
    const starsDraft = await getTelegramStarsDraft(managerChat);
    if (starsDraft) {
      if (starsDraft.step === "username") {
        const username = text.trim().replace(/^@/, "");
        if (!/^[A-Za-z0-9_]{5,32}$/.test(username)) {
          await sendPlainTelegramMessage(managerChat, "Не удалось распознать username. Отправьте его в формате @username.", token);
          return NextResponse.json({ ok: true, stars: "invalid_username" });
        }
        await saveTelegramStarsDraft({ ...starsDraft, username: `@${username}`, step: "amount", updatedAt: new Date().toISOString() });
        await sendPlainTelegramMessage(managerChat, "Введите количество Telegram Stars целым числом.", token);
        return NextResponse.json({ ok: true, stars: "amount" });
      }
      if (starsDraft.step === "amount") {
        const amount = Number(text.trim().replace(/[^0-9]/g, ""));
        if (!Number.isInteger(amount) || amount < 1 || amount > 100000) {
          await sendPlainTelegramMessage(managerChat, "Введите целое количество Stars от 1 до 100 000.", token);
          return NextResponse.json({ ok: true, stars: "invalid_amount" });
        }
        const next = { ...starsDraft, amount, step: "confirm" as const, updatedAt: new Date().toISOString() };
        await saveTelegramStarsDraft(next);
        await sendPlainTelegramMessage(managerChat, `Проверьте заявку:\n\nПолучатель: <b>${escapeHtml(next.username || "")}</b>\nКоличество: <b>${amount} Stars</b>\n\nПодтвердить действие?`, token, {
          inline_keyboard: [[
            { text: "Да, продолжить", callback_data: `stars_confirm:${managerChat}` },
            { text: "Отмена", callback_data: `stars_cancel:${managerChat}` },
          ]],
        });
        return NextResponse.json({ ok: true, stars: "confirm" });
      }
    }
    const saved = await saveTelegramAccountNoticeTemplate(
      managerChat,
      text,
      (message?.entities || []).filter((entity) => entity.type && Number.isFinite(entity.offset) && Number.isFinite(entity.length)).map((entity) => ({
        type: entity.type as string,
        offset: Number(entity.offset),
        length: Number(entity.length),
        ...(entity.custom_emoji_id ? { custom_emoji_id: entity.custom_emoji_id } : {}),
      }))
    );
    if (saved) {
      await sendPlainTelegramMessage(managerChat, "Текст для Telegram-аккаунта сохранён.", token);
      return NextResponse.json({ ok: true, managerTemplate: true });
    }
  }
  const loginToken = text.match(/^\/start\s+login_([a-f0-9-]{20,80})/i)?.[1];

  if (managerRemembered && message?.chat?.id) {
    await flushPendingReferralClaims(message.chat.id, token);
  }

  if (!loginToken && isStartCommand(text) && message?.chat?.id) {
    if (message.from?.id) {
      const freshLoginToken = await createPendingTelegramLogin();
      const saved = await savePendingTelegramLogin(freshLoginToken, message.from);
      if (saved) {
        await sendTelegramMessage(
          message.chat.id,
          "Готово. Нажмите кнопку ниже, чтобы войти в личный кабинет Ecliptic Store.",
          token,
          freshLoginToken
        );
        return NextResponse.json({ ok: true, loginPrompt: true });
      }
    }
    await sendWelcomeMessage(message.chat.id, token);
    return NextResponse.json({ ok: true, welcome: true });
  }

  if (!loginToken || !message?.from?.id || !message.chat?.id) {
    if (!loginToken && message?.chat?.id && text && !text.startsWith("/") && managerUsername !== "ecliptic_store_pmr") {
      const { processTelegramPaymentUpdate } = await import("../payment-webhook/route");
      return processTelegramPaymentUpdate(update as never);
    }
    return NextResponse.json({ ok: true, ignored: true });
  }

  const loginSaved = await savePendingTelegramLogin(loginToken, message.from);
  if (!loginSaved) {
    await sendWelcomeMessage(message.chat.id, token);
    return NextResponse.json({ ok: true, welcome: true, staleLoginToken: true });
  }

  await sendTelegramMessage(
    message.chat.id,
    "Готово. Нажмите кнопку ниже, чтобы войти в личный кабинет Ecliptic Store.",
    token,
    loginToken
  );

  return NextResponse.json({ ok: true });
}
