import assert from 'node:assert/strict';
import { TELEGRAM_COLLOQUIAL_ALIASES as aliases } from '../lib/telegramColloquialAliases.ts';
import { isStandaloneTelegramQuery, matchTelegramAlias } from '../lib/telegramProductMatching.ts';

function identify(message) {
  return Object.entries(aliases)
    .map(([slug, words]) => ({ slug, match: matchTelegramAlias(message, words) }))
    .filter(({ match }) => match)
    .sort((a, b) => b.match.score - a.match.score)[0]?.slug;
}

for (const [message, slug] of [
  ['стимом', 'steam'], ['BP в стандоффе', 'standoff-2'], ['голда танки', 'world-of-tanks'],
  ['бп', 'brawl-stars'], ['юсишки', 'pubg-mobile'], ['млбб', 'mobile-legends'],
  ['голд пасс', 'clash-of-clans'], ['пасс рояль', 'clash-royale'], ['алмазы фф', 'free-fire'],
  ['робуксов', 'roblox'], ['майнкойны', 'minecraft'], ['крмп', 'radmir-rp'],
  ['блекраша', 'black-russia'], ['кодм', 'call-of-duty-mobile'], ['эпик геймз', 'epic-games-topup'],
  ['в-баксы', 'fortnite'], ['пс5', 'playstation'], ['дф', 'delta-force'],
  ['тг прем', 'telegram-premium'], ['тг звёзды', 'telegram-stars'], ['тг акки', 'telegram-accounts'],
  ['монеты тт', 'tiktok'], ['дс нитро', 'discord-nitro'], ['ютуб прем', 'youtube-premium'],
  ['сбп', 'sbp-payment'], ['спотифай', 'spotify-premium'], ['гпт плюс', 'chatgpt-plus'],
  ['курсор аи', 'cursor'], ['вывод с карты рф', 'card-withdrawal-rf'],
  ['вывод с карты мд', 'card-withdrawal-md'], ['нфт', 'nft'], ['нетфликсу', 'netflix'], ['тонкойн', 'ton'],
]) assert.equal(identify(message), slug, message);

assert.equal(identify('батон'), undefined);
assert.equal(isStandaloneTelegramQuery('BP в стандоффе', Object.values(aliases).flat()), true);
assert.equal(isStandaloneTelegramQuery('я вчера играл в стандоффе', Object.values(aliases).flat()), false);

for (const message of ['вот', 'Вот', 'на вот', 'На Вот', 'вот куплю']) {
  assert.equal(identify(message), undefined, message);
  assert.equal(isStandaloneTelegramQuery(message, Object.values(aliases).flat()), false, message);
}
assert.equal(identify('wot'), 'world-of-tanks');

const { isUnspecifiedAccountRequest, isTelegramAccountClarification } = await import('../lib/telegramProductMatching.ts');
assert.equal(isUnspecifiedAccountRequest('Нужен аккаунт'), true);
assert.equal(isUnspecifiedAccountRequest('нужно аккаунт ТГ'), false);
assert.equal(isTelegramAccountClarification('Тг'), true);
assert.equal(isTelegramAccountClarification('на вот'), false);
assert.equal(identify('аккаунт тг'), 'telegram-accounts');
