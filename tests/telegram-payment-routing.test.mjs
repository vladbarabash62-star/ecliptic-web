import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
const source = readFileSync(join(rootDir, "app", "api", "telegram", "payment-webhook", "route.ts"), "utf8");

assert.match(source, /const shouldSendPaymentDetails = Boolean\(\s*resolvedPayment\.hasPayment[\s\S]*?isInstantPurchaseRequest/);
assert.match(source, /sendOrderInstructions\([\s\S]*?resolvedPayment\.amount,\s*true,\s*resolvedPayment\.product/);
assert.match(source, /if \(replied && shouldSendPaymentDetails\) \{/);
assert.match(source, /"brawl-stars": \[[^\]]*"brawl pass", "brawl pass plus", "бравл пасс", "бравл пас"\]/);
assert.match(source, /другой регион\|pass\|пасс/);
assert.match(source, /const paymentPrice = budgetBundle\?\.priceRub \?\? offer\?\.priceRub;/);
assert.doesNotMatch(source, /steamDollarAmount|Math\.round\(steamDollarAmount/);
assert.match(source, /const orderProductText = normalizeProductQuery\(extractOrderProduct\(orderMessage\)\);/);
assert.match(source, /const orderPrice = offer\?\.priceRub;/);

console.log("PASS telegram-payment-routing.test.mjs");
