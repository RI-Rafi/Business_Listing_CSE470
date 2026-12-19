import { shopImagesSql } from './business-images.js';
import { query } from '../../config/database.js';
import { MAIN_ADMIN_EMAIL } from '../admin/main-admin.js';

// Shared by the shop, catalog and product images. Verification evidence is
// always fetched separately through the admin-only route.
export const visibleShopSql = `(b.status='active' OR (b.status='pending' AND
  (b.owner_id=$2 OR EXISTS(SELECT 1 FROM users WHERE id=$2 AND email=$3 AND role='admin' AND is_active))))`;
export function shopParams(req) {
  return [req.params.businessId, req.user?.sub || null, MAIN_ADMIN_EMAIL];
}

// Haircut shops use quantity zero for display-only services in Listed Categories.
export const listedCategorySql = "(LOWER(TRIM(b.category)) = 'haircut' AND p.stock_quantity = 0)";

export async function findBusinesses({ search = '', category = '', area = '', minPrice, maxPrice, limit = 20, offset = 0 }, userId = null) {
  const result = await query(
    `SELECT b.id, b.owner_id, b.name, b.slug, b.description, b.category, b.city, b.area, b.address,
            EXISTS(SELECT 1 FROM bookmarks WHERE business_id=b.id AND customer_id=$8) AS is_bookmarked,
            EXISTS(SELECT 1 FROM business_subscriptions WHERE business_id=b.id AND customer_id=$8) AS is_subscribed,
            b.latitude, b.longitude, ${shopImagesSql}, b.website_url, b.is_verified, b.created_at,
            MIN(p.price) AS min_price, MAX(p.price) AS max_price
       FROM businesses b
       LEFT JOIN products p ON p.business_id = b.id AND p.is_active = TRUE
      WHERE b.status = 'active'
        AND ($1 = '' OR b.name ILIKE '%' || $1 || '%' OR b.category ILIKE '%' || $1 || '%'
                      OR b.city ILIKE '%' || $1 || '%' OR b.area ILIKE '%' || $1 || '%')
        AND ($2 = '' OR LOWER(b.category) = LOWER($2))
        AND ($3 = '' OR LOWER(b.area) = LOWER($3))
      GROUP BY b.id
     HAVING ($4::numeric IS NULL AND $5::numeric IS NULL)
         OR COUNT(*) FILTER (WHERE p.price >= COALESCE($4::numeric, 0)
                               AND p.price <= COALESCE($5::numeric, 999999999)) > 0
      ORDER BY b.is_verified DESC, b.created_at DESC
      LIMIT $6 OFFSET $7`,
    [search, category, area, minPrice ?? null, maxPrice ?? null, limit, offset, userId],
  );
  return result.rows;
}
