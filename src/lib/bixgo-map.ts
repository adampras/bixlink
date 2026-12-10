import { z } from 'zod';

export const MAP_CATEGORIES = ['entrance', 'motor_lane', 'home', 'store', 'food', 'mall', 'public'] as const;
export const mapPointSchema = z.object({
  name: z.string().trim().min(3).max(100), category: z.enum(MAP_CATEGORIES),
  lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180),
  detail: z.string().trim().max(200), note: z.string().trim().max(120),
  photo: z.string().max(200).nullable(), public: z.boolean(),
});
export const mapSettingsSchema = z.object({ enabled: z.boolean(), reward: z.number().min(0).max(1000), limit: z.number().int().min(1).max(20), budget: z.number().min(0).max(1000000), auto: z.boolean(), min: z.number().min(0).max(100000) });
export const mapConfigSchema = z.object({ enabled: z.boolean(), reward_bix: z.coerce.number(), daily_limit: z.number(), budget_bix: z.coerce.number(), auto_approve: z.boolean().default(true), min_claim_bix: z.coerce.number().default(100) });
/** Map rewards collect in their own vault and move to the main Wallet only from the minimum set by Owner 1. */
export function vaultProgress(available: number, min: number) {
  const have = Math.max(0, available), need = Math.max(0, min);
  return { ready: have > 0 && have >= need, missing: Math.max(0, +(need - have).toFixed(6)), pct: need <= 0 ? (have > 0 ? 100 : 0) : Math.min(100, Math.floor((have / need) * 100)) };
}
export const mapSummarySchema = z.object({ available: z.coerce.number(), pending: z.coerce.number(), transferred: z.coerce.number(), approved: z.number(), submitted: z.number(), map_used: z.coerce.number(), pool_used: z.coerce.number() });
export function contributorRank(count: number) { return count > 20 ? 'Master Mapper' : count > 5 ? 'Local Explorer' : count > 0 ? 'New Contributor' : 'Community Contributor'; }
export const categoryLabel: Record<typeof MAP_CATEGORIES[number], string> = { entrance: 'Entrance', motor_lane: 'Motorbike lane', home: 'House', store: 'Store', food: 'Food & drink', mall: 'Mall / shopping centre', public: 'Public facility' };
/** A named place found next to a chosen map point. */
export type NearbyPlace = { id: string; name: string; category: typeof MAP_CATEGORIES[number]; lat: number; lng: number; meters: number };
type RawFeature = { properties?: { name?: string; osm_key?: string; osm_value?: string; osm_id?: number }; geometry?: { coordinates?: number[] } };
const FOOD = new Set(['restaurant', 'cafe', 'fast_food', 'food_court', 'bar', 'pub', 'ice_cream', 'biergarten']);
const NOT_PLACES = new Set(['highway', 'place', 'boundary', 'waterway', 'natural', 'landuse', 'railway']);
/** Map category for an OpenStreetMap tag pair. */
export function placeCategory(key: string, value: string): typeof MAP_CATEGORIES[number] {
  if (key === 'amenity' && FOOD.has(value)) return 'food';
  if (key === 'shop') return value === 'mall' || value === 'department_store' ? 'mall' : 'store';
  if (key === 'amenity' && value === 'marketplace') return 'store';
  if (key === 'building' && ['house', 'residential', 'apartments', 'detached', 'terrace'].includes(value)) return 'home';
  return 'public';
}
export function metersBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371000 * 2 * Math.asin(Math.sqrt(h)));
}
/** Named places only (roads and areas are not places), nearest first, one row per name. */
export function pickNearby(features: RawFeature[], at: { lat: number; lng: number }, limit = 6): NearbyPlace[] {
  const seen = new Set<string>(), out: NearbyPlace[] = [];
  for (const f of features) {
    const name = f.properties?.name?.trim() ?? '', key = f.properties?.osm_key ?? '', lng = f.geometry?.coordinates?.[0], lat = f.geometry?.coordinates?.[1];
    if (name.length < 3 || !key || NOT_PLACES.has(key) || typeof lat !== 'number' || typeof lng !== 'number' || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ id: `${key}-${f.properties?.osm_id ?? name}`, name: name.slice(0, 100), category: placeCategory(key, f.properties?.osm_value ?? ''), lat, lng, meters: metersBetween(at, { lat, lng }) });
  }
  return out.sort((a, b) => a.meters - b.meters).slice(0, limit);
}
/** The nearest detected place is filled in by itself only when the member is standing at it. */
export const AUTO_PICK_METERS = 35;
/** One readable address line from OpenStreetMap address parts, capped to the stored length. */
export function addressLine(a: Record<string, string | undefined> | null | undefined): string {
  if (!a) return '';
  const road = [a['road'] ?? a['pedestrian'] ?? a['footway'], a['house_number']].filter(Boolean).join(' No. ');
  const parts = [road, a['neighbourhood'] ?? a['hamlet'], a['suburb'] ?? a['village'], a['city_district'] ?? a['county'], a['city'] ?? a['town'] ?? a['municipality'], a['state'], a['postcode']];
  return [...new Set(parts.filter((x): x is string => !!x))].join(', ').slice(0, 200);
}
