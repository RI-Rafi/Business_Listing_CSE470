import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { apiRequest } from '../../../api/http.js';
import { trackBusinessImpressions, trackShopClick } from '../../../api/analytics.js';

const DHAKA_CENTER = [23.7806, 90.4075];
const GEO_KEY = import.meta.env.VITE_GEOAPIFY_KEY;
const emptyFilters = { search: '', category: '', area: '', minPrice: '', maxPrice: '' };

export default function MapPage() {
  const [filters, setFilters] = useState(emptyFilters);
  const [options, setOptions] = useState({ categories: [], areas: [] });
  const [businesses, setBusinesses] = useState([]);
  const [error, setError] = useState('');
  const mapDiv = useRef(null);
  const layerRef = useRef(null);

  // 1. Create the map once
  useEffect(() => {
    const map = L.map(mapDiv.current).setView(DHAKA_CENTER, 12);
    if (GEO_KEY) L.tileLayer(`https://maps.geoapify.com/v1/tile/osm-bright/{z}/{x}/{y}.png?apiKey=${GEO_KEY}`, {
      maxZoom: 18,
      updateWhenIdle: true,
      updateWhenZooming: false,
      keepBuffer: 1,
      attribution: '© Geoapify, © OpenStreetMap contributors',
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    apiRequest('/businesses/filters').then(setOptions).catch((e) => setError(e.message));
    return () => map.remove();
  }, []);

  // 2. Load businesses (called on first load and on every search)
  async function search(event, activeFilters = filters) {
    if (event) event.preventDefault();
    const params = new URLSearchParams({ limit: '50' });
    Object.entries(activeFilters).forEach(([key, value]) => { if (value !== '') params.set(key, value); });
    try {
      const { data } = await apiRequest(`/businesses?${params}`);
      setBusinesses(data);
      trackBusinessImpressions(data.map((item) => item.id), 'map_page');
      setError('');
    } catch (e) { setError(e.message); }
  }
  useEffect(() => { search(); }, []);

  // 3. Redraw markers whenever the results change
  useEffect(() => {
    const layer = layerRef.current;
    layer.clearLayers();
    businesses.filter((b) => b.latitude && b.longitude).forEach((b) => {
      const box = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = b.name;
      const link = document.createElement('a');
      link.href = `/businesses/${b.id}`;
      link.textContent = 'View virtual shop';
      link.addEventListener('click', () => trackShopClick(b.id, 'map_page'));
      box.append(title, document.createElement('br'), `${b.category} · ${b.area || b.city}`, document.createElement('br'), link);
      L.circleMarker([Number(b.latitude), Number(b.longitude)], { radius: 9, color: '#0a7d4f', fillOpacity: 0.8 })
        .bindPopup(box)
        .addTo(layer);
    });
  }, [businesses]);

  function change(key, value) { setFilters({ ...filters, [key]: value }); }
  function reset() { setFilters(emptyFilters); search(null, emptyFilters); }

  return (
    <section className="page-section map-page">
      <h1>Find businesses in Dhaka</h1>
      {!GEO_KEY && <p>Add VITE_GEOAPIFY_KEY to client/.env to show the map.</p>}
      {error && <p role="alert">{error}</p>}

      <form className="map-filters" onSubmit={search}>
        <input placeholder="Search by name" value={filters.search} onChange={(e) => change('search', e.target.value)} />
        <select value={filters.category} onChange={(e) => change('category', e.target.value)}>
          <option value="">All categories</option>
          {options.categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={filters.area} onChange={(e) => change('area', e.target.value)}>
          <option value="">All areas</option>
          {options.areas.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <input type="number" min="0" placeholder="Min price" value={filters.minPrice} onChange={(e) => change('minPrice', e.target.value)} />
        <input type="number" min="0" placeholder="Max price" value={filters.maxPrice} onChange={(e) => change('maxPrice', e.target.value)} />
        <button className="button">Search</button>
        <button type="button" className="category-tab" onClick={reset}>Clear</button>
      </form>

      <div ref={mapDiv} className="map-box" />

      <h2>{businesses.length} result(s)</h2>
      <div className="directory-grid">
        {businesses.map((b) => (
          <article className="directory-card" key={b.id}>
            <p className="eyebrow">{b.category} · {b.area || b.city}</p>
            <h3>{b.name}</h3>
            {b.min_price && <p>Price: ৳{Number(b.min_price)} – ৳{Number(b.max_price)}</p>}
            <Link className="button button-small" to={`/businesses/${b.id}`} state={{ source: 'map_page' }} onClick={() => trackShopClick(b.id, 'map_page')}>View virtual shop</Link>
          </article>
        ))}
      </div>
    </section>
  );
}
