import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export const DHAKA_CENTER = [23.7806, 90.4075];

export function addBusinessMapTiles(map) {
  const key = import.meta.env.VITE_GEOAPIFY_KEY;
  const url = key
    ? `https://maps.geoapify.com/v1/tile/osm-bright/{z}/{x}/{y}.png?apiKey=${key}`
    : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  L.tileLayer(url, {
    maxZoom: 18,
    updateWhenIdle: true,
    updateWhenZooming: false,
    keepBuffer: 1,
    attribution: (key ? '© Geoapify, ' : '') + '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
}
