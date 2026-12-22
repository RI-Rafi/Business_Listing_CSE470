import { query } from '../../config/database.js';
import { fetchTrendingCandidates } from '../analytics/analytics.repository.js';
import { rankTrendingBusinesses } from '../analytics/trending.scoring.js';
import {
  computeNextRunAt,
  DEFAULT_TIMEZONE,
  formatFrequencyLabel,
  normalizeTimeOfDay,
} from '../reminders/schedule.js';

const UUID_FORMAT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function clampLimit(value, fallback = 6, max = 12) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.min(max, Math.floor(num));
}

function cleanText(value, max = 120) {
  return String(value ?? '').trim().slice(0, max);
}

function normalizeCategoryFilter(value) {
  const cleaned = cleanText(value, 80);
  if (/^grocer(?:y|ies)?$/i.test(cleaned)) return 'grocer';
  if (/^(?:barber|barbar|haircut|salon)$/i.test(cleaned)) return cleaned.toLowerCase();
  return cleaned;
}

function toNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function mapBusinessMatch(row) {
  return {
    type: 'business',
    id: row.id,
    businessId: row.id,
    title: row.name,
    subtitle: [row.category, row.area || row.city].filter(Boolean).join(' · '),
    description: row.description || '',
    category: row.category || null,
    area: row.area || row.city || null,
    isVerified: Boolean(row.is_verified),
    price: toNumber(row.min_price),
    maxPrice: toNumber(row.max_price),
    trendingScore: toNumber(row.trendingScore),
    badges: Array.isArray(row.badges) ? row.badges : [],
    metrics: row.metrics || null,
    link: `/businesses/${row.id}`,
    websiteLink: `/businesses/${row.id}/website`,
  };
}

function mapProductMatch(row) {
  return {
    type: 'product',
    id: row.id,
    businessId: row.business_id,
    productId: row.id,
    businessName: row.business_name,
    title: row.name,
    subtitle: [row.business_name, row.area || row.city].filter(Boolean).join(' · '),
    description: row.description || '',
    category: row.category || row.business_category || null,
    area: row.area || row.city || null,
    price: toNumber(row.price),
    stockQuantity: Number(row.stock_quantity ?? 0),
    quantityUnit: row.quantity_unit || 'Per Item',
    currency: row.currency || 'BDT',
    link: `/businesses/${row.business_id}`,
  };
}

function mapDealMatch(row) {
  return {
    type: 'deal',
    id: row.id,
    businessId: row.business_id,
    productId: row.product_id || null,
    businessName: row.business_name,
    kind: row.kind,
    title: row.title,
    subtitle: [
      row.kind === 'restock' ? 'Restock' : 'Deal',
      row.business_name,
      row.product_name || null,
    ].filter(Boolean).join(' · '),
    description: row.description || '',
    discountPercent: toNumber(row.discount_percent),
    originalPrice: toNumber(row.original_price),
    salePrice: toNumber(row.sale_price),
    expiresAt: row.expires_at || null,
    link: `/businesses/${row.business_id}`,
  };
}

function mapServiceAvailabilityMatch(row) {
  return {
    type: 'service_person',
    id: row.id,
    businessId: row.business_id,
    businessName: row.business_name,
    title: row.service_name,
    subtitle: [
      row.business_name,
      row.area || row.city,
      row.seat_number ? `Seat ${row.seat_number}` : null,
    ].filter(Boolean).join(' · '),
    status: row.status,
    providerName: row.provider_name || null,
    statusUntil: row.status_until || null,
    link: `/businesses/${row.business_id}`,
  };
}

export const TOOL_DECLARATIONS = [
  {
    name: 'search_businesses',
    description: 'Search active local shops and virtual storefronts by keyword, category, or Dhaka area.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Optional shop name or keyword.' },
        category: { type: 'STRING', description: 'Optional category such as Grocery, Haircut, Bakery, Books.' },
        area: { type: 'STRING', description: 'Optional area or city such as Gulshan, Uttara, Dhanmondi, Mirpur.' },
        limit: { type: 'INTEGER', description: 'Maximum number of businesses to return (1-12).' },
      },
    },
  },
  {
    name: 'search_products',
    description: 'Search real active products and services across shops with optional price cap, area, and stock filter.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Optional product or service keyword.' },
        category: { type: 'STRING', description: 'Optional product or business category.' },
        area: { type: 'STRING', description: 'Optional neighborhood/area or city.' },
        maxPrice: { type: 'NUMBER', description: 'Optional maximum price in BDT.' },
        inStockOnly: { type: 'BOOLEAN', description: 'Set true to exclude out-of-stock items.' },
        limit: { type: 'INTEGER', description: 'Maximum number of products to return (1-12).' },
      },
    },
  },
  {
    name: 'get_business_details',
    description: 'Fetch a single active shop profile along with its active catalog items and deals.',
    parameters: {
      type: 'OBJECT',
      properties: {
        businessId: { type: 'STRING', description: 'Optional exact UUID of the business.' },
        businessName: { type: 'STRING', description: 'Optional business name to look up.' },
      },
    },
  },
  {
    name: 'get_active_deals',
    description: 'List currently active deals, discounts, and restock announcements across active shops.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Optional keyword matching deal title, product, or shop name.' },
        businessId: { type: 'STRING', description: 'Optional exact UUID of a shop.' },
        limit: { type: 'INTEGER', description: 'Maximum number of deals to return (1-12).' },
      },
    },
  },
  {
    name: 'get_trending_shops',
    description: 'Return top-ranked trending virtual shops using the live multi-factor analytics score.',
    parameters: {
      type: 'OBJECT',
      properties: {
        window: { type: 'STRING', description: 'Time window: 7d, 30d, or all.' },
        category: { type: 'STRING', description: 'Optional business category filter.' },
        area: { type: 'STRING', description: 'Optional neighborhood/area filter.' },
        limit: { type: 'INTEGER', description: 'Maximum number of shops to return (1-10).' },
      },
    },
  },
  {
    name: 'get_service_availability',
    description: 'Check live availability status of service staff and seats (for salons, haircuts, and services).',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Optional shop name or service name.' },
        area: { type: 'STRING', description: 'Optional area or city filter.' },
        limit: { type: 'INTEGER', description: 'Maximum number of records to return (1-12).' },
      },
    },
  },
  {
    name: 'draft_recurring_reminder',
    description: 'Prepare a prefilled recurring reminder draft for user confirmation. Never saves to the database.',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING', description: 'Short title for the recurring reminder.' },
        kind: { type: 'STRING', description: 'Either good or service.' },
        businessName: { type: 'STRING', description: 'Optional shop name to link.' },
        productName: { type: 'STRING', description: 'Optional product or service name to link.' },
        frequency: { type: 'STRING', description: 'One of daily, weekly, biweekly, monthly, custom_days.' },
        intervalDays: { type: 'INTEGER', description: 'Required number of days when frequency is custom_days.' },
        timeOfDay: { type: 'STRING', description: '24-hour HH:mm time, default 09:00.' },
        note: { type: 'STRING', description: 'Optional short note for the reminder.' },
      },
      required: ['title', 'frequency'],
    },
  },
];

export const TOOL_NAMES = TOOL_DECLARATIONS.map((tool) => tool.name);

export function createAssistantTools({
  dbQuery = query,
  fetchTrending = fetchTrendingCandidates,
  rankTrending = rankTrendingBusinesses,
} = {}) {
  async function search_businesses(args = {}) {
    const q = cleanText(args.query);
    const category = normalizeCategoryFilter(args.category);
    const area = cleanText(args.area, 80);
    const limit = clampLimit(args.limit, 6);

    const { rows } = await dbQuery(
      `SELECT b.id, b.name, b.description, b.category, b.city, b.area, b.address,
              b.website_url, b.is_verified,
              MIN(p.price) AS min_price, MAX(p.price) AS max_price
       FROM businesses b
       LEFT JOIN products p ON p.business_id = b.id AND p.is_active = TRUE
       WHERE b.status = 'active'
         AND ($1 = '' OR b.name ILIKE '%' || $1 || '%'
                       OR b.category ILIKE '%' || $1 || '%'
                       OR COALESCE(b.description, '') ILIKE '%' || $1 || '%'
                       OR COALESCE(b.area, '') ILIKE '%' || $1 || '%'
                       OR COALESCE(b.city, '') ILIKE '%' || $1 || '%')
         AND ($2 = '' OR LOWER(b.category) LIKE '%' || LOWER($2) || '%')
         AND ($3 = '' OR LOWER(COALESCE(b.area, '')) LIKE '%' || LOWER($3) || '%'
                       OR LOWER(COALESCE(b.city, '')) LIKE '%' || LOWER($3) || '%')
       GROUP BY b.id
       ORDER BY b.is_verified DESC, b.created_at DESC
       LIMIT $4`,
      [q, category, area, limit],
    );

    return {
      data: {
        count: rows.length,
        businesses: rows.map((row) => ({
          id: row.id,
          name: row.name,
          category: row.category,
          area: row.area || row.city,
          address: row.address,
          isVerified: Boolean(row.is_verified),
          minPrice: toNumber(row.min_price),
          maxPrice: toNumber(row.max_price),
          description: row.description || '',
        })),
      },
      matches: rows.map(mapBusinessMatch),
    };
  }

  async function search_products(args = {}) {
    const q = cleanText(args.query);
    const category = normalizeCategoryFilter(args.category);
    const area = cleanText(args.area, 80);
    const maxPrice = toNumber(args.maxPrice);
    const inStockOnly = Boolean(args.inStockOnly);
    const limit = clampLimit(args.limit, 8);

    const { rows } = await dbQuery(
      `SELECT p.id, p.business_id, p.name, p.description, p.price, p.stock_quantity,
              p.quantity_unit, p.currency, p.category,
              b.name AS business_name, b.category AS business_category, b.area, b.city
       FROM products p
       JOIN businesses b ON b.id = p.business_id
       WHERE b.status = 'active'
         AND p.is_active = TRUE
         AND ($1 = '' OR p.name ILIKE '%' || $1 || '%'
                       OR COALESCE(p.description, '') ILIKE '%' || $1 || '%'
                       OR COALESCE(p.category, '') ILIKE '%' || $1 || '%'
                       OR b.name ILIKE '%' || $1 || '%'
                       OR b.category ILIKE '%' || $1 || '%')
         AND ($2 = '' OR LOWER(COALESCE(p.category, '')) LIKE '%' || LOWER($2) || '%'
                       OR LOWER(b.category) LIKE '%' || LOWER($2) || '%')
         AND ($3 = '' OR LOWER(COALESCE(b.area, '')) LIKE '%' || LOWER($3) || '%'
                       OR LOWER(COALESCE(b.city, '')) LIKE '%' || LOWER($3) || '%')
         AND ($4::numeric IS NULL OR p.price <= $4::numeric)
         AND ($5::boolean = FALSE OR p.stock_quantity > 0)
       ORDER BY p.price ASC, p.stock_quantity DESC, p.created_at DESC
       LIMIT $6`,
      [q, category, area, maxPrice, inStockOnly, limit],
    );

    return {
      data: {
        count: rows.length,
        products: rows.map((row) => ({
          id: row.id,
          name: row.name,
          businessId: row.business_id,
          businessName: row.business_name,
          category: row.category || row.business_category,
          area: row.area || row.city,
          price: toNumber(row.price),
          stockQuantity: Number(row.stock_quantity ?? 0),
          quantityUnit: row.quantity_unit || 'Per Item',
          currency: row.currency || 'BDT',
        })),
      },
      matches: rows.map(mapProductMatch),
    };
  }

  async function get_business_details(args = {}) {
    const rawId = cleanText(args.businessId, 64);
    const businessId = UUID_FORMAT_RE.test(rawId) ? rawId : null;
    const businessName = cleanText(args.businessName, 120);
    if (!businessId && !businessName) {
      return { data: { found: false, reason: 'Provide businessId or businessName.' }, matches: [] };
    }

    const bizRes = await dbQuery(
      `SELECT id, name, description, category, city, area, address, website_url, is_verified
       FROM businesses
       WHERE status = 'active'
         AND (($1::uuid IS NOT NULL AND id = $1::uuid)
              OR ($1::uuid IS NULL AND name ILIKE '%' || $2 || '%'))
       ORDER BY is_verified DESC, created_at DESC
       LIMIT 1`,
      [businessId, businessName],
    );

    const biz = bizRes.rows[0];
    if (!biz) {
      return { data: { found: false }, matches: [] };
    }

    const [productsRes, dealsRes] = await Promise.all([
      dbQuery(
        `SELECT id, name, description, price, stock_quantity, quantity_unit, currency, category
         FROM products
         WHERE business_id = $1 AND is_active = TRUE
         ORDER BY price ASC, name ASC
         LIMIT 12`,
        [biz.id],
      ),
      dbQuery(
        `SELECT id, product_id, kind, title, description, discount_percent, original_price, sale_price, expires_at
         FROM deals
         WHERE business_id = $1 AND is_active = TRUE
           AND (expires_at IS NULL OR expires_at > NOW())
         ORDER BY created_at DESC
         LIMIT 6`,
        [biz.id],
      ),
    ]);

    return {
      data: {
        found: true,
        business: {
          id: biz.id,
          name: biz.name,
          category: biz.category,
          area: biz.area || biz.city,
          address: biz.address,
          isVerified: Boolean(biz.is_verified),
          description: biz.description || '',
          products: productsRes.rows.map((p) => ({
            id: p.id,
            name: p.name,
            price: toNumber(p.price),
            stockQuantity: Number(p.stock_quantity ?? 0),
            quantityUnit: p.quantity_unit || 'Per Item',
          })),
          activeDeals: dealsRes.rows.map((d) => ({
            id: d.id,
            kind: d.kind,
            title: d.title,
            discountPercent: toNumber(d.discount_percent),
            salePrice: toNumber(d.sale_price),
            expiresAt: d.expires_at,
          })),
        },
      },
      matches: [
        mapBusinessMatch(biz),
        ...productsRes.rows.slice(0, 4).map((p) =>
          mapProductMatch({ ...p, business_id: biz.id, business_name: biz.name, area: biz.area, city: biz.city }),
        ),
      ],
    };
  }

  async function get_active_deals(args = {}) {
    const q = cleanText(args.query);
    const rawId = cleanText(args.businessId, 64);
    const businessId = UUID_FORMAT_RE.test(rawId) ? rawId : null;
    const limit = clampLimit(args.limit, 6);

    const { rows } = await dbQuery(
      `SELECT d.id, d.business_id, d.product_id, d.kind, d.title, d.description,
              d.discount_percent, d.original_price, d.sale_price, d.expires_at,
              b.name AS business_name, p.name AS product_name
       FROM deals d
       JOIN businesses b ON b.id = d.business_id
       LEFT JOIN products p ON p.id = d.product_id
       WHERE b.status = 'active'
         AND d.is_active = TRUE
         AND (d.expires_at IS NULL OR d.expires_at > NOW())
         AND ($1::uuid IS NULL OR d.business_id = $1::uuid)
         AND ($2 = '' OR d.title ILIKE '%' || $2 || '%'
                       OR COALESCE(d.description, '') ILIKE '%' || $2 || '%'
                       OR b.name ILIKE '%' || $2 || '%'
                       OR COALESCE(p.name, '') ILIKE '%' || $2 || '%')
       ORDER BY d.created_at DESC
       LIMIT $3`,
      [businessId, q, limit],
    );

    return {
      data: {
        count: rows.length,
        deals: rows.map((d) => ({
          id: d.id,
          businessId: d.business_id,
          businessName: d.business_name,
          productName: d.product_name || null,
          kind: d.kind,
          title: d.title,
          discountPercent: toNumber(d.discount_percent),
          originalPrice: toNumber(d.original_price),
          salePrice: toNumber(d.sale_price),
          expiresAt: d.expires_at,
        })),
      },
      matches: rows.map(mapDealMatch),
    };
  }

  async function get_trending_shops(args = {}) {
    const window = ['7d', '30d', 'all'].includes(args.window) ? args.window : '30d';
    const category = cleanText(args.category, 80);
    const area = cleanText(args.area, 80);
    const limit = clampLimit(args.limit, 5, 10);

    const { rows } = await fetchTrending({ window, category, area, search: '' });
    const { items } = rankTrending(rows, { sort: 'score', includeUnvisited: false });
    const top = items.slice(0, limit);

    return {
      data: {
        window,
        count: top.length,
        shops: top.map((item) => ({
          rank: item.rank,
          id: item.id,
          name: item.name,
          category: item.category,
          area: item.area || item.city,
          trendingScore: item.trendingScore,
          shopVisits: item.metrics.shopVisits,
          clickRate: item.metrics.clickRate,
          groceryOrders: item.metrics.groceryOrders,
          badges: item.badges,
        })),
      },
      matches: top.map(mapBusinessMatch),
    };
  }

  async function get_service_availability(args = {}) {
    const q = cleanText(args.query);
    const area = cleanText(args.area, 80);
    const limit = clampLimit(args.limit, 8);
    const isHairQuery = /\b(hair|haircut|hairdresser|barber|barbar|salon|napid|grooming)\b/i.test(q);

    const { rows } = await dbQuery(
      `SELECT sp.id, sp.business_id, sp.service_name, sp.seat_number, sp.status, sp.status_until,
              b.name AS business_name, b.area, b.city, b.category AS business_category,
              u.full_name AS provider_name
       FROM business_service_people sp
       JOIN businesses b ON b.id = sp.business_id
       LEFT JOIN users u ON u.id = sp.user_id
       WHERE b.status = 'active'
         AND sp.status <> 'pending'
         AND ($1 = '' OR ($4::boolean = TRUE AND (
                           sp.service_name ILIKE '%hair%'
                           OR sp.service_name ILIKE '%barb%'
                           OR sp.service_name ILIKE '%napid%'
                           OR b.category ILIKE '%hair%'
                           OR b.category ILIKE '%barb%'
                           OR b.name ILIKE '%salon%'
                         ))
                       OR sp.service_name ILIKE '%' || $1 || '%'
                       OR b.name ILIKE '%' || $1 || '%'
                       OR b.category ILIKE '%' || $1 || '%'
                       OR COALESCE(u.full_name, '') ILIKE '%' || $1 || '%')
         AND ($2 = '' OR LOWER(COALESCE(b.area, '')) LIKE '%' || LOWER($2) || '%'
                       OR LOWER(COALESCE(b.city, '')) LIKE '%' || LOWER($2) || '%')
       ORDER BY CASE sp.status
                  WHEN 'available' THEN 0
                  WHEN 'booked' THEN 1
                  WHEN 'busy' THEN 2
                  WHEN 'break' THEN 3
                  ELSE 4
                END,
                b.name ASC,
                sp.seat_number ASC NULLS LAST
       LIMIT $3`,
      [q, area, limit, isHairQuery],
    );

    return {
      data: {
        count: rows.length,
        providers: rows.map((row) => ({
          businessId: row.business_id,
          businessName: row.business_name,
          area: row.area || row.city,
          serviceName: row.service_name,
          providerName: row.provider_name || null,
          seatNumber: row.seat_number,
          status: row.status,
          statusUntil: row.status_until,
        })),
      },
      matches: rows.map(mapServiceAvailabilityMatch),
    };
  }

  async function draft_recurring_reminder(args = {}) {
    const allowedFreq = ['daily', 'weekly', 'biweekly', 'monthly', 'custom_days'];
    const frequency = allowedFreq.includes(args.frequency) ? args.frequency : 'weekly';
    const intervalDays =
      frequency === 'custom_days'
        ? Math.max(1, Math.min(365, Math.floor(Number(args.intervalDays) || 7)))
        : null;
    const kind = args.kind === 'service' ? 'service' : 'good';
    const timeOfDay = normalizeTimeOfDay(args.timeOfDay || '09:00').formatted;
    const note = cleanText(args.note, 500);
    const bizQuery = cleanText(args.businessName, 120);
    const prodQuery = cleanText(args.productName, 120);

    let matchedBusiness = null;
    let matchedProduct = null;

    if (prodQuery) {
      const prodRes = await dbQuery(
        `SELECT p.id, p.business_id, p.name, p.price, p.stock_quantity,
                b.name AS business_name, b.area, b.city
         FROM products p
         JOIN businesses b ON b.id = p.business_id
         WHERE b.status = 'active' AND p.is_active = TRUE
           AND p.name ILIKE '%' || $1 || '%'
           AND ($2 = '' OR b.name ILIKE '%' || $2 || '%')
         ORDER BY p.stock_quantity DESC, p.price ASC
         LIMIT 1`,
        [prodQuery, bizQuery],
      );
      if (prodRes.rows[0]) {
        matchedProduct = prodRes.rows[0];
        matchedBusiness = {
          id: prodRes.rows[0].business_id,
          name: prodRes.rows[0].business_name,
        };
      }
    }

    if (!matchedBusiness && bizQuery) {
      const bizRes = await dbQuery(
        `SELECT id, name, category, area, city
         FROM businesses
         WHERE status = 'active' AND name ILIKE '%' || $1 || '%'
         ORDER BY is_verified DESC, created_at DESC
         LIMIT 1`,
        [bizQuery],
      );
      if (bizRes.rows[0]) {
        matchedBusiness = bizRes.rows[0];
      }
    }

    const title = cleanText(
      args.title || (matchedProduct ? `Restock ${matchedProduct.name}` : matchedBusiness ? `Visit ${matchedBusiness.name}` : 'Recurring reminder'),
      160,
    );
    const nextRunAt = computeNextRunAt({
      frequency,
      intervalDays,
      timeOfDay,
      timezone: DEFAULT_TIMEZONE,
    });

    const draft = {
      title,
      kind,
      businessId: matchedBusiness?.id || null,
      businessName: matchedBusiness?.name || (bizQuery || null),
      productId: matchedProduct?.id || null,
      productName: matchedProduct?.name || (prodQuery || null),
      frequency,
      frequencyLabel: formatFrequencyLabel(frequency, intervalDays),
      intervalDays,
      timeOfDay,
      timezone: DEFAULT_TIMEZONE,
      note,
      nextRunAtPreview: nextRunAt ? nextRunAt.toISOString() : null,
      requiresConfirmation: true,
    };

    const matches = [];
    if (matchedProduct) matches.push(mapProductMatch(matchedProduct));
    else if (matchedBusiness) matches.push(mapBusinessMatch(matchedBusiness));

    return {
      data: { draft, savedToDatabase: false },
      matches,
      reminderDraft: draft,
    };
  }

  return {
    search_businesses,
    search_products,
    get_business_details,
    get_active_deals,
    get_trending_shops,
    get_service_availability,
    draft_recurring_reminder,
  };
}
