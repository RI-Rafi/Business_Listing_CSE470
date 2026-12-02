import { pool, query } from '../../config/database.js';
import { sanitizeRichText } from '../notifications/notification.service.js';

function plainText(value) {
  return String(value ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

async function notifyBookmarkedCustomers(client, deal, businessName) {
  const customers = await client.query(
    'SELECT customer_id FROM bookmarks WHERE business_id = $1',
    [deal.business_id],
  );
  for (const { customer_id } of customers.rows) {
    await client.query(
      `INSERT INTO notifications (user_id, type, title, message, data)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        customer_id,
        deal.kind === 'restock' ? 'restock' : 'deal',
        deal.kind === 'restock' ? `${businessName} restocked an item` : `${businessName} added a deal`,
        sanitizeRichText(deal.description || `${deal.title} is available now.`),
        JSON.stringify({ businessId: deal.business_id, dealId: deal.id, kind: deal.kind }),
      ],
    );
  }
}

function validateDeal(body) {
  const kind = body.kind ?? 'deal';
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!['deal', 'restock'].includes(kind) || title.length < 2 || title.length > 160) {
    return 'Choose a valid deal title and type.';
  }
  if (kind === 'restock' && !body.productId) return 'A restock notice must include a product.';
  if (body.discountPercent !== undefined && body.discountPercent !== null && body.discountPercent !== '') {
    const discount = Number(body.discountPercent);
    if (!Number.isFinite(discount) || discount < 0 || discount > 100) return 'Discount must be between 0 and 100.';
  }
  for (const field of ['originalPrice', 'salePrice']) {
    if (body[field] !== undefined && body[field] !== null && body[field] !== '') {
      const price = Number(body[field]);
      if (!Number.isFinite(price) || price < 0) return 'Prices must be valid non-negative amounts.';
    }
  }
  if (body.expiresAt) {
    const expiration = new Date(body.expiresAt);
    if (Number.isNaN(expiration.getTime()) || expiration <= new Date()) return 'Expiration date must be in the future.';
  }
  return null;
}

export async function listDeals(request, response, next) {
  try {
    const result = await query(
      `SELECT d.*, b.name AS business_name, b.city, b.logo_url, p.name AS product_name
       FROM deals d
       JOIN businesses b ON b.id = d.business_id
       LEFT JOIN products p ON p.id = d.product_id
       WHERE d.is_active = TRUE
         AND b.status = 'active'
         AND (d.expires_at IS NULL OR d.expires_at > NOW())
       ORDER BY d.created_at DESC`,
    );
    response.json({ data: result.rows });
  } catch (error) { next(error); }
}

export async function listMyDeals(request, response, next) {
  try {
    const result = await query(
      `SELECT d.*, b.name AS business_name, p.name AS product_name
       FROM deals d
       JOIN businesses b ON b.id = d.business_id
       LEFT JOIN products p ON p.id = d.product_id
       WHERE b.owner_id = $1
       ORDER BY d.created_at DESC`,
      [request.user.sub],
    );
    response.json({ data: result.rows });
  } catch (error) { next(error); }
}

export async function createDeal(request, response, next) {
  const client = await pool.connect();
  try {
    const invalid = validateDeal(request.body);
    if (invalid) return response.status(400).json({ message: invalid });
    const { businessId, productId = null, kind = 'deal', title, description = '', discountPercent = null, originalPrice = null, salePrice = null, expiresAt = null } = request.body;

    await client.query('BEGIN');
    const business = await client.query(
      'SELECT id, name FROM businesses WHERE id = $1 AND owner_id = $2',
      [businessId, request.user.sub],
    );
    if (!business.rowCount) {
      await client.query('ROLLBACK');
      return response.status(404).json({ message: 'Business not found or you do not own it.' });
    }
    if (productId) {
      const product = await client.query(
        'SELECT id FROM products WHERE id = $1 AND business_id = $2 AND is_active = TRUE',
        [productId, businessId],
      );
      if (!product.rowCount) {
        await client.query('ROLLBACK');
        return response.status(400).json({ message: 'Product does not belong to this business.' });
      }
    }

    const result = await client.query(
      `INSERT INTO deals (business_id, product_id, kind, title, description, discount_percent, original_price, sale_price, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        businessId,
        productId,
        kind,
        title.trim(),
        sanitizeRichText(description),
        discountPercent === '' || discountPercent === null ? null : Number(discountPercent),
        originalPrice === '' || originalPrice === null ? null : Number(originalPrice),
        salePrice === '' || salePrice === null ? null : Number(salePrice),
        expiresAt || null,
      ],
    );
    await notifyBookmarkedCustomers(client, result.rows[0], business.rows[0].name);
    await client.query('COMMIT');
    response.status(201).json({ deal: result.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally { client.release(); }
}

export async function updateDeal(request, response, next) {
  try {
    const invalid = validateDeal(request.body);
    if (invalid) return response.status(400).json({ message: invalid });
    const { productId = null, kind = 'deal', title, description = '', discountPercent = null, originalPrice = null, salePrice = null, expiresAt = null } = request.body;

    const owned = await query(
      'SELECT d.id, d.business_id FROM deals d JOIN businesses b ON b.id = d.business_id WHERE d.id = $1 AND b.owner_id = $2',
      [request.params.id, request.user.sub],
    );
    if (!owned.rowCount) return response.status(404).json({ message: 'Deal not found.' });
    if (productId) {
      const product = await query(
        'SELECT id FROM products WHERE id = $1 AND business_id = $2 AND is_active = TRUE',
        [productId, owned.rows[0].business_id],
      );
      if (!product.rowCount) return response.status(400).json({ message: 'Product does not belong to this business.' });
    }
    const result = await query(
      `UPDATE deals
       SET product_id=$1, kind=$2, title=$3, description=$4, discount_percent=$5,
           original_price=$6, sale_price=$7, expires_at=$8, updated_at=NOW()
       WHERE id=$9
       RETURNING *`,
      [
        productId,
        kind,
        title.trim(),
        sanitizeRichText(description),
        discountPercent === '' || discountPercent === null ? null : Number(discountPercent),
        originalPrice === '' || originalPrice === null ? null : Number(originalPrice),
        salePrice === '' || salePrice === null ? null : Number(salePrice),
        expiresAt || null,
        request.params.id,
      ],
    );
    response.json({ deal: result.rows[0] });
  } catch (error) { next(error); }
}

export async function deleteDeal(request, response, next) {
  try {
    const result = await query(
      `DELETE FROM deals d
       USING businesses b
       WHERE d.business_id = b.id AND d.id = $1 AND b.owner_id = $2
       RETURNING d.id`,
      [request.params.id, request.user.sub],
    );
    if (!result.rowCount) return response.status(404).json({ message: 'Deal not found.' });
    response.json({ deleted: true });
  } catch (error) { next(error); }
}
