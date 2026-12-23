// Planned prices are informational until an administrator changes the catalog.
export function plannedCatalogPrice(price: number): number | undefined {
  if (!Number.isFinite(price) || price <= 0) return undefined;
  const increase = Math.min(25, Math.max(5, Math.ceil(price / 100) * 5));
  return Math.round((price + increase) * 100) / 100;
}
