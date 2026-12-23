import { shopImagesSql } from '../businesses/business-images.js';
import { query } from '../../config/database.js';

const WINDOW_INTERVALS = {
  '7d': '7 days',
  '30d': '30 days',
  all: null,
};

/**
 * Persists a batch of analytics events for active businesses in a single query.
 */
export async function recordAnalyticsEvents(events, { userId = null } = {}) {
  if (!events.length) return 0;

  const businessIds = events.map((event) => event.businessId);
  const eventTypes = events.map((event) => event.eventType);
  const sources = events.map((event) => event.source || 'businesses_page');
  const sessionIds = events.map((event) => event.sessionId || null);
  const metadataList = events.map((event) => JSON.stringify(event.metadata || {}));

  const result = await query(
    `WITH input_rows AS (
       SELECT *
       FROM UNNEST(
         $1::uuid[],
         $2::shop_event_type[],
         $3::varchar[],
         $4::varchar[],
         $5::jsonb[]
       ) AS t(business_id, event_type, source, session_id, metadata)
     )
     INSERT INTO shop_analytics_events (business_id, user_id, session_id, event_type, source, metadata)
     SELECT b.id, $6::uuid, i.session_id, i.event_type, i.source, COALESCE(i.metadata, '{}'::jsonb)
     FROM input_rows i
     JOIN businesses b ON b.id = i.business_id AND b.status = 'active'
     RETURNING business_id, event_type, source, session_id, metadata`,
    [businessIds, eventTypes, sources, sessionIds, metadataList, userId],
  );

  // Mirror high-signal visitor actions into user_activities for owner audit feeds (skip impression noise).
  const notable = result.rows.filter((row) => row.event_type !== 'impression');
  if (notable.length) {
    try {
      const actBusinessIds = notable.map((r) => r.business_id);
      const actTypes = notable.map((r) => (
        r.event_type === 'interaction' && r.metadata?.action
          ? `interaction_${String(r.metadata.action).slice(0, 40)}`
          : r.event_type
      ));
      const actSessions = notable.map((r) => r.session_id || null);
      const actSummaries = notable.map((r) => {
        if (r.event_type === 'shop_visit') return 'Visited virtual shop';
        if (r.event_type === 'website_view') return 'Viewed shop storefront website';
        if (r.event_type === 'business_click') return 'Clicked shop from directory';
        if (r.event_type === 'grocery_order') return 'Placed a grocery request';
        const action = r.metadata?.action || 'interaction';
        return `Shop action: ${String(action).replace(/_/g, ' ')}`;
      });
      const actMeta = notable.map((r) => JSON.stringify({ source: r.source, ...(r.metadata || {}) }));
      await query(
        `INSERT INTO user_activities (business_id, user_id, session_id, activity_type, entity_type, entity_id, summary, metadata)
         SELECT b_id, $7::uuid, sess, a_type, 'business', b_id, summ, meta
         FROM UNNEST($1::uuid[], $2::varchar[], $3::varchar[], $4::varchar[], $5::jsonb[])
              AS t(b_id, sess, a_type, summ, meta)
         WHERE $6::boolean = TRUE`,
        [actBusinessIds, actSessions, actTypes, actSummaries, actMeta, true, userId],
      );
    } catch (error) {
      console.warn('Could not mirror analytics events into user_activities:', error.message);
    }
  }

  return result.rowCount;
}

/**
 * Aggregates multi-factor metrics across analytics events, grocery requests, orders,
 * bookmarks, reviews, bookings, and product catalog depth for active businesses.
 */
export async function fetchTrendingCandidates({ window = '30d', category = '', area = '', search = '' }) {
  const interval = WINDOW_INTERVALS[window] ?? WINDOW_INTERVALS['30d'];

  // Fetch global filter options alongside the matching rows, even for an empty search.
  const { rows: [result] } = await query(
    `WITH cutoff AS (
         SELECT CASE WHEN $1::text IS NULL THEN NULL::timestamptz ELSE NOW() - $1::interval END AS since_at
       ),
       event_stats AS (
         SELECT e.business_id,
                COUNT(*) FILTER (WHERE e.event_type = 'impression')::int AS impressions,
                COUNT(*) FILTER (WHERE e.event_type = 'business_click')::int AS business_clicks,
                COUNT(*) FILTER (WHERE e.event_type = 'shop_visit')::int AS shop_visits,
                COUNT(*) FILTER (WHERE e.event_type = 'website_view')::int AS website_views,
                COUNT(*) FILTER (WHERE e.event_type = 'interaction')::int AS interactions,
                COUNT(*) FILTER (WHERE e.event_type = 'grocery_order')::int AS grocery_order_events,
                COUNT(*) FILTER (
                  WHERE e.created_at >= NOW() - INTERVAL '24 hours' AND e.event_type <> 'impression'
                )::int AS recent_events_24h
         FROM shop_analytics_events e
         CROSS JOIN cutoff c
         WHERE c.since_at IS NULL OR e.created_at >= c.since_at
         GROUP BY e.business_id
       ),
       grocery_request_stats AS (
         SELECT p.business_id,
                COUNT(*) FILTER (WHERE ir.status <> 'rejected')::int AS grocery_requests_count,
                COUNT(*) FILTER (WHERE ir.status = 'provided')::int AS fulfilled_requests_count,
                COALESCE(SUM(ir.quantity) FILTER (WHERE ir.status <> 'rejected'), 0)::int AS grocery_units,
                COUNT(*) FILTER (WHERE ir.status <> 'rejected' AND ir.created_at >= NOW() - INTERVAL '24 hours')::int AS recent_requests_24h
         FROM item_requests ir
         JOIN products p ON p.id = ir.product_id
         CROSS JOIN cutoff c
         WHERE c.since_at IS NULL OR ir.created_at >= c.since_at
         GROUP BY p.business_id
       ),
       order_item_totals AS (
         SELECT oi.order_id, SUM(oi.quantity)::int AS total_units
         FROM order_items oi
         GROUP BY oi.order_id
       ),
       order_stats AS (
         SELECT o.business_id,
                COUNT(*) FILTER (WHERE o.status NOT IN ('cancelled', 'pending'))::int AS orders_count,
                COUNT(*) FILTER (WHERE o.status = 'delivered')::int AS delivered_orders_count,
                COALESCE(SUM(oit.total_units) FILTER (WHERE o.status NOT IN ('cancelled', 'pending')), 0)::int AS order_units
         FROM orders o
         LEFT JOIN order_item_totals oit ON oit.order_id = o.id
         CROSS JOIN cutoff c
         WHERE c.since_at IS NULL OR o.created_at >= c.since_at
         GROUP BY o.business_id
       ),
       bookmark_stats AS (
         SELECT bk.business_id, COUNT(*)::int AS bookmarks_count
         FROM bookmarks bk
         CROSS JOIN cutoff c
         WHERE c.since_at IS NULL OR bk.created_at >= c.since_at
         GROUP BY bk.business_id
       ),
       review_stats AS (
         SELECT s.business_id, COUNT(*)::int AS reviews_count
         FROM reviews r
         JOIN services s ON s.id = r.service_id
         CROSS JOIN cutoff c
         WHERE c.since_at IS NULL OR r.created_at >= c.since_at
         GROUP BY s.business_id
       ),
       booking_stats AS (
         SELECT s.business_id, COUNT(*) FILTER (WHERE bk.status NOT IN ('cancelled', 'rejected'))::int AS bookings_count
         FROM bookings bk
         JOIN services s ON s.id = bk.service_id
         CROSS JOIN cutoff c
         WHERE c.since_at IS NULL OR bk.created_at >= c.since_at
         GROUP BY s.business_id
       ),
       product_stats AS (
         SELECT p.business_id,
                COUNT(*)::int AS product_count,
                MIN(p.price) AS min_price,
                MAX(p.price) AS max_price
         FROM products p
         WHERE p.is_active = TRUE
         GROUP BY p.business_id
       ), candidates AS (
       SELECT b.id, b.name, b.slug, b.description, b.category, b.city, b.area, b.address,
              ${shopImagesSql}, b.website_url, b.is_verified, b.created_at,
              COALESCE(ps.product_count, 0) AS product_count,
              ps.min_price,
              ps.max_price,
              COALESCE(es.impressions, 0) AS impressions,
              COALESCE(es.business_clicks, 0) AS business_clicks,
              COALESCE(es.shop_visits, 0) AS shop_visits,
              COALESCE(es.website_views, 0) AS website_views,
              COALESCE(es.interactions, 0) AS interactions,
              COALESCE(es.grocery_order_events, 0) AS grocery_order_events,
              (COALESCE(es.recent_events_24h, 0) + COALESCE(grs.recent_requests_24h, 0))::int AS recent_events_24h,
              COALESCE(grs.grocery_requests_count, 0) AS grocery_requests_count,
              COALESCE(grs.fulfilled_requests_count, 0) AS fulfilled_requests_count,
              (COALESCE(grs.grocery_units, 0) + COALESCE(os.order_units, 0))::int AS grocery_units,
              COALESCE(os.orders_count, 0) AS orders_count,
              COALESCE(os.delivered_orders_count, 0) AS delivered_orders_count,
              COALESCE(bs.bookmarks_count, 0) AS bookmarks_count,
              COALESCE(rs.reviews_count, 0) AS reviews_count,
              COALESCE(bks.bookings_count, 0) AS bookings_count
       FROM businesses b
       LEFT JOIN product_stats ps ON ps.business_id = b.id
       LEFT JOIN event_stats es ON es.business_id = b.id
       LEFT JOIN grocery_request_stats grs ON grs.business_id = b.id
       LEFT JOIN order_stats os ON os.business_id = b.id
       LEFT JOIN bookmark_stats bs ON bs.business_id = b.id
       LEFT JOIN review_stats rs ON rs.business_id = b.id
       LEFT JOIN booking_stats bks ON bks.business_id = b.id
       WHERE b.status = 'active'
         AND ($2 = '' OR LOWER(b.category) = LOWER($2))
         AND ($3 = '' OR LOWER(COALESCE(b.area, b.city, '')) = LOWER($3))
         AND ($4 = '' OR b.name ILIKE '%' || $4 || '%'
                       OR b.category ILIKE '%' || $4 || '%'
                       OR b.city ILIKE '%' || $4 || '%'
                       OR COALESCE(b.area, '') ILIKE '%' || $4 || '%')
       )
       SELECT COALESCE((SELECT json_agg(c) FROM candidates c), '[]'::json) AS businesses,
              ARRAY(SELECT DISTINCT category FROM businesses WHERE status='active' ORDER BY category) AS categories,
              ARRAY(SELECT DISTINCT COALESCE(NULLIF(area,''), city) AS location
                    FROM businesses WHERE status='active' AND COALESCE(NULLIF(area,''), city) IS NOT NULL
                    ORDER BY location) AS areas`,
    [interval, category, area, search],
  );
  // json_agg bypasses pg's usual timestamp conversion.
  const rows = result.businesses.map(shop => ({ ...shop, created_at: new Date(shop.created_at) }));
  return { rows, filters: { categories: result.categories, areas: result.areas } };
}
