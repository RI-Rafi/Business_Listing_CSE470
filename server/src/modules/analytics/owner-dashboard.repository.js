import { query } from '../../config/database.js';
import { listedCategorySql } from '../businesses/business.repository.js';

const WINDOW_DAYS = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
};

function round1(value) {
  const num = Number(value);
  return Number.isFinite(num) ? Math.round(num * 10) / 10 : 0;
}

export async function fetchOwnerDashboard({
  ownerId,
  window = '30d',
  businessId = null,
  lowStockThreshold = 5,
}) {
  const days = WINDOW_DAYS[window] ?? 30;
  const threshold = Math.max(0, Math.min(100, Math.floor(Number(lowStockThreshold) || 5)));

  const businessesRes = await query(
    `SELECT id, name, category, city, area, status, is_verified
     FROM businesses
     WHERE owner_id = $1
     ORDER BY created_at DESC`,
    [ownerId],
  );
  const ownedBusinesses = businessesRes.rows;

  if (businessId && !ownedBusinesses.some((b) => b.id === businessId)) {
    return { notFound: true };
  }

  const targetIds = businessId ? [businessId] : ownedBusinesses.map((b) => b.id);
  if (!targetIds.length) {
    return {
      window,
      days,
      selectedBusinessId: null,
      lowStockThreshold: threshold,
      generatedAt: new Date().toISOString(),
      businesses: [],
      summary: {
        totalOrders: 0,
        totalUnitsOrdered: 0,
        pendingRequests: 0,
        fulfilledRequests: 0,
        totalBookings: 0,
        totalViews: 0,
        totalDemand: 0,
        conversionRate: 0,
        lowStockCount: 0,
        outOfStockCount: 0,
        historyChangesCount: 0,
      },
      ordersPerDay: [],
      demandVsViews: [],
      topProducts: [],
      bookings: {
        totalInWindow: 0,
        liveBookedNow: 0,
        liveAvailableNow: 0,
        statusBreakdown: {},
        recentSessions: [],
        recentBookings: [],
      },
      lowStock: [],
      productHistory: [],
      recentActivities: [],
    };
  }

  const [
    ordersPerDayRes,
    viewsPerDayRes,
    bookingsPerDayRes,
    topProductsRes,
    bookingsStatusRes,
    liveStaffRes,
    recentSessionsRes,
    recentBookingsRes,
    lowStockRes,
    productHistoryRes,
    recentActivitiesRes,
    requestSummaryRes,
  ] = await Promise.all([
    // 1. Orders + item_requests per day
    query(
      `WITH days AS (
         SELECT generate_series(
           CURRENT_DATE - ($2::int - 1),
           CURRENT_DATE,
           INTERVAL '1 day'
         )::date AS day
       ),
       daily_orders AS (
         SELECT o.created_at::date AS day,
                COUNT(DISTINCT o.id)::int AS orders_count,
                COALESCE(SUM(oi.quantity), 0)::int AS order_units
         FROM orders o
         LEFT JOIN order_items oi ON oi.order_id = o.id
         WHERE o.business_id = ANY($1::uuid[])
           AND o.status NOT IN ('cancelled', 'pending')
           AND o.created_at::date >= CURRENT_DATE - ($2::int - 1)
         GROUP BY o.created_at::date
       ),
       daily_requests AS (
         SELECT ir.created_at::date AS day,
                COUNT(*)::int AS requests_count,
                COALESCE(SUM(ir.quantity), 0)::int AS request_units
         FROM item_requests ir
         JOIN products p ON p.id = ir.product_id
         WHERE p.business_id = ANY($1::uuid[])
           AND ir.status <> 'rejected'
           AND ir.created_at::date >= CURRENT_DATE - ($2::int - 1)
         GROUP BY ir.created_at::date
       )
       SELECT TO_CHAR(d.day, 'YYYY-MM-DD') AS date,
              COALESCE(do2.orders_count, 0)::int AS orders,
              COALESCE(dr.requests_count, 0)::int AS requests,
              (COALESCE(do2.orders_count, 0) + COALESCE(dr.requests_count, 0))::int AS total,
              (COALESCE(do2.order_units, 0) + COALESCE(dr.request_units, 0))::int AS units
       FROM days d
       LEFT JOIN daily_orders do2 ON do2.day = d.day
       LEFT JOIN daily_requests dr ON dr.day = d.day
       ORDER BY d.day ASC`,
      [targetIds, days],
    ),

    // 2. Shop & website views per day
    query(
      `WITH days AS (
         SELECT generate_series(
           CURRENT_DATE - ($2::int - 1),
           CURRENT_DATE,
           INTERVAL '1 day'
         )::date AS day
       ),
       daily_views AS (
         SELECT e.created_at::date AS day,
                COUNT(*) FILTER (WHERE e.event_type IN ('shop_visit', 'website_view'))::int AS views,
                COUNT(*) FILTER (WHERE e.event_type = 'business_click')::int AS clicks,
                COUNT(*) FILTER (WHERE e.event_type = 'interaction')::int AS interactions
         FROM shop_analytics_events e
         WHERE e.business_id = ANY($1::uuid[])
           AND e.created_at::date >= CURRENT_DATE - ($2::int - 1)
         GROUP BY e.created_at::date
       )
       SELECT TO_CHAR(d.day, 'YYYY-MM-DD') AS date,
              COALESCE(dv.views, 0)::int AS views,
              COALESCE(dv.clicks, 0)::int AS clicks,
              COALESCE(dv.interactions, 0)::int AS interactions
       FROM days d
       LEFT JOIN daily_views dv ON dv.day = d.day
       ORDER BY d.day ASC`,
      [targetIds, days],
    ),

    // 3. Bookings & service sessions per day
    query(
      `WITH days AS (
         SELECT generate_series(
           CURRENT_DATE - ($2::int - 1),
           CURRENT_DATE,
           INTERVAL '1 day'
         )::date AS day
       ),
       daily_bookings AS (
         SELECT bk.created_at::date AS day, COUNT(*)::int AS cnt
         FROM bookings bk
         JOIN services s ON s.id = bk.service_id
         WHERE s.business_id = ANY($1::uuid[])
           AND bk.status NOT IN ('cancelled', 'rejected')
           AND bk.created_at::date >= CURRENT_DATE - ($2::int - 1)
         GROUP BY bk.created_at::date
       ),
       daily_sessions AS (
         SELECT ws.started_at::date AS day, COUNT(*)::int AS cnt
         FROM service_person_work_sessions ws
         WHERE ws.business_id = ANY($1::uuid[]) AND ws.work_type='service'
           AND ws.started_at::date >= CURRENT_DATE - ($2::int - 1)
         GROUP BY ws.started_at::date
       )
       SELECT TO_CHAR(d.day, 'YYYY-MM-DD') AS date,
              (COALESCE(db.cnt, 0) + COALESCE(ds.cnt, 0))::int AS bookings
       FROM days d
       LEFT JOIN daily_bookings db ON db.day = d.day
       LEFT JOIN daily_sessions ds ON ds.day = d.day
       ORDER BY d.day ASC`,
      [targetIds, days],
    ),

    // 4. Top products (combining item_requests + order_items + inspection events)
    query(
      `WITH req_stats AS (
         SELECT ir.product_id,
                COUNT(*) FILTER (WHERE ir.status <> 'rejected')::int AS request_count,
                COALESCE(SUM(ir.quantity) FILTER (WHERE ir.status <> 'rejected'), 0)::int AS requested_units
         FROM item_requests ir
         WHERE ir.created_at::date >= CURRENT_DATE - ($2::int - 1)
         GROUP BY ir.product_id
       ),
       ord_stats AS (
         SELECT oi.product_id,
                COUNT(DISTINCT o.id) FILTER (WHERE o.status NOT IN ('cancelled', 'pending'))::int AS order_count,
                COALESCE(SUM(oi.quantity) FILTER (WHERE o.status NOT IN ('cancelled', 'pending')), 0)::int AS ordered_units
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE o.business_id = ANY($1::uuid[])
           AND o.created_at::date >= CURRENT_DATE - ($2::int - 1)
         GROUP BY oi.product_id
       ),
       inspect_stats AS (
         SELECT (e.metadata->>'productId') AS product_id_text,
                COUNT(*)::int AS inspect_count
         FROM shop_analytics_events e
         WHERE e.business_id = ANY($1::uuid[])
           AND e.event_type = 'interaction'
           AND e.metadata->>'productId' IS NOT NULL
           AND e.created_at::date >= CURRENT_DATE - ($2::int - 1)
         GROUP BY e.metadata->>'productId'
       )
       SELECT p.id,
              p.name,
              p.business_id,
              b.name AS business_name,
              p.price,
              p.stock_quantity,
              p.quantity_unit,
              (COALESCE(rs.request_count, 0) + COALESCE(os.order_count, 0))::int AS orders_count,
              (COALESCE(rs.requested_units, 0) + COALESCE(os.ordered_units, 0))::int AS units_count,
              COALESCE(ins.inspect_count, 0)::int AS views_count,
              ROUND((COALESCE(rs.requested_units, 0) + COALESCE(os.ordered_units, 0)) * p.price, 2) AS estimated_revenue
       FROM products p
       JOIN businesses b ON b.id = p.business_id
       LEFT JOIN req_stats rs ON rs.product_id = p.id
       LEFT JOIN ord_stats os ON os.product_id = p.id
       LEFT JOIN inspect_stats ins ON ins.product_id_text = p.id::text
       WHERE p.business_id = ANY($1::uuid[])
         AND p.is_active = TRUE
       ORDER BY units_count DESC, orders_count DESC, views_count DESC, p.price DESC
       LIMIT 8`,
      [targetIds, days],
    ),

    // 5. Bookings status breakdown (standard bookings table)
    query(
      `SELECT bk.status::text AS status, COUNT(*)::int AS count
       FROM bookings bk
       JOIN services s ON s.id = bk.service_id
       WHERE s.business_id = ANY($1::uuid[])
         AND bk.created_at::date >= CURRENT_DATE - ($2::int - 1)
       GROUP BY bk.status`,
      [targetIds, days],
    ),

    // 6. Live service staff availability counts
    query(
      `SELECT status, COUNT(*)::int AS count
       FROM business_service_people
       WHERE business_id = ANY($1::uuid[]) AND status <> 'pending'
       GROUP BY status`,
      [targetIds],
    ),

    // 7. Recent completed service work sessions
    query(
      `SELECT ws.id, ws.business_id, b.name AS business_name,
              ws.customer_name, ws.worked_minutes, ws.started_at, ws.ended_at,
              sp_user.full_name AS provider_name
       FROM service_person_work_sessions ws
       JOIN businesses b ON b.id = ws.business_id
       LEFT JOIN users sp_user ON sp_user.id = ws.service_person_user_id
       WHERE ws.business_id = ANY($1::uuid[]) AND ws.work_type='service'
       ORDER BY ws.ended_at DESC
       LIMIT 10`,
      [targetIds],
    ),

    // 8. Recent standard bookings
    query(
      `SELECT bk.id, s.business_id, b.name AS business_name,
              s.name AS service_name, bk.status::text AS status,
              bk.starts_at, bk.created_at, cu.full_name AS customer_name
       FROM bookings bk
       JOIN services s ON s.id = bk.service_id
       JOIN businesses b ON b.id = s.business_id
       LEFT JOIN users cu ON cu.id = bk.customer_id
       WHERE s.business_id = ANY($1::uuid[])
       ORDER BY bk.created_at DESC
       LIMIT 10`,
      [targetIds],
    ),

    // 9. Low stock alerts (exclude display-only zero-stock Haircut service items)
    query(
      `SELECT p.id, p.business_id, b.name AS business_name, p.name, p.price,
              p.stock_quantity, p.quantity_unit, p.category,
              (p.stock_quantity = 0) AS is_out_of_stock
       FROM products p
       JOIN businesses b ON b.id = p.business_id
       WHERE p.business_id = ANY($1::uuid[])
         AND p.is_active = TRUE
         AND NOT ${listedCategorySql}
         AND p.stock_quantity <= $2::int
       ORDER BY p.stock_quantity ASC, p.name ASC
       LIMIT 20`,
      [targetIds, threshold],
    ),

    // 10. Product history (price & stock changes)
    query(
      `SELECT ph.id, ph.business_id, b.name AS business_name,
              ph.product_id, ph.product_name, ph.change_type, ph.change_source,
              ph.old_price, ph.new_price, ph.old_stock, ph.new_stock,
              ph.stock_delta, ph.note, ph.created_at,
              u.full_name AS changed_by_name
       FROM product_history ph
       JOIN businesses b ON b.id = ph.business_id
       LEFT JOIN users u ON u.id = ph.changed_by
       WHERE ph.business_id = ANY($1::uuid[])
       ORDER BY ph.created_at DESC
       LIMIT 40`,
      [targetIds],
    ),

    // 11. User activities audit feed (no private email/hash fields)
    query(
      `SELECT ua.id, ua.business_id, b.name AS business_name,
              ua.product_id, p.name AS product_name,
              ua.activity_type, ua.entity_type, ua.summary, ua.metadata, ua.created_at,
              u.full_name AS actor_name
       FROM user_activities ua
       LEFT JOIN businesses b ON b.id = ua.business_id
       LEFT JOIN products p ON p.id = ua.product_id
       LEFT JOIN users u ON u.id = ua.user_id
       WHERE ua.business_id = ANY($1::uuid[])
       ORDER BY ua.created_at DESC
       LIMIT 40`,
      [targetIds],
    ),

    // 12. Item requests pending/provided counts in window
    query(
      `SELECT COUNT(*) FILTER (WHERE ir.status = 'pending')::int AS pending_requests,
              COUNT(*) FILTER (WHERE ir.status = 'provided')::int AS fulfilled_requests
       FROM item_requests ir
       JOIN products p ON p.id = ir.product_id
       WHERE p.business_id = ANY($1::uuid[])
         AND ir.created_at::date >= CURRENT_DATE - ($2::int - 1)`,
      [targetIds, days],
    ),
  ]);

  const ordersPerDay = ordersPerDayRes.rows;
  const viewsMap = new Map(viewsPerDayRes.rows.map((row) => [row.date, row]));
  const bookingsMap = new Map(bookingsPerDayRes.rows.map((row) => [row.date, row.bookings]));

  const demandVsViews = ordersPerDay.map((dayRow) => {
    const viewRow = viewsMap.get(dayRow.date) || { views: 0, clicks: 0, interactions: 0 };
    const dayBookings = bookingsMap.get(dayRow.date) || 0;
    const demand = dayRow.total + dayBookings;
    const views = viewRow.views;
    return {
      date: dayRow.date,
      views,
      clicks: viewRow.clicks,
      orders: dayRow.total,
      bookings: dayBookings,
      demand,
      conversionRate: views > 0 ? round1((demand / views) * 100) : 0,
    };
  });

  const totalOrders = ordersPerDay.reduce((sum, row) => sum + row.total, 0);
  const totalUnitsOrdered = ordersPerDay.reduce((sum, row) => sum + row.units, 0);
  const totalViews = demandVsViews.reduce((sum, row) => sum + row.views, 0);
  const totalBookings = demandVsViews.reduce((sum, row) => sum + row.bookings, 0);
  const totalDemand = totalOrders + totalBookings;

  const statusBreakdown = {};
  for (const row of bookingsStatusRes.rows) {
    statusBreakdown[row.status] = row.count;
  }
  const staffMap = {};
  for (const row of liveStaffRes.rows) {
    staffMap[row.status] = row.count;
  }
  const liveBookedNow = (staffMap.booked || 0) + (staffMap.busy || 0);
  const liveAvailableNow = staffMap.available || 0;

  const lowStock = lowStockRes.rows.map((row) => ({
    ...row,
    price: Number(row.price),
  }));
  const outOfStockCount = lowStock.filter((item) => item.is_out_of_stock).length;

  return {
    window,
    days,
    selectedBusinessId: businessId,
    lowStockThreshold: threshold,
    generatedAt: new Date().toISOString(),
    businesses: ownedBusinesses,
    summary: {
      totalOrders,
      totalUnitsOrdered,
      pendingRequests: requestSummaryRes.rows[0]?.pending_requests || 0,
      fulfilledRequests: requestSummaryRes.rows[0]?.fulfilled_requests || 0,
      totalBookings,
      totalViews,
      totalDemand,
      conversionRate: totalViews > 0 ? round1((totalDemand / totalViews) * 100) : 0,
      lowStockCount: lowStock.length,
      outOfStockCount,
      historyChangesCount: productHistoryRes.rows.filter((h) => h.change_source !== 'baseline').length,
    },
    ordersPerDay,
    demandVsViews,
    topProducts: topProductsRes.rows.map((row) => ({
      ...row,
      price: Number(row.price),
      estimated_revenue: Number(row.estimated_revenue || 0),
    })),
    bookings: {
      totalInWindow: totalBookings,
      liveBookedNow,
      liveAvailableNow,
      statusBreakdown,
      recentSessions: recentSessionsRes.rows,
      recentBookings: recentBookingsRes.rows,
    },
    lowStock,
    productHistory: productHistoryRes.rows.map((row) => ({
      ...row,
      old_price: row.old_price !== null ? Number(row.old_price) : null,
      new_price: row.new_price !== null ? Number(row.new_price) : null,
    })),
    recentActivities: recentActivitiesRes.rows,
  };
}

export async function fetchOwnedProductHistory(ownerId, productId) {
  const ownCheck = await query(
    `SELECT p.id, p.name, p.business_id, b.name AS business_name, p.price, p.stock_quantity
     FROM products p
     JOIN businesses b ON b.id = p.business_id
     WHERE p.id = $1 AND b.owner_id = $2`,
    [productId, ownerId],
  );
  if (!ownCheck.rowCount) return null;

  const history = await query(
    `SELECT ph.id, ph.change_type, ph.change_source, ph.old_price, ph.new_price,
            ph.old_stock, ph.new_stock, ph.stock_delta, ph.note, ph.created_at,
            u.full_name AS changed_by_name
     FROM product_history ph
     LEFT JOIN users u ON u.id = ph.changed_by
     WHERE ph.product_id = $1
     ORDER BY ph.created_at DESC
     LIMIT 100`,
    [productId],
  );

  return {
    product: {
      ...ownCheck.rows[0],
      price: Number(ownCheck.rows[0].price),
    },
    history: history.rows.map((row) => ({
      ...row,
      old_price: row.old_price !== null ? Number(row.old_price) : null,
      new_price: row.new_price !== null ? Number(row.new_price) : null,
    })),
  };
}
