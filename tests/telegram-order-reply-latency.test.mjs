import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const source = readFileSync(fileURLToPath(new URL("../app/api/telegram/payment-webhook/route.ts", import.meta.url)), "utf8");
const decision = source.slice(source.indexOf("async function handleDecision("), source.indexOf("export async function processTelegramPaymentUpdate("));
assert.ok(decision.indexOf('if (!callback || !/^pay:') < decision.indexOf("await getManagerChatId()"));
assert.match(source, /const receivedAt = Date\.now\(\)/);
assert.match(source, /!shouldWelcome, receivedAt \+ DEFAULT_AUTO_REPLY_DELAY_MS/);
assert.match(source, /const remaining = replyNotBefore - Date\.now\(\)/);
const orderPath = source.slice(source.indexOf("if (orderCode) {", source.indexOf("export async function processTelegramPaymentUpdate(")), source.indexOf("let resolvedPayment = await resolveProductRequest"));
assert.ok(orderPath.indexOf("await sendOrderInstructions(") < orderPath.indexOf("await saveTelegramProductContext("));
