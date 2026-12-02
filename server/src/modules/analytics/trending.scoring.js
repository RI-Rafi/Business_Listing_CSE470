function round1(value) {
  return Math.round(value * 10) / 10;
}

function toInt(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}

/**
 * Computes multi-factor metrics and composite trending score for a single business row.
 * Combines virtual shop visits, click rate (smoothed CTR + clicks), website viewing,
 * interactions (events, bookmarks, reviews, bookings), grocery ordering, and 24h momentum.
 */
export function computeTrendingMetrics(row) {
  const impressions = toInt(row.impressions);
  const businessClicks = toInt(row.business_clicks);
  const shopVisits = toInt(row.shop_visits);
  const websiteViews = toInt(row.website_views);
  const interactionEvents = toInt(row.interactions);
  const bookmarks = toInt(row.bookmarks_count);
  const reviews = toInt(row.reviews_count);
  const bookings = toInt(row.bookings_count);
  const groceryOrderEvents = toInt(row.grocery_order_events);
  const groceryRequests = toInt(row.grocery_requests_count);
  const fulfilledRequests = toInt(row.fulfilled_requests_count);
  const groceryOrdersTable = toInt(row.orders_count);
  const deliveredOrders = toInt(row.delivered_orders_count);
  const groceryUnits = toInt(row.grocery_units);
  const recentEvents24h = toInt(row.recent_events_24h);
  const productCount = toInt(row.product_count);
  const isVerified = Boolean(row.is_verified);

  const denominator = Math.max(impressions, businessClicks);
  const rawClickRate = denominator > 0 ? Math.min(1, businessClicks / denominator) : 0;
  const clickRate = round1(rawClickRate * 100);
  // Laplace-smoothed CTR prevents 1/1 = 100% from outranking sustained high-volume click rates.
  const smoothedCtr = businessClicks > 0 ? businessClicks / (denominator + 4) : 0;

  const totalInteractions = interactionEvents + bookmarks + reviews + bookings;
  const weightedInteractions = interactionEvents + bookmarks * 2 + reviews * 2 + bookings * 2;
  const groceryOrders = groceryRequests + groceryOrdersTable + groceryOrderEvents;
  const fulfilledGroceryOrders = fulfilledRequests + deliveredOrders;
  const effectiveGroceryOrders =
    groceryOrders + fulfilledGroceryOrders * 0.5 + Math.min(groceryUnits, groceryOrders * 5) * 0.1;

  const visitsScore = round1(14 * Math.log1p(shopVisits));
  const clickRateScore = round1(22 * smoothedCtr + 6 * Math.log1p(businessClicks));
  const websiteViewsScore = round1(10 * Math.log1p(websiteViews));
  const interactionsScore = round1(11 * Math.log1p(weightedInteractions));
  const groceryOrderingScore = round1(12 * Math.log1p(effectiveGroceryOrders));
  const momentumScore = 5 * Math.log1p(recentEvents24h);
  const qualityScore = 2 * Math.log1p(productCount) + (isVerified ? 3 : 0);
  const momentumAndQualityScore = round1(momentumScore + qualityScore);

  const engagementScore = round1(
    visitsScore + clickRateScore + websiteViewsScore + interactionsScore + groceryOrderingScore + momentumScore,
  );
  const trendingScore = round1(engagementScore + qualityScore);

  return {
    metrics: {
      impressions,
      businessClicks,
      clickRate,
      shopVisits,
      websiteViews,
      interactions: totalInteractions,
      groceryOrders,
      fulfilledGroceryOrders,
      groceryUnits,
      bookmarks,
      recentEvents24h,
    },
    scoreBreakdown: {
      visits: visitsScore,
      clickRate: clickRateScore,
      websiteViews: websiteViewsScore,
      interactions: interactionsScore,
      groceryOrdering: groceryOrderingScore,
      momentumAndQuality: momentumAndQualityScore,
    },
    engagementScore,
    trendingScore,
  };
}

function assignHighlightBadges(scoredRows) {
  if (!scoredRows.length) return scoredRows;

  const maxVisits = Math.max(...scoredRows.map((item) => item.metrics.shopVisits));
  const maxCtr = Math.max(...scoredRows.map((item) => (item.metrics.businessClicks >= 3 ? item.metrics.clickRate : 0)));
  const maxWebsite = Math.max(...scoredRows.map((item) => item.metrics.websiteViews));
  const maxInteractions = Math.max(...scoredRows.map((item) => item.metrics.interactions));
  const maxGrocery = Math.max(...scoredRows.map((item) => item.metrics.groceryOrders));
  const maxMomentum = Math.max(...scoredRows.map((item) => item.metrics.recentEvents24h));

  return scoredRows.map((item) => {
    const badges = [];
    if (maxVisits > 0 && item.metrics.shopVisits >= maxVisits * 0.8) badges.push('Most Visited');
    if (maxCtr > 0 && item.metrics.businessClicks >= 3 && item.metrics.clickRate >= maxCtr * 0.85) {
      badges.push('High Click Rate');
    }
    if (maxWebsite > 0 && item.metrics.websiteViews >= maxWebsite * 0.8) badges.push('Active Website Views');
    if (maxInteractions > 0 && item.metrics.interactions >= maxInteractions * 0.8) badges.push('High Interaction');
    if (maxGrocery > 0 && item.metrics.groceryOrders >= maxGrocery * 0.7) badges.push('Top Grocery Orders');
    if (maxMomentum > 0 && item.metrics.recentEvents24h >= maxMomentum * 0.8) badges.push('24h Momentum');

    return { ...item, badges: badges.slice(0, 3) };
  });
}

const SORT_ACCESSORS = {
  score: (item) => item.trendingScore,
  visits: (item) => item.metrics.shopVisits,
  clickRate: (item) => (item.metrics.businessClicks > 0 ? item.metrics.clickRate : -1),
  websiteViews: (item) => item.metrics.websiteViews,
  interactions: (item) => item.metrics.interactions,
  groceryOrders: (item) => item.metrics.groceryOrders,
};

/**
 * Scores, filters, sorts, and summarizes trending business rows.
 */
export function rankTrendingBusinesses(rows, { sort = 'score', includeUnvisited = false } = {}) {
  const enriched = rows.map((row) => {
    const computed = computeTrendingMetrics(row);
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      description: row.description,
      category: row.category,
      city: row.city,
      area: row.area,
      address: row.address,
      logo_url: row.logo_url,
      cover_image_url: row.cover_image_url,
      website_url: row.website_url || null,
      is_verified: Boolean(row.is_verified),
      created_at: row.created_at,
      min_price: row.min_price !== null && row.min_price !== undefined ? Number(row.min_price) : null,
      max_price: row.max_price !== null && row.max_price !== undefined ? Number(row.max_price) : null,
      product_count: toInt(row.product_count),
      ...computed,
    };
  });

  const activeRows = enriched.filter((item) => item.engagementScore > 0);
  const hasActiveActivity = activeRows.length > 0;
  const visibleRows = includeUnvisited || !hasActiveActivity ? enriched : activeRows;

  const sortMetric = SORT_ACCESSORS[sort] || SORT_ACCESSORS.score;
  const sorted = [...visibleRows].sort((a, b) => {
    const diff = sortMetric(b) - sortMetric(a);
    if (diff !== 0) return diff;
    if (b.trendingScore !== a.trendingScore) return b.trendingScore - a.trendingScore;
    if (b.metrics.shopVisits !== a.metrics.shopVisits) return b.metrics.shopVisits - a.metrics.shopVisits;
    if (b.metrics.businessClicks !== a.metrics.businessClicks) return b.metrics.businessClicks - a.metrics.businessClicks;
    if (Number(b.is_verified) !== Number(a.is_verified)) return Number(b.is_verified) - Number(a.is_verified);
    return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
  });

  const withBadges = assignHighlightBadges(sorted).map((item, index) => ({
    ...item,
    rank: index + 1,
  }));

  const summary = {
    totalTrendingShops: withBadges.length,
    hasActiveActivity,
    totalShopVisits: withBadges.reduce((sum, item) => sum + item.metrics.shopVisits, 0),
    avgClickRate: withBadges.length
      ? round1(
          withBadges.reduce((sum, item) => sum + item.metrics.clickRate, 0) / withBadges.length,
        )
      : 0,
    totalWebsiteViews: withBadges.reduce((sum, item) => sum + item.metrics.websiteViews, 0),
    totalInteractions: withBadges.reduce((sum, item) => sum + item.metrics.interactions, 0),
    totalGroceryOrders: withBadges.reduce((sum, item) => sum + item.metrics.groceryOrders, 0),
  };

  return { items: withBadges, summary };
}
