/**
 * Scheduled internal BIX reference price. The server (bix_ref_price / bix_price_plan_state) decides the
 * price and who follows it; these helpers only mirror the ladder for the admin preview and member badge.
 */
export type PricePlanConfig = { mode: 'step' | 'custom'; start_price: number; step_usd: number; target_usd: number; custom_prices: number[] };
export type PriceMe = { in_scope: boolean; price: number; base: number; stage?: number; last_stage?: number; next_price?: number | null; next_at?: string | null; target?: number; own_market?: boolean; movement?: unknown };

const r6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Number of the final stage (stage 0 is the starting price). */
export function lastStage(c: PricePlanConfig): number {
  if (c.mode === 'custom' && c.custom_prices.length > 0) return c.custom_prices.length - 1;
  if (!(c.step_usd > 0)) return 0;
  return Math.max(0, Math.ceil(r6((c.target_usd - c.start_price) / c.step_usd)));
}

/** Reference price of a stage: start + monthly increase × stage, never above the target; or the custom list. */
export function stagePrice(c: PricePlanConfig, stage: number): number {
  const n = Math.max(0, Math.floor(stage));
  if (c.mode === 'custom' && c.custom_prices.length > 0) return c.custom_prices[Math.min(n, c.custom_prices.length - 1)] ?? c.start_price;
  return r6(Math.min(c.target_usd, c.start_price + c.step_usd * n));
}

/** Every stage price from the start to the final stage. */
export const ladder = (c: PricePlanConfig) => Array.from({ length: lastStage(c) + 1 }, (_, n) => stagePrice(c, n));

/** Parses "0.5, 0.65 0.85" into prices; null when any entry is not a price between 0.01 and 1000. */
export function parseCustomPrices(text: string): number[] | null {
  const parts = text.split(/[\s,;]+/).filter(Boolean);
  if (parts.length < 1 || parts.length > 120) return null;
  const out = parts.map(Number);
  return out.every(n => Number.isFinite(n) && n >= 0.01 && n <= 1000) ? out : null;
}

/** BIX received for a USD value at a reference price. */
export const bixForUsd = (usd: number, price: number) => price > 0 ? r6(usd / price) : 0;

/** Whole days left until the next scheduled price, never negative. */
export function daysUntil(nextAt: string | null | undefined, now: number): number | null {
  if (!nextAt) return null;
  const t = new Date(nextAt).getTime();
  return Number.isFinite(t) ? Math.max(0, Math.ceil((t - now) / 86_400_000)) : null;
}

/** Rescales the display-only market simulation so it moves around the member's own reference price. */
export function scaleMovement(movement: unknown, base: number, price: number): unknown {
  if (!movement || typeof movement !== 'object' || !(base > 0) || !(price > 0) || Math.abs(price - base) < 1e-9) return movement;
  const m = movement as Record<string, unknown>; const k = price / base;
  const s = (v: unknown) => typeof v === 'number' ? v * k : v;
  return { ...m, base: s(m['base']), lower: s(m['lower']), upper: s(m['upper']) };
}

/**
 * The price and display chart a member sees. Admin 2's network (own_market) shows only the chart Admin 2 set —
 * a fixed line when none is set — never Admin 1's; scheduled-price members see Admin 1's chart moved to their price.
 */
export function memberMarket(mine: PriceMe | null | undefined, basePrice: number, baseMovement: unknown): { price: number; movement: unknown } {
  if (!mine?.in_scope || !(mine.price > 0)) return { price: basePrice, movement: baseMovement };
  if (mine.own_market) return { price: mine.price, movement: mine.movement ?? null };
  return { price: mine.price, movement: scaleMovement(baseMovement, basePrice, mine.price) };
}
