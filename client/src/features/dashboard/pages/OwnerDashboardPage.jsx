import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';
import timeAgo from '../../../utils/timeAgo.js';
import '../owner-dashboard.css';

const WINDOWS = [
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' },
  { value: '90d', label: '90d' },
];

const HISTORY_FILTERS = [
  { value: 'all', label: 'All changes' },
  { value: 'price', label: 'Price' },
  { value: 'stock', label: 'Stock' },
  { value: 'created', label: 'Created' },
];

const ACTIVITY_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'orders', label: 'Orders / Requests' },
  { value: 'bookings', label: 'Bookings' },
  { value: 'products', label: 'Product edits' },
  { value: 'views', label: 'Views & clicks' },
  { value: 'engagement', label: 'Bookmarks & deals' },
];

function shortDate(isoDate) {
  const [, month, day] = String(isoDate || '').split('-');
  if (!month || !day) return isoDate;
  return `${Number(day)}/${Number(month)}`;
}

function formatSource(source) {
  const map = {
    owner_create: 'Created',
    owner_edit: 'Owner edit',
    market_bulk: 'Bulk restock',
    market_edit: 'Market edit',
    item_request_fulfilled: 'Order fulfilled',
    checkout: 'Checkout',
    baseline: 'Baseline',
  };
  return map[source] || source;
}

function activityCategory(type = '') {
  if (type.startsWith('item_request') || type === 'grocery_order') return 'orders';
  if (type.startsWith('service_')) return 'bookings';
  if (type.startsWith('product_')) return 'products';
  if (type === 'shop_visit' || type === 'website_view' || type === 'business_click') return 'views';
  return 'engagement';
}

function activityBadge(type = '') {
  const cat = activityCategory(type);
  if (cat === 'orders') return { label: 'Order', cls: 'is-good' };
  if (cat === 'bookings') return { label: 'Booking', cls: 'is-warn' };
  if (cat === 'products') return { label: 'Product', cls: '' };
  if (cat === 'views') return { label: 'Visit', cls: 'is-muted' };
  return { label: 'Activity', cls: '' };
}

function changeTypeBadge(changeType) {
  if (changeType === 'created') return { label: 'Created', cls: 'is-muted' };
  if (changeType === 'price_change') return { label: 'Price', cls: 'is-warn' };
  if (changeType === 'stock_change') return { label: 'Stock', cls: '' };
  return { label: 'Price & Stock', cls: 'is-good' };
}

function OrdersPerDayChart({ data }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const width = 560;
  const height = 210;
  const pad = { top: 18, right: 12, bottom: 28, left: 34 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxVal = Math.max(1, ...data.map((d) => d.total));
  const stepX = data.length ? plotW / data.length : plotW;
  const barW = Math.max(3, Math.min(24, stepX * 0.66));
  const labelStride = Math.max(1, Math.ceil(data.length / 7));

  const active = hoverIdx !== null ? data[hoverIdx] : null;
  const tooltipLeft =
    hoverIdx !== null && data.length
      ? `${((pad.left + stepX * hoverIdx + stepX / 2) / width) * 100}%`
      : '50%';

  return (
    <div className="dash-chart-box" onMouseLeave={() => setHoverIdx(null)}>
      {active && (
        <div className="dash-chart-tooltip" style={{ left: tooltipLeft }}>
          <strong>{active.date}</strong>
          <div>Total: {active.total} ({active.units} units)</div>
          <div>Orders: {active.orders} · Requests: {active.requests}</div>
        </div>
      )}
      <svg className="dash-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Orders per day bar chart">
        {[0, 0.5, 1].map((t) => {
          const y = pad.top + plotH * (1 - t);
          return (
            <g key={t}>
              <line x1={pad.left} y1={y} x2={width - pad.right} y2={y} stroke="#e6edf8" strokeDasharray={t === 0 ? undefined : '4 4'} />
              <text x={pad.left - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#6b7f9c">
                {Math.round(maxVal * t)}
              </text>
            </g>
          );
        })}

        {data.map((d, idx) => {
          const x = pad.left + stepX * idx + (stepX - barW) / 2;
          const barH = (d.total / maxVal) * plotH;
          const y = pad.top + plotH - barH;
          const isHovered = hoverIdx === idx;
          return (
            <g key={d.date} onMouseEnter={() => setHoverIdx(idx)}>
              <rect x={pad.left + stepX * idx} y={pad.top} width={stepX} height={plotH} fill="transparent" />
              <rect
                x={x}
                y={d.total > 0 ? y : pad.top + plotH - 2}
                width={barW}
                height={d.total > 0 ? Math.max(3, barH) : 2}
                rx="3"
                fill={d.total === 0 ? '#dbe5f4' : isHovered ? '#183766' : '#2b579e'}
              />
              {(idx % labelStride === 0 || idx === data.length - 1) && (
                <text x={pad.left + stepX * idx + stepX / 2} y={height - 8} textAnchor="middle" fontSize="10" fill="#6b7f9c">
                  {shortDate(d.date)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function DemandVsViewsChart({ data }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const width = 560;
  const height = 210;
  const pad = { top: 18, right: 14, bottom: 28, left: 34 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxVal = Math.max(1, ...data.map((d) => Math.max(d.views, d.demand)));
  const xFor = (idx) => (data.length <= 1 ? pad.left + plotW / 2 : pad.left + (idx / (data.length - 1)) * plotW);
  const yFor = (val) => pad.top + plotH - (val / maxVal) * plotH;

  const viewsPath = data.map((d, idx) => `${idx === 0 ? 'M' : 'L'} ${xFor(idx).toFixed(1)} ${yFor(d.views).toFixed(1)}`).join(' ');
  const demandPath = data.map((d, idx) => `${idx === 0 ? 'M' : 'L'} ${xFor(idx).toFixed(1)} ${yFor(d.demand).toFixed(1)}`).join(' ');
  const viewsArea = data.length
    ? `${viewsPath} L ${xFor(data.length - 1).toFixed(1)} ${(pad.top + plotH).toFixed(1)} L ${xFor(0).toFixed(1)} ${(pad.top + plotH).toFixed(1)} Z`
    : '';
  const labelStride = Math.max(1, Math.ceil(data.length / 7));

  const active = hoverIdx !== null ? data[hoverIdx] : null;
  const tooltipLeft = hoverIdx !== null && data.length ? `${(xFor(hoverIdx) / width) * 100}%` : '50%';

  return (
    <div className="dash-chart-box" onMouseLeave={() => setHoverIdx(null)}>
      {active && (
        <div className="dash-chart-tooltip" style={{ left: tooltipLeft }}>
          <strong>{active.date}</strong>
          <div>Views: {active.views} · Demand: {active.demand}</div>
          <div>Orders: {active.orders} · Bookings: {active.bookings} ({active.conversionRate}%)</div>
        </div>
      )}
      <svg className="dash-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Demand versus views line chart">
        {[0, 0.5, 1].map((t) => {
          const y = pad.top + plotH * (1 - t);
          return (
            <g key={t}>
              <line x1={pad.left} y1={y} x2={width - pad.right} y2={y} stroke="#e6edf8" strokeDasharray={t === 0 ? undefined : '4 4'} />
              <text x={pad.left - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#6b7f9c">
                {Math.round(maxVal * t)}
              </text>
            </g>
          );
        })}

        {viewsArea && <path d={viewsArea} fill="rgba(91, 143, 223, 0.14)" />}
        {viewsPath && <path d={viewsPath} fill="none" stroke="#5b8fdf" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />}
        {demandPath && <path d={demandPath} fill="none" stroke="#15803d" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />}

        {hoverIdx !== null && (
          <line
            x1={xFor(hoverIdx)}
            y1={pad.top}
            x2={xFor(hoverIdx)}
            y2={pad.top + plotH}
            stroke="#94a3b8"
            strokeDasharray="3 3"
          />
        )}

        {data.map((d, idx) => {
          const sliceW = data.length <= 1 ? plotW : plotW / (data.length - 1);
          return (
            <g key={d.date} onMouseEnter={() => setHoverIdx(idx)}>
              <rect x={xFor(idx) - sliceW / 2} y={pad.top} width={sliceW} height={plotH} fill="transparent" />
              {hoverIdx === idx && (
                <>
                  <circle cx={xFor(idx)} cy={yFor(d.views)} r="4" fill="#5b8fdf" stroke="#fff" strokeWidth="1.5" />
                  <circle cx={xFor(idx)} cy={yFor(d.demand)} r="4" fill="#15803d" stroke="#fff" strokeWidth="1.5" />
                </>
              )}
              {(idx % labelStride === 0 || idx === data.length - 1) && (
                <text x={xFor(idx)} y={height - 8} textAnchor="middle" fontSize="10" fill="#6b7f9c">
                  {shortDate(d.date)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function ProductHistoryModal({ productId, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!productId) return undefined;
    const controller = new AbortController();
    setData(null);
    setError('');
    apiRequest(`/analytics/owner/products/${productId}/history`, { signal: controller.signal })
      .then((res) => setData(res))
      .catch((err) => {
        if (err.name !== 'AbortError') setError(err.message || 'Could not load product history.');
      });
    return () => controller.abort();
  }, [productId]);

  useEffect(() => {
    if (!productId) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [productId, onClose]);

  if (!productId) return null;

  return createPortal(
    <div
      className="dash-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="dash-modal" role="dialog" aria-modal="true" aria-labelledby="prod-history-title">
        <button type="button" className="market-modal-close" aria-label="Close history modal" onClick={onClose}>×</button>
        <p className="eyebrow">Price & Stock Timeline</p>
        <h2 id="prod-history-title">{data?.product?.name || 'Product history'}</h2>
        {data?.product && (
          <p className="dash-empty">
            {data.product.business_name} · Current: <strong>৳{data.product.price}</strong> · Stock:{' '}
            <strong>{data.product.stock_quantity}</strong>
          </p>
        )}
        {error && <p className="form-error">{error}</p>}
        {!data && !error && <p className="dash-empty">Loading timeline…</p>}
        {data && (
          <div className="dash-table-wrap">
            <table className="dash-table">
              <thead>
                <tr>
                  <th>Change</th>
                  <th>Price</th>
                  <th>Stock</th>
                  <th>Source</th>
                  <th>By</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {data.history.map((row) => {
                  const badge = changeTypeBadge(row.change_type);
                  return (
                    <tr key={row.id}>
                      <td><span className={`dash-pill ${badge.cls}`}>{badge.label}</span></td>
                      <td>
                        {row.old_price !== null ? `৳${row.old_price} → ` : ''}
                        <strong>৳{row.new_price}</strong>
                      </td>
                      <td>
                        {row.old_stock !== null ? `${row.old_stock} → ` : ''}
                        <strong>{row.new_stock}</strong>
                        {row.stock_delta !== null && row.stock_delta !== 0 && (
                          <span className={row.stock_delta > 0 ? 'dash-delta-up' : 'dash-delta-down'}>
                            {' '}({row.stock_delta > 0 ? `+${row.stock_delta}` : row.stock_delta})
                          </span>
                        )}
                      </td>
                      <td>{formatSource(row.change_source)}</td>
                      <td>{row.changed_by_name || 'System'}</td>
                      <td>{timeAgo(row.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export default function OwnerDashboardPage({ embedded = false }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialBiz = embedded ? '' : (searchParams.get('businessId') || '');

  const [windowRange, setWindowRange] = useState('30d');
  const [businessId, setBusinessId] = useState(initialBiz);
  const [lowStockThreshold, setLowStockThreshold] = useState(5);
  const [auditTab, setAuditTab] = useState('history');
  const [historyFilter, setHistoryFilter] = useState('all');
  const [activityFilter, setActivityFilter] = useState('all');
  const [selectedProductId, setSelectedProductId] = useState(null);

  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = useCallback(async (signal) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        window: windowRange,
        lowStockThreshold: String(lowStockThreshold),
      });
      if (businessId) params.set('businessId', businessId);
      const data = await apiRequest(`/analytics/owner/dashboard?${params}`, { signal });
      setDashboard(data);
    } catch (err) {
      if (err.name !== 'AbortError') setError(err.message || 'Could not load dashboard.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [windowRange, businessId, lowStockThreshold]);

  useEffect(() => {
    const controller = new AbortController();
    loadDashboard(controller.signal);
    return () => controller.abort();
  }, [loadDashboard]);

  function handleBusinessChange(nextId) {
    setBusinessId(nextId);
    if (!embedded) {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (nextId) next.set('businessId', nextId);
        else next.delete('businessId');
        return next;
      }, { replace: true });
    }
  }

  const filteredHistory = useMemo(() => {
    const rows = dashboard?.productHistory || [];
    if (historyFilter === 'all') return rows;
    if (historyFilter === 'price') return rows.filter((r) => r.change_type === 'price_change' || r.change_type === 'price_and_stock');
    if (historyFilter === 'stock') return rows.filter((r) => r.change_type === 'stock_change' || r.change_type === 'price_and_stock');
    return rows.filter((r) => r.change_type === 'created');
  }, [dashboard, historyFilter]);

  const filteredActivities = useMemo(() => {
    const rows = dashboard?.recentActivities || [];
    if (activityFilter === 'all') return rows;
    return rows.filter((r) => activityCategory(r.activity_type) === activityFilter);
  }, [dashboard, activityFilter]);

  const maxProductUnits = Math.max(
    1,
    ...(dashboard?.topProducts || []).map((p) => p.units_count || p.views_count || 0),
  );

  const summary = dashboard?.summary || {};
  const bookings = dashboard?.bookings || { statusBreakdown: {}, recentSessions: [], recentBookings: [] };

  return (
    <section className={`dash-page${embedded ? ' is-embedded' : ''}`}>
      <header className="dash-header">
        <div>
          <p className="eyebrow">Owner Analytics</p>
          <h1>Business Dashboard</h1>
          <p>
            Track orders per day, top products, bookings, demand vs views, low stock alerts,
            user activities, and complete price & stock change history.
          </p>
        </div>

        <div className="dash-controls">
          <select
            aria-label="Filter by business"
            value={businessId}
            onChange={(event) => handleBusinessChange(event.target.value)}
          >
            <option value="">All my shops ({dashboard?.businesses?.length || 0})</option>
            {(dashboard?.businesses || []).map((biz) => (
              <option key={biz.id} value={biz.id}>{biz.name}</option>
            ))}
          </select>

          <div className="dash-seg-group" role="group" aria-label="Time range">
            {WINDOWS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={windowRange === opt.value ? 'is-active' : ''}
                onClick={() => setWindowRange(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Low stock threshold"
            value={lowStockThreshold}
            onChange={(event) => setLowStockThreshold(Number(event.target.value))}
          >
            <option value={5}>Low stock ≤ 5</option>
            <option value={10}>Low stock ≤ 10</option>
            <option value={20}>Low stock ≤ 20</option>
          </select>

          <button type="button" className="category-tab" onClick={() => loadDashboard()}>
            Refresh
          </button>
        </div>
      </header>

      {error && <p className="form-error" role="alert">{error}</p>}
      {loading && !dashboard && <p className="dash-empty">Loading analytics dashboard…</p>}

      {dashboard && dashboard.businesses.length === 0 ? (
        <div className="dash-panel">
          <h2>No businesses yet</h2>
          <p className="dash-empty">
            Create your first business listing in <Link className="text-link" to="/listings">My listings</Link> to start recording sales, views, stock alerts, and product history.
          </p>
        </div>
      ) : dashboard && (
        <>
          <div className="dash-kpi-grid">
            <article className="dash-kpi-card">
              <span className="dash-kpi-label">Orders & Requests</span>
              <strong className="dash-kpi-value">{summary.totalOrders}</strong>
              <span className="dash-kpi-sub">
                {summary.totalUnitsOrdered} units · {summary.pendingRequests} pending
              </span>
            </article>

            <article className="dash-kpi-card">
              <span className="dash-kpi-label">Bookings</span>
              <strong className="dash-kpi-value">{summary.totalBookings}</strong>
              <span className="dash-kpi-sub">
                {bookings.liveBookedNow} active · {bookings.liveAvailableNow} available now
              </span>
            </article>

            <article className="dash-kpi-card">
              <span className="dash-kpi-label">Shop & Web Views</span>
              <strong className="dash-kpi-value">{summary.totalViews}</strong>
              <span className="dash-kpi-sub">Last {dashboard.days} days</span>
            </article>

            <article className="dash-kpi-card">
              <span className="dash-kpi-label">Demand vs Views</span>
              <strong className="dash-kpi-value">{summary.conversionRate}%</strong>
              <span className="dash-kpi-sub">
                {summary.totalDemand} demand / {summary.totalViews} views
              </span>
            </article>

            <article className={`dash-kpi-card${summary.outOfStockCount > 0 ? ' is-alert' : summary.lowStockCount > 0 ? ' is-warn' : ''}`}>
              <span className="dash-kpi-label">Low Stock Alerts</span>
              <strong className="dash-kpi-value">{summary.lowStockCount}</strong>
              <span className="dash-kpi-sub">
                {summary.outOfStockCount} out of stock (≤ {dashboard.lowStockThreshold})
              </span>
            </article>

            <article className="dash-kpi-card">
              <span className="dash-kpi-label">Price/Stock Edits</span>
              <strong className="dash-kpi-value">{summary.historyChangesCount}</strong>
              <span className="dash-kpi-sub">Recorded in audit log</span>
            </article>
          </div>

          <div className="dash-grid-2">
            <article className="dash-panel">
              <div className="dash-panel-head">
                <div>
                  <h2>Orders per day</h2>
                  <p>Combined orders and non-rejected customer item requests</p>
                </div>
                <div className="dash-legend">
                  <span><i style={{ background: '#2b579e' }} /> Orders & requests</span>
                </div>
              </div>
              <OrdersPerDayChart data={dashboard.ordersPerDay} />
            </article>

            <article className="dash-panel">
              <div className="dash-panel-head">
                <div>
                  <h2>Demand vs views</h2>
                  <p>Daily shop/website views compared to orders + bookings</p>
                </div>
                <div className="dash-legend">
                  <span><i style={{ background: '#5b8fdf' }} /> Views</span>
                  <span><i style={{ background: '#15803d' }} /> Demand</span>
                </div>
              </div>
              <DemandVsViewsChart data={dashboard.demandVsViews} />
            </article>
          </div>

          <div className="dash-grid-2">
            <article className="dash-panel">
              <div className="dash-panel-head">
                <div>
                  <h2>Top products</h2>
                  <p>Click any item to view its complete price & stock timeline</p>
                </div>
              </div>
              {dashboard.topProducts.length === 0 ? (
                <p className="dash-empty">No active products yet.</p>
              ) : (
                <div className="dash-product-list">
                  {dashboard.topProducts.map((product) => {
                    const metric = product.units_count || product.views_count || 0;
                    const pct = Math.max(metric > 0 ? 6 : 0, Math.round((metric / maxProductUnits) * 100));
                    return (
                      <button
                        key={product.id}
                        type="button"
                        className="dash-product-row"
                        onClick={() => setSelectedProductId(product.id)}
                      >
                        <div className="dash-product-top">
                          <strong>{product.name}</strong>
                          <span className={`dash-pill${product.stock_quantity === 0 ? ' is-bad' : product.stock_quantity <= dashboard.lowStockThreshold ? ' is-warn' : ' is-good'}`}>
                            Stock: {product.stock_quantity}
                          </span>
                        </div>
                        <div className="dash-product-meta">
                          <span>{product.business_name}</span>
                          <span>৳{product.price}</span>
                          <span>{product.units_count} units ({product.orders_count} orders)</span>
                          <span>Est. ৳{product.estimated_revenue}</span>
                          <span>{product.views_count} inspects</span>
                        </div>
                        <div className="dash-bar-track">
                          <div className="dash-bar-fill" style={{ width: `${pct}%` }} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </article>

            <article className="dash-panel">
              <div className="dash-panel-head">
                <div>
                  <h2>Bookings & service sessions</h2>
                  <p>Live staff status, bookings, and completed service history</p>
                </div>
              </div>
              <div className="dash-stat-strip">
                <span className="dash-pill is-warn">{bookings.liveBookedNow || 0} booked / busy now</span>
                <span className="dash-pill is-good">{bookings.liveAvailableNow || 0} staff available</span>
                {Object.entries(bookings.statusBreakdown || {}).map(([status, count]) => (
                  <span key={status} className="dash-pill is-muted">{status}: {count}</span>
                ))}
              </div>

              {bookings.recentSessions.length === 0 && bookings.recentBookings.length === 0 ? (
                <p className="dash-empty">No bookings or completed service sessions yet.</p>
              ) : (
                <div className="dash-mini-list">
                  {bookings.recentSessions.map((session) => (
                    <div key={session.id} className="dash-mini-item">
                      <div>
                        <strong>{session.customer_name}</strong>
                        <small style={{ display: 'block' }}>
                          {session.provider_name || 'Staff'} · {session.business_name}
                        </small>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <span className="dash-pill is-good">{session.worked_minutes} min</span>
                        <small style={{ display: 'block' }}>{timeAgo(session.ended_at)}</small>
                      </div>
                    </div>
                  ))}
                  {bookings.recentBookings.map((bk) => (
                    <div key={bk.id} className="dash-mini-item">
                      <div>
                        <strong>{bk.service_name}</strong>
                        <small style={{ display: 'block' }}>
                          {bk.customer_name || 'Customer'} · {bk.business_name}
                        </small>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <span className="dash-pill is-muted">{bk.status}</span>
                        <small style={{ display: 'block' }}>{timeAgo(bk.created_at)}</small>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </article>
          </div>

          <article className="dash-panel">
            <div className="dash-panel-head">
              <div>
                <h2>Low stock alerts</h2>
                <p>Active inventory items at or below {dashboard.lowStockThreshold} units (service-display items excluded)</p>
              </div>
              <Link className="category-tab" to="/listings">Manage inventory →</Link>
            </div>
            {dashboard.lowStock.length === 0 ? (
              <p className="dash-empty">All tracked products are stocked above {dashboard.lowStockThreshold} units.</p>
            ) : (
              <div className="dash-lowstock-grid">
                {dashboard.lowStock.map((item) => (
                  <div
                    key={item.id}
                    className={`dash-lowstock-card ${item.is_out_of_stock ? 'is-out' : 'is-low'}`}
                  >
                    <div className="dash-product-top" style={{ width: '100%' }}>
                      <strong>{item.name}</strong>
                      <span className={`dash-pill ${item.is_out_of_stock ? 'is-bad' : 'is-warn'}`}>
                        {item.is_out_of_stock ? 'Out of stock' : `${item.stock_quantity} left`}
                      </span>
                    </div>
                    <small style={{ color: 'var(--muted)' }}>
                      {item.business_name} · ৳{item.price} / {item.quantity_unit}
                    </small>
                    <button
                      type="button"
                      className="text-link"
                      style={{ background: 'none', border: 0, cursor: 'pointer', padding: 0, fontSize: '0.82rem' }}
                      onClick={() => setSelectedProductId(item.id)}
                    >
                      View price & stock history →
                    </button>
                  </div>
                ))}
              </div>
            )}
          </article>

          <article className="dash-panel">
            <div className="dash-tabs">
              <div className="dash-tab-btns" role="tablist" aria-label="Audit logs">
                <button
                  type="button"
                  role="tab"
                  aria-selected={auditTab === 'history'}
                  className={`dash-tab-btn${auditTab === 'history' ? ' is-active' : ''}`}
                  onClick={() => setAuditTab('history')}
                >
                  Product History ({dashboard.productHistory.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={auditTab === 'activities'}
                  className={`dash-tab-btn${auditTab === 'activities' ? ' is-active' : ''}`}
                  onClick={() => setAuditTab('activities')}
                >
                  User Activities ({dashboard.recentActivities.length})
                </button>
              </div>

              <div className="dash-filter-pills">
                {(auditTab === 'history' ? HISTORY_FILTERS : ACTIVITY_FILTERS).map((opt) => {
                  const activeVal = auditTab === 'history' ? historyFilter : activityFilter;
                  const setter = auditTab === 'history' ? setHistoryFilter : setActivityFilter;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      className={`dash-filter-pill${activeVal === opt.value ? ' is-active' : ''}`}
                      onClick={() => setter(opt.value)}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {auditTab === 'history' ? (
              filteredHistory.length === 0 ? (
                <p className="dash-empty">No product history records match this filter yet.</p>
              ) : (
                <div className="dash-table-wrap">
                  <table className="dash-table">
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>Change</th>
                        <th>Price</th>
                        <th>Stock</th>
                        <th>Source</th>
                        <th>By</th>
                        <th>When</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredHistory.map((row) => {
                        const badge = changeTypeBadge(row.change_type);
                        const priceDelta =
                          row.old_price !== null && row.new_price !== null
                            ? row.new_price - row.old_price
                            : null;
                        return (
                          <tr key={row.id}>
                            <td>
                              <strong>{row.product_name}</strong>
                              <div style={{ color: 'var(--muted)', fontSize: '0.76rem' }}>{row.business_name}</div>
                            </td>
                            <td><span className={`dash-pill ${badge.cls}`}>{badge.label}</span></td>
                            <td>
                              {row.old_price !== null && row.old_price !== row.new_price ? `৳${row.old_price} → ` : ''}
                              <strong>৳{row.new_price}</strong>
                              {priceDelta !== null && Math.abs(priceDelta) >= 0.01 && (
                                <span className={priceDelta > 0 ? 'dash-delta-up' : 'dash-delta-down'}>
                                  {' '}{priceDelta > 0 ? '↑' : '↓'}
                                </span>
                              )}
                            </td>
                            <td>
                              {row.old_stock !== null && row.old_stock !== row.new_stock ? `${row.old_stock} → ` : ''}
                              <strong>{row.new_stock}</strong>
                              {row.stock_delta !== null && row.stock_delta !== 0 && (
                                <span className={row.stock_delta > 0 ? 'dash-delta-up' : 'dash-delta-down'}>
                                  {' '}({row.stock_delta > 0 ? `+${row.stock_delta}` : row.stock_delta})
                                </span>
                              )}
                            </td>
                            <td>{formatSource(row.change_source)}</td>
                            <td>{row.changed_by_name || 'System'}</td>
                            <td>{timeAgo(row.created_at)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
            ) : filteredActivities.length === 0 ? (
              <p className="dash-empty">No user activities recorded for this filter yet.</p>
            ) : (
              <div className="dash-table-wrap">
                <table className="dash-table">
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Activity</th>
                      <th>Shop</th>
                      <th>User</th>
                      <th>When</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredActivities.map((act) => {
                      const badge = activityBadge(act.activity_type);
                      return (
                        <tr key={act.id}>
                          <td><span className={`dash-pill ${badge.cls}`}>{badge.label}</span></td>
                          <td>
                            <strong>{act.summary || act.activity_type}</strong>
                            {act.product_name && (
                              <div style={{ color: 'var(--muted)', fontSize: '0.76rem' }}>{act.product_name}</div>
                            )}
                          </td>
                          <td>{act.business_name || '—'}</td>
                          <td>{act.actor_name || 'Guest'}</td>
                          <td>{timeAgo(act.created_at)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </article>
        </>
      )}

      <ProductHistoryModal productId={selectedProductId} onClose={() => setSelectedProductId(null)} />
    </section>
  );
}
