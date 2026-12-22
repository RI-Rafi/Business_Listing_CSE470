import { shopImagesSql } from '../businesses/business-images.js';
import { query } from '../../config/database.js';
import { recordAnalyticsEvents } from '../analytics/analytics.repository.js';
import { logUserActivitySafe } from '../analytics/history.service.js';

export async function listBookmarkIds(request, response, next) {
  try {
    const result = await query(
      "SELECT bm.business_id FROM bookmarks bm JOIN businesses b ON b.id=bm.business_id WHERE bm.customer_id = $1 AND b.status='active' ORDER BY bm.created_at DESC",
      [request.user.sub],
    );
    response.json({ ids: result.rows.map((row) => row.business_id) });
  } catch (error) { next(error); }
}

export async function listBookmarks(request, response, next) {
  try {
    const result = await query(
      `SELECT b.id, b.name, b.category, b.city, b.address, ${shopImagesSql}, bm.created_at
       FROM bookmarks bm
       JOIN businesses b ON b.id = bm.business_id
       WHERE bm.customer_id = $1 AND b.status = 'active'
       ORDER BY bm.created_at DESC`,
      [request.user.sub],
    );
    response.json({ data: result.rows });
  } catch (error) { next(error); }
}

export async function addBookmark(request, response, next) {
  try {
    const business = await query(
      "SELECT id FROM businesses WHERE id = $1 AND status = 'active'",
      [request.params.businessId],
    );
    if (!business.rowCount) return response.status(404).json({ message: 'Business not found.' });

    const result = await query(
      `INSERT INTO bookmarks (customer_id, business_id)
       VALUES ($1, $2)
       ON CONFLICT (customer_id, business_id) DO NOTHING
       RETURNING customer_id, business_id, created_at`,
      [request.user.sub, request.params.businessId],
    );
    if (!result.rowCount) return response.status(409).json({ message: 'This business is already bookmarked.' });
    await recordAnalyticsEvents(
      [{ businessId: request.params.businessId, eventType: 'interaction', source: 'bookmarks', metadata: { action: 'bookmark' } }],
      { userId: request.user.sub },
    );
    response.status(201).json({ bookmark: result.rows[0] });
  } catch (error) { next(error); }
}

export async function removeBookmark(request, response, next) {
  try {
    const result = await query(
      'DELETE FROM bookmarks WHERE customer_id = $1 AND business_id = $2 RETURNING business_id',
      [request.user.sub, request.params.businessId],
    );
    if (!result.rowCount) return response.status(404).json({ message: 'Bookmark not found.' });
    await logUserActivitySafe({
      businessId: request.params.businessId,
      userId: request.user.sub,
      activityType: 'bookmark_removed',
      entityType: 'business',
      entityId: request.params.businessId,
      summary: 'Removed bookmark from shop',
    });
    response.json({ deleted: true });
  } catch (error) { next(error); }
}
