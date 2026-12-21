import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { isTelegramNftRequest, TELEGRAM_NFT_ITEMS, telegramNftCaption } from '../lib/telegramNftCatalog.ts';

for (const query of ['есть NFT?', 'заказать нфт', 'нфтшки', 'Cookie Heart', 'подарки тг']) {
  assert.equal(isTelegramNftRequest(query), true, query);
}
assert.equal(isTelegramNftRequest('купить Telegram Stars'), false);
assert.deepEqual(TELEGRAM_NFT_ITEMS.map(({ name, price }) => [name, price]), [
  ['Liberty Figure', 265], ['Ice Cream', 210], ['Cookie Heart', 170],
  ['Faith Amulet', 170], ['Chill Flame', 160], ['Jester Hat', 160],
]);
for (const { image } of TELEGRAM_NFT_ITEMS) {
  assert.ok(existsSync(new URL(`../public/nft/${image}`, import.meta.url)), image);
}
assert.ok(telegramNftCaption().startsWith('<b>Liberty Figure - 265р\n'));
assert.ok(telegramNftCaption().endsWith('Jester Hat - 160р</b>'));
