import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import ShopImage from '../../../components/ShopImage.jsx';
import { apiRequest } from '../../../api/http.js';
import {
  isSafeHttpUrl,
  trackBusinessImpressions,
  trackShopClick,
  trackWebsiteView,
} from '../../../api/analytics.js';

const WINDOW_OPTIONS = [
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'all', label: 'All time' },
];

const SORT_OPTIONS = [
  { value: 'score', label: 'Combined trending score' },
  { value: 'visits', label: 'Most visited virtual shops' },
  { value: 'clickRate', label: 'Highest click rate' },
  { value: 'websiteViews', label: 'Most website views' },
  { value: 'interactions', label: 'Most interactions' },
  { value: 'groceryOrders', label: 'Most grocery orders' },
];

const FACTOR_SEGMENTS = [
  { key: 'visits', label: 'Shop Visits', color: '#2b579e' },
  { key: 'clickRate', label: 'Click Rate', color: '#0a7d4f' },
  { key: 'websiteViews', label: 'Website Views', color: '#5b8fdf' },
  { key: 'interactions', label: 'Interactions', color: '#d97706' },
  { key: 'groceryOrdering', label: 'Grocery Ordering', color: '#c0392b' },
  { key: 'momentumAndQuality', label: 'Momentum & Quality', color: '#7c3aed' },
];

export default function TrendingPage() {
  const [windowRange, setWindowRange] = useState('30d');
  const [sort, setSort] = useState('score');
  const [category, setCategory] = useState('');
  const [area, setArea] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [includeUnvisited, setIncludeUnvisited] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [payload, setPayload] = useState({
    summary: {
      totalTrendingShops: 0,
      hasActiveActivity: false,
      totalShopVisits: 0,
      avgClickRate: 0,
      totalWebsiteViews: 0,
      totalInteractions: 0,
      totalGroceryOrders: 0,
    },
    filters: { categories: [], areas: [] },
    data: [],
  });

  const activeLoad = useRef(null);
  const loadTrending = useCallback(async () => {
    activeLoad.current?.abort();
    const controller = new AbortController();
    activeLoad.current = controller;
    const { signal } = controller;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({
      window: windowRange,
      sort,
      limit: '50',
      includeUnvisited: String(includeUnvisited),
    });
    if (category) params.set('category', category);
    if (area) params.set('area', area);
    if (search) params.set('search', search);

    try {
      const response = await apiRequest(`/analytics/trending?${params}`, { signal });
      if (signal.aborted) return;
      setPayload(response);
      if (response.data?.length) {
        trackBusinessImpressions(
          response.data.map((item) => item.id),
          'trending_page',
        );
      }
    } catch (requestError) {
      if (!signal.aborted) setError(requestError.message);
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [area, category, includeUnvisited, search, sort, windowRange]);

  useEffect(() => {
    loadTrending();
    return () => activeLoad.current?.abort();
  }, [loadTrending]);

  function handleSearchSubmit(event) {
    event.preventDefault();
    setSearch(searchInput.trim());
  }

  function resetFilters() {
    setCategory('');
    setArea('');
    setSearchInput('');
    setSearch('');
    setSort('score');
    setIncludeUnvisited(false);
  }

  const { summary, filters, data: shops } = payload;

  return (
    <section className="trending-page">
      <div className="trending-hero">
        <div>
          <p className="eyebrow">Live multi-factor ranking</p>
          <h1>Trending virtual shops</h1>
          <p className="trending-subtitle">
            Ranks the most visited virtual shops from the Businesses directory by combining click
            rate, website views, customer interactions, grocery ordering, and 24-hour momentum.
          </p>
        </div>

        <div className="trending-hero-actions">
          <div className="trending-window-pills" role="group" aria-label="Time window">
            {WINDOW_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`window-pill${windowRange === option.value ? ' is-active' : ''}`}
                onClick={() => setWindowRange(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <div className="trending-quick-links">
            <button type="button" className="category-tab" onClick={loadTrending} disabled={loading}>
              {loading ? 'Refreshing…' : 'Refresh rankings'}
            </button>
            <Link className="text-link" to="/businesses">Browse Businesses →</Link>
          </div>
        </div>
      </div>

      <section className="trending-summary-grid" aria-label="Trending overview metrics">
        <article className="trending-kpi-card">
          <span>Trending shops</span>
          <strong>{summary.totalTrendingShops}</strong>
        </article>
        <article className="trending-kpi-card">
          <span>Virtual shop visits</span>
          <strong>{summary.totalShopVisits}</strong>
        </article>
        <article className="trending-kpi-card">
          <span>Avg click rate</span>
          <strong>{summary.avgClickRate}%</strong>
        </article>
        <article className="trending-kpi-card">
          <span>Website views</span>
          <strong>{summary.totalWebsiteViews}</strong>
        </article>
        <article className="trending-kpi-card">
          <span>Interactions</span>
          <strong>{summary.totalInteractions}</strong>
        </article>
        <article className="trending-kpi-card">
          <span>Grocery orders</span>
          <strong>{summary.totalGroceryOrders}</strong>
        </article>
      </section>

      <section className="trending-factors-card" aria-label="Scoring factor weights">
        <div className="trending-factors-head">
          <h2>Multi-factor trending formula</h2>
          <p>Each shop stays ranked in PostgreSQL as real visits, clicks, views, interactions, and grocery orders accumulate.</p>
        </div>
        <div className="factor-legend">
          {FACTOR_SEGMENTS.map((segment) => (
            <span key={segment.key} className="factor-legend-item">
              <i className="factor-dot" style={{ backgroundColor: segment.color }} aria-hidden="true" />
              {segment.label}
            </span>
          ))}
        </div>
      </section>

      <form className="trending-controls" onSubmit={handleSearchSubmit}>
        <input
          aria-label="Search trending virtual shops"
          placeholder="Search shop, category, or area"
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
        />
        <select aria-label="Filter by category" value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">All categories</option>
          {filters.categories.map((cat) => (
            <option key={cat} value={cat}>{cat}</option>
          ))}
        </select>
        <select aria-label="Filter by area" value={area} onChange={(event) => setArea(event.target.value)}>
          <option value="">All areas</option>
          {filters.areas.map((loc) => (
            <option key={loc} value={loc}>{loc}</option>
          ))}
        </select>
        <select aria-label="Sort trending shops by" value={sort} onChange={(event) => setSort(event.target.value)}>
          {SORT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
        <label className="trending-toggle">
          <input
            type="checkbox"
            checked={includeUnvisited}
            onChange={(event) => setIncludeUnvisited(event.target.checked)}
          />
          <span>Include unvisited</span>
        </label>
        <button className="button button-small" type="submit">Apply</button>
        <button className="category-tab" type="button" onClick={resetFilters}>Reset</button>
      </form>

      {error && <p className="form-error page-message" role="alert">{error}</p>}

      {!loading && !error && !summary.hasActiveActivity && shops.length > 0 && (
        <p className="form-success page-message" role="status">
          No shop visits or orders recorded in this window yet — showing active virtual shops ready
          to climb as visitors explore from the Businesses page.
        </p>
      )}

      {loading && !shops.length ? (
        <section className="trending-empty"><p>Calculating trending rankings…</p></section>
      ) : shops.length === 0 ? (
        <section className="trending-empty">
          <h2>No matching trending shops found</h2>
          <p>Try clearing filters or switching to All time.</p>
          <div className="trending-empty-actions">
            <button type="button" className="button button-small" onClick={resetFilters}>Reset filters</button>
            <Link className="category-tab" to="/businesses">Go to Businesses</Link>
          </div>
        </section>
      ) : (
        <div className="trending-list">
          {shops.map((shop) => {
            const totalScore = shop.trendingScore > 0 ? shop.trendingScore : 1;
            const hasWebsite = isSafeHttpUrl(shop.website_url);
            const isGrocery = ['market', 'grocery', 'groceries'].includes(
              shop.category?.trim().toLowerCase(),
            );

            return (
              <article
                key={shop.id}
                className={`trending-card${shop.rank <= 3 ? ` is-top-three rank-${shop.rank}` : ''}`}
              >
                <div className="trending-card-header">
                  <div className="trending-card-identity">
                    <span className={`trending-rank-badge rank-${shop.rank <= 3 ? shop.rank : 'other'}`}>
                      #{shop.rank}
                    </span>
                    <ShopImage business={shop} className="trending-shop-thumb">
                      <span className="trending-shop-avatar" aria-hidden="true">
                        {shop.name.slice(0, 1).toUpperCase()}
                      </span>
                    </ShopImage>
                    <div className="trending-shop-meta">
                      <p className="eyebrow">
                        {shop.category}
                        {shop.area ? ` · ${shop.area}` : ''}
                        {shop.city ? ` · ${shop.city}` : ''}
                        {shop.is_verified ? ' · Verified' : ''}
                      </p>
                      <h3>{shop.name}</h3>
                    </div>
                  </div>

                  <div className="trending-score-pill" title="Combined multi-factor trending score">
                    <span>Trending score</span>
                    <strong>{shop.trendingScore.toFixed(1)}</strong>
                  </div>
                </div>

                {shop.description && <p className="trending-shop-desc">{shop.description}</p>}

                {shop.badges?.length > 0 && (
                  <div className="trending-badges">
                    {shop.badges.map((badge) => (
                      <span key={badge} className="trending-badge">{badge}</span>
                    ))}
                  </div>
                )}

                <div className="trending-metrics-grid">
                  <div className="trending-metric-box">
                    <span>Shop visits</span>
                    <strong>{shop.metrics.shopVisits}</strong>
                    <small>{shop.metrics.recentEvents24h} actions in 24h</small>
                  </div>
                  <div className="trending-metric-box">
                    <span>Click rate</span>
                    <strong>{shop.metrics.clickRate}%</strong>
                    <small>{shop.metrics.businessClicks} / {shop.metrics.impressions} clicks</small>
                  </div>
                  <div className="trending-metric-box">
                    <span>Website views</span>
                    <strong>{shop.metrics.websiteViews}</strong>
                    <small>{hasWebsite ? 'Site + virtual page' : 'Virtual shop views'}</small>
                  </div>
                  <div className="trending-metric-box">
                    <span>Interactions</span>
                    <strong>{shop.metrics.interactions}</strong>
                    <small>{shop.metrics.bookmarks} saved bookmarks</small>
                  </div>
                  <div className="trending-metric-box">
                    <span>Grocery orders</span>
                    <strong>{shop.metrics.groceryOrders}</strong>
                    <small>
                      {shop.metrics.groceryOrders > 0
                        ? `${shop.metrics.groceryUnits} items · ${shop.metrics.fulfilledGroceryOrders} provided`
                        : isGrocery
                          ? 'Market ready'
                          : 'Non-grocery shop'}
                    </small>
                  </div>
                </div>

                <div className="score-breakdown-wrap">
                  <div className="score-bar-track" aria-label="Score factor composition">
                    {FACTOR_SEGMENTS.map((segment) => {
                      const val = shop.scoreBreakdown?.[segment.key] || 0;
                      const pct = Math.max(0, (val / totalScore) * 100);
                      if (pct <= 0) return null;
                      return (
                        <div
                          key={segment.key}
                          className="score-bar-segment"
                          style={{ width: `${pct}%`, backgroundColor: segment.color }}
                          title={`${segment.label}: +${val.toFixed(1)} pts`}
                        />
                      );
                    })}
                  </div>
                </div>

                <div className="trending-card-actions">
                  <Link
                    className="button button-small"
                    to={`/businesses/${shop.id}`}
                    state={{ source: 'trending_page' }}
                    onClick={() => trackShopClick(shop.id, 'trending_page')}
                  >
                    Visit virtual shop
                  </Link>
                  {hasWebsite ? (
                    <a
                      className="category-tab"
                      href={shop.website_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => trackWebsiteView(shop.id, 'trending_page', 'external_website')}
                    >
                      Visit website ↗
                    </a>
                  ) : (
                    <Link className="category-tab" to={`/businesses/${shop.id}/website`}>
                      Shop website
                    </Link>
                  )}
                  {shop.min_price !== null && (
                    <span className="trending-price-range">
                      From ৳{Number(shop.min_price)}
                      {shop.max_price && shop.max_price !== shop.min_price
                        ? ` – ৳${Number(shop.max_price)}`
                        : ''}
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
