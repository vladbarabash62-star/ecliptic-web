export const TELEGRAM_NFT_ITEMS = [
  { name: "Liberty Figure", price: 265, image: "liberty-figure.jpg" },
  { name: "Ice Cream", price: 210, image: "ice-cream.jpg" },
  { name: "Cookie Heart", price: 170, image: "cookie-heart.jpg" },
  { name: "Faith Amulet", price: 170, image: "faith-amulet.jpg" },
  { name: "Chill Flame", price: 160, image: "chill-flame.jpg" },
  { name: "Jester Hat", price: 160, image: "jester-hat.jpg" },
] as const;

export function isTelegramNftRequest(text: string) {
  const normalized = text.toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const words = ` ${normalized} `;
  return / (?:nft|nfts|нфт|нфти|нфтшка|нфтшки|нфтшку|гифт|гифты|gifts) /.test(words)
    || / (?:подарки тг|подарок телеграм|подарки телеграм) /.test(words)
    || TELEGRAM_NFT_ITEMS.some(({ name }) => words.includes(` ${name.toLowerCase()} `));
}

export function telegramNftCaption() {
  return `<b>${TELEGRAM_NFT_ITEMS.map(({ name, price }) => `${name} - ${price}р`).join("\n")}</b>`;
}
