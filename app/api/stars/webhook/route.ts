import { NextResponse } from "next/server";
import { safeEqual, validateAdminRequest } from "../../../../lib/security";
import {
  answerStarsCallback,
  configureStarsWebhook,
  editStarsMessage,
  isStarsAdmin,
  sendStarsMessage,
} from "../../../../lib/starsBot";
import {
  clearTelegramStarsDraft,
  getTelegramStarsDraft,
  saveTelegramStarsDraft,
} from "../../../../lib/telegramStarsStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function secretMatches(request: Request) {
  const secret = process.env.STARS_WEBHOOK_SECRET;
  return !secret || safeEqual(request.headers.get("x-telegram-bot-api-secret-token") || "", secret);
}

type StarsUpdate = {
  callback_query?: { id: string; data?: string; from?: { id?: number }; message?: { message_id: number } };
  message?: { from?: { id?: number }; chat?: { id?: number }; text?: string };
};

function adminId(update: StarsUpdate) {
  return update?.callback_query?.from?.id ?? update?.message?.from?.id;
}

function menu() {
  return {
    inline_keyboard: [[{ text: "⭐ Отправить Stars", callback_data: "stars:start" }]],
  };
}

export async function GET(request: Request) {
  const authError = await validateAdminRequest(request);
  if (authError) return authError;
  const result = await configureStarsWebhook(request);
  return NextResponse.json(result, { status: result.ok ? 200 : 503 });
}

export async function POST(request: Request) {
  if (!secretMatches(request)) return NextResponse.json({ ok: false }, { status: 401 });
  const update = await request.json().catch(() => null) as StarsUpdate | null;
  if (!update) return NextResponse.json({ ok: true });

  const chatId = adminId(update);
  if (chatId === undefined || !isStarsAdmin(chatId)) return NextResponse.json({ ok: true });

  const callback = update.callback_query;
  if (callback) {
    if (!callback.id || !callback.message?.message_id) return NextResponse.json({ ok: true });
    await answerStarsCallback(callback.id);
    const data = String(callback.data || "");
    if (data === "stars:start") {
      await saveTelegramStarsDraft({
        chatId,
        step: "username",
        updatedAt: new Date().toISOString(),
      });
      await sendStarsMessage(chatId, "Введите Telegram username получателя (например, @username):");
    } else if (data.startsWith("stars:approve:")) {
      const draft = await getTelegramStarsDraft(chatId);
      if (!draft?.username || !draft.amount || draft.step !== "confirm") {
        await sendStarsMessage(chatId, "Сначала создайте заявку через кнопку ⭐ Отправить Stars.", menu());
      } else {
        await editStarsMessage(chatId, callback.message.message_id, "✅ Заявка подтверждена и передана на ручную оплату.");
        await sendStarsMessage(
          chatId,
          `Получатель: <code>@${draft.username}</code>\nКоличество: <b>${draft.amount} Stars</b>\n\nОткройте официальный Fragment, проверьте получателя и количество Stars, затем завершите оплату вручную в Wallet. PIN и подтверждение кошелька бот не запрашивает.`,
          { inline_keyboard: [[{ text: "Открыть официальный Fragment", url: "https://fragment.com/" }]] },
        );
        await clearTelegramStarsDraft(chatId);
      }
    } else if (data.startsWith("stars:cancel:")) {
      await clearTelegramStarsDraft(chatId);
      await editStarsMessage(chatId, callback.message.message_id, "❌ Заявка отменена.", menu());
    }
    return NextResponse.json({ ok: true });
  }

  const message = update.message;
  if (!message?.chat?.id || message.chat.id !== chatId) return NextResponse.json({ ok: true });
  const text = String(message.text || "").trim();
  if (text === "/start" || text === "/menu") {
    await clearTelegramStarsDraft(chatId);
    await sendStarsMessage(chatId, "Меню управления Ecliptic Stars:", menu());
    return NextResponse.json({ ok: true });
  }

  const draft = await getTelegramStarsDraft(chatId);
  if (!draft) return NextResponse.json({ ok: true });
  if (draft.step === "username") {
    const username = text.replace(/^@/, "").trim();
    if (!/^[A-Za-z0-9_]{3,32}$/.test(username)) {
      await sendStarsMessage(chatId, "Не удалось распознать username. Отправьте его в формате @username.");
    } else {
      await saveTelegramStarsDraft({ ...draft, step: "amount", username, updatedAt: new Date().toISOString() });
      await sendStarsMessage(chatId, "Введите количество Stars целым числом:");
    }
  } else {
    const amount = Number(text.replace(/\s/g, ""));
    if (!Number.isInteger(amount) || amount < 1 || amount > 100000) {
      await sendStarsMessage(chatId, "Введите целое количество Stars от 1 до 100000.");
    } else {
      await saveTelegramStarsDraft({ ...draft, step: "confirm", amount, updatedAt: new Date().toISOString() });
      await sendStarsMessage(chatId, `<b>Проверьте заявку</b>\nUsername: <code>@${draft.username}</code>\nStars: <b>${amount}</b>\n\nПодтвердить отправку?`, {
        inline_keyboard: [[
          { text: "✅ Подтвердить", callback_data: "stars:approve:pending" },
          { text: "❌ Отменить", callback_data: "stars:cancel:pending" },
        ]],
      });
    }
  }
  return NextResponse.json({ ok: true });
}
