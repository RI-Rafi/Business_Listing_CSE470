import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import L from 'leaflet';
import { addBusinessMapTiles, DHAKA_CENTER } from '../business-map.js';
import { apiRequest } from '../../../api/http.js';
import { trackBusinessImpressions, trackShopClick } from '../../../api/analytics.js';

const emptyFilters = { search: '', category: '', area: '', minPrice: '', maxPrice: '' };

function enableShopHover(marker) {
  let closeTimer;
  const keepOpen = () => window.clearTimeout(closeTimer);
  const closeSoon = () => {
    keepOpen();
    closeTimer = window.setTimeout(() => marker.closePopup(), 200);
  };
  marker.on('mouseover', () => {
    keepOpen();
    marker.openPopup();
  });
  marker.on('mouseout', closeSoon);
  marker.on('popupopen', ({ popup }) => {
    const card = popup.getElement();
    card.addEventListener('mouseenter', keepOpen);
    card.addEventListener('mouseleave', closeSoon);
  });
  marker.on('popupclose', ({ popup }) => {
    keepOpen();
    const card = popup.getElement();
    card.removeEventListener('mouseenter', keepOpen);
    card.removeEventListener('mouseleave', closeSoon);
  });
  marker.on('remove', keepOpen);
}

export default function MapPage() {
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('business');
  const [filters, setFilters] = useState(emptyFilters);
  const [moreFilters, setMoreFilters] = useState(false);
  const [loading, setLoading] = useState(true);
  const mapRef = useRef(null);
  const [options, setOptions] = useState({ categories: [], areas: [] });
  const [businesses, setBusinesses] = useState([]);
  const [error, setError] = useState('');
  const mapDiv = useRef(null);
  const layerRef = useRef(null);

  // 1. Create the map once
  useEffect(() => {
    const map = L.map(mapDiv.current).setView(DHAKA_CENTER, 12);
    addBusinessMapTiles(map);
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    apiRequest('/businesses/filters').then(setOptions).catch((e) => setError(e.message));
    const resize = new ResizeObserver(() => map.invalidateSize({ animate: false }));
    resize.observe(mapDiv.current);
    return () => { resize.disconnect(); map.remove(); };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const values = Object.fromEntries(Object.keys(emptyFilters).map(key => [key, params.get(key) || '']));
    setFilters(values);
    setLoading(true);
    setError('');
    setBusinesses([]);
    async function load() {
      try {
        const query = new URLSearchParams(Object.entries(values).filter(([, value]) => value !== ''));
        query.set('limit', '50');
        const { data } = await apiRequest('/businesses?' + query, { signal: controller.signal });
        if (controller.signal.aborted) return;
        let items = data;
        let selected = data.find(item => item.id === selectedId);
        if (selectedId && !selected) {
          // A shared shop can fall outside the map's regular results page.
          setBusinesses(data);
          const result = await apiRequest('/businesses/' + encodeURIComponent(selectedId), { signal: controller.signal });
          if (controller.signal.aborted) return;
          selected = result.business;
          items = [selected, ...data];
        }
        if (selected) {
          setFilters(current => current.search === values.search ? { ...current, search: selected.name } : current);
        }
        setBusinesses(items);
        trackBusinessImpressions(items.map(item => item.id), 'map_page');
      } catch (err) {
        if (!controller.signal.aborted) setError(err.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [params, selectedId]);

  function search(event) {
    event.preventDefault();
    setMoreFilters(false);
    setParams(Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== '')));
  }

  // 3. Redraw markers whenever the results change
  useEffect(() => {
    const layer = layerRef.current;
    layer.clearLayers();
    const points = [];
    let selectedMarker;
    businesses.filter((b) => b.latitude != null && b.longitude != null).forEach((b) => {
      const box = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = b.name;
      const link = document.createElement('a');
      link.href = `/businesses/${b.id}`;
      link.textContent = 'View virtual shop';
      link.addEventListener('click', () => trackShopClick(b.id, 'map_page'));
      box.className = 'shop-map-card';
      box.append(title);
      const details = [b.category, b.area || b.city].filter(Boolean).join(' · ');
      for (const text of [details, b.address].filter(Boolean)) {
        const line = document.createElement('span');
        line.textContent = text;
        box.append(line);
      }
      box.append(link);
      const point = [Number(b.latitude), Number(b.longitude)];
      points.push(point);
      const marker = L.circleMarker(point, { radius: 9, color: '#0a7d4f', fillOpacity: 0.8 })
        .bindPopup(box)
        .addTo(layer);
      if (window.matchMedia('(any-hover: hover)').matches) enableShopHover(marker);
      if (b.id === selectedId) selectedMarker = marker;
    });
    if (selectedMarker) {
      mapRef.current.setView(selectedMarker.getLatLng(), 15, { animate: false });
      selectedMarker.openPopup();
    } else if (points.length) {
      mapRef.current.fitBounds(points, { padding: [24, 24], maxZoom: 15 });
    }
  }, [businesses, selectedId]);

  function change(key, value) { setFilters({ ...filters, [key]: value }); }
  function reset() { setMoreFilters(false); setFilters(emptyFilters); setParams({}); }

  return (
    <section className="page-section map-page">
      <div className="map-viewport">
      <h1>Find businesses on the map</h1>
      {error && <p role="alert">{error}</p>}

      <form className="map-filters" onSubmit={search}>
        <label className="map-name">Business name<input placeholder="Search by name" value={filters.search} onChange={(e) => change('search', e.target.value)} /></label>
        <div id="map-extra-filters" className="map-extra-filters" data-open={moreFilters}>
        <label>Category<select value={filters.category} onChange={(e) => change('category', e.target.value)}>
          <option value="">All categories</option>
          {options.categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select></label>
        <label>Area<select value={filters.area} onChange={(e) => change('area', e.target.value)}>
          <option value="">All areas</option>
          {options.areas.map((a) => <option key={a} value={a}>{a}</option>)}
        </select></label>
        <label>Min price (BDT)<input type="number" min="0" step="any" placeholder="Any" value={filters.minPrice} onChange={(e) => change('minPrice', e.target.value)} /></label>
        <label>Max price (BDT)<input type="number" min="0" step="any" placeholder="Any" value={filters.maxPrice} onChange={(e) => change('maxPrice', e.target.value)} /></label>
        </div>
        <div className="map-filter-actions"><button className="button button-small">Search map</button>
        <button type="button" className="category-tab map-filter-toggle" aria-controls="map-extra-filters" aria-expanded={moreFilters} onClick={() => setMoreFilters(!moreFilters)}>Filters</button>
        <button type="button" className="category-tab" onClick={reset}>Clear filters</button></div>
      </form>

      <div ref={mapDiv} className="map-box" />
      </div>

      <h2 aria-live="polite">{loading ? 'Loading businesses…' : businesses.length + (businesses.length === 1 ? ' result' : ' results')}</h2>
      <div className="directory-grid map-results">
        {businesses.map((b) => {
          const thumbnail = b.cover_image_url || b.logo_url;
          return (
            <article className="directory-card map-result" key={b.id}>
              {thumbnail && <img src={thumbnail} alt="" loading="lazy" decoding="async" />}
              <div>
                <p className="eyebrow">{b.category} · {b.area || b.city}</p>
                <h3>{b.name}</h3>
                {b.min_price && <p>Price: ৳{Number(b.min_price)} – ৳{Number(b.max_price)}</p>}
                <Link className="button button-small" to={`/businesses/${b.id}`} state={{ source: 'map_page' }} onClick={() => trackShopClick(b.id, 'map_page')}>View virtual shop</Link>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
