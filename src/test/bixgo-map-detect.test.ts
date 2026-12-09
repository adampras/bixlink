import { describe, expect, it } from 'vitest';
import { addressLine, AUTO_PICK_METERS, mapPointSchema, pickNearby, placeCategory } from '@/lib/bixgo-map';

const at = { lat: 1.3006, lng: 103.8452 };
const f = (name: string, osm_key: string, osm_value: string, lng: number, lat: number, osm_id = 1) => ({ properties: { name, osm_key, osm_value, osm_id }, geometry: { coordinates: [lng, lat] } });

describe('BIXGO map place detection', () => {
  it('recognises eateries, malls, shops and public places', () => {
    expect(placeCategory('amenity', 'restaurant')).toBe('food');
    expect(placeCategory('amenity', 'cafe')).toBe('food');
    expect(placeCategory('shop', 'mall')).toBe('mall');
    expect(placeCategory('shop', 'shoes')).toBe('store');
    expect(placeCategory('amenity', 'place_of_worship')).toBe('public');
    expect(placeCategory('building', 'house')).toBe('home');
  });
  it('lists named places nearest first and never offers a road as a place', () => {
    const list = pickNearby([f('Handy Road', 'highway', 'residential', 103.8454, 1.3005), f('Bata', 'shop', 'shoes', 103.8460, 1.3020, 2), f('Co Chung', 'amenity', 'restaurant', 103.8452, 1.3007, 3), f('Co Chung', 'amenity', 'restaurant', 103.8452, 1.3007, 4), f('', 'shop', 'toys', 103.8452, 1.3006, 5)], at);
    expect(list.map(p => p.name)).toEqual(['Co Chung', 'Bata']);
    expect(list[0]?.category).toBe('food');
    expect(list[0]?.meters).toBeLessThanOrEqual(AUTO_PICK_METERS);
    expect(list[1]?.meters).toBeGreaterThan(AUTO_PICK_METERS);
  });
  it('builds one address line and keeps it within the stored length', () => {
    expect(addressLine({ road: 'Jalan Ismail Marzuki', neighbourhood: 'Lingk. Karang Tapen', suburb: 'Kel. Cilinaya', county: 'Kec. Cakranegara', city: 'Mataram', state: 'Nusa Tenggara Barat', postcode: '83127' })).toBe('Jalan Ismail Marzuki, Lingk. Karang Tapen, Kel. Cilinaya, Kec. Cakranegara, Mataram, Nusa Tenggara Barat, 83127');
    expect(addressLine({ road: 'x'.repeat(300) }).length).toBe(200);
    expect(addressLine(null)).toBe('');
  });
  it('accepts the new categories and still requires a name of 3 letters', () => {
    const base = { lat: 1, lng: 1, detail: '', note: '', photo: null, public: false };
    expect(mapPointSchema.safeParse({ ...base, name: 'Warung Bu Sri', category: 'food' }).success).toBe(true);
    expect(mapPointSchema.safeParse({ ...base, name: 'Plaza', category: 'mall' }).success).toBe(true);
    expect(mapPointSchema.safeParse({ ...base, name: 'ab', category: 'home' }).success).toBe(false);
  });
});
