import { env } from '../../config/env.js';

// Rough rectangle around Dhaka: lon1,lat1,lon2,lat2
const DHAKA_RECT = '90.30,23.68,90.52,23.92';

export async function geocodeDhaka(address) {
  if (!env.GEOAPIFY_API_KEY || !address || !address.trim()) return null;
  try {
    const url = `https://api.geoapify.com/v1/geocode/search?text=${encodeURIComponent(address + ', Dhaka, Bangladesh')}&filter=rect:${DHAKA_RECT}&limit=1&apiKey=${env.GEOAPIFY_API_KEY}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    const p = data.features?.[0]?.properties;
    if (!p) return null;
    return { lat: p.lat, lng: p.lon, area: p.suburb || p.neighbourhood || p.district || null };
  } catch {
    return null;
  }
}