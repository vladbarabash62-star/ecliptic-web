const GENERIC_ALIASES = new Set([
  "голда", "голды", "голду", "голдой", "голд", "золото", "bp", "бп", "гем", "гемы", "гемов", "гемам", "гемсы",
  "алмазы", "алмазов", "алмаза", "алм", "даймонды", "diamonds", "юси", "юсишек", "юсишки", "юс", "uc", "уц", "уцшек",
  "cp", "сипи", "сп", "зв", "звезды", "звезд", "звезду", "звездой", "звезда", "звездам", "старс", "старсы", "старсов", "stars",
  "прем", "премиум", "премка", "премку", "премки", "premium", "нитро", "нитры", "нитру", "буст", "бусты", "бустов",
  "монеты", "монет", "коины", "саб", "сабка", "сабку", "сабки", "прайм", "битсы", "bits", "акк", "акки", "аккаунт", "аккаунты",
]);

export function normalizeTelegramAlias(value: string) {
  return value.toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

export function matchTelegramAlias(message: string, aliases: string[]) {
  const words = ` ${normalizeTelegramAlias(message)} `;
  let best: { alias: string; score: number } | null = null;
  for (const raw of aliases) {
    const alias = normalizeTelegramAlias(raw);
    if (!alias || !words.includes(` ${alias} `)) continue;
    const score = (GENERIC_ALIASES.has(alias) ? 0 : 1000) + alias.length;
    if (!best || score > best.score) best = { alias, score };
  }
  return best;
}

export function isStandaloneTelegramQuery(message: string, aliases: string[]) {
  let remaining = ` ${normalizeTelegramAlias(message)} `;
  let matched = false;
  const phrases = [...new Set(aliases.map(normalizeTelegramAlias).filter(Boolean))].sort((a, b) => b.length - a.length);
  for (const phrase of phrases) {
    const target = ` ${phrase} `;
    if (remaining.includes(target)) {
      matched = true;
      remaining = remaining.split(target).join(" ");
    }
  }
  return matched && remaining.trim().split(/\s+/).every((word) => !word || /^(в|на|по|для|из|игра|игре|пожалуйста|плз|pls|\d+)$/.test(word));
}

export function isUnspecifiedAccountRequest(message: string) {
  return /^(?:(?:нужен|нужна|нужно|хочу|купить|куплю|продайте) )?(?:аккаунт|акк)(?: пожалуйста)?$/.test(normalizeTelegramAlias(message));
}

export function isTelegramAccountClarification(message: string) {
  return /^(?:тг|tg|telegram|телеграм|телега)(?: пожалуйста)?$/.test(normalizeTelegramAlias(message));
}
