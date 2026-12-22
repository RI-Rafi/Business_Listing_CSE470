import { makeLogoPreview, shopImagesSql } from './business-images.js';
import { findBusinesses, listedCategorySql, shopParams, visibleShopSql } from './business.repository.js';
import { pool, query } from '../../config/database.js';
import { saveProductWithPhotos } from './product-photos.js';
import { randomUUID } from 'node:crypto';
import { geocodeDhaka } from './geocode.js';
import { recordAnalyticsEvents } from '../analytics/analytics.repository.js';
import {
  buildProductChangeSummary,
  logUserActivitySafe,
  recordProductHistory,
  recordUserActivity,
} from '../analytics/history.service.js';
import { registerNotificationResponseHandler, withNotificationTransaction } from '../notifications/notification.service.js';

function normalizeWebsiteUrl(value) {
  if (typeof value !== 'string') return { valid: true, url: null };
  const trimmed = value.trim();
  if (!trimmed) return { valid: true, url: null };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, url: null };
    }
    return { valid: true, url: parsed.toString().slice(0, 500) };
  } catch {
    return { valid: false, url: null };
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function listBusinesses(request, response, next) {
  try {
    const businesses = await findBusinesses(request.validated.query, request.user?.sub);
    response.json({ data: businesses });
  } catch (error) {
    next(error);
  }
}

export async function getFilterOptions(request, response, next) {
  try {
    const { rows } = await query(`SELECT
      ARRAY(SELECT DISTINCT category FROM businesses WHERE status='active' ORDER BY category) AS categories,
      ARRAY(SELECT DISTINCT area FROM businesses WHERE status='active' AND area <> '' ORDER BY area) AS areas`);
    response.json(rows[0]);
  } catch (error) { next(error); }
}

export async function listMyBusinesses(request, response, next) {
  try {
    const result = await query(
      `SELECT id, name, description, category, city, address, latitude, longitude, ${shopImagesSql}, website_url, status, is_verified, verification_pending FROM businesses b WHERE owner_id = $1 ORDER BY created_at DESC`,
      [request.user.sub],
    );
    response.json({ data: result.rows });
  } catch (error) { next(error); }
}

export async function getBusiness(request, response, next) {
  try {
    const { businessId } = request.params;
    if (!UUID_RE.test(businessId)) return response.status(404).json({ message: 'Business not found.' });
    const result = await query(
      `SELECT b.id, b.owner_id, u.full_name AS owner_name,
              b.name, b.description, b.category, b.city, b.area, b.address, b.latitude, b.longitude,
              b.phone, b.email, b.website_url, ${shopImagesSql}, b.is_verified, b.status, b.verification_pending,
              (SELECT COUNT(*)::int FROM bookmarks bk WHERE bk.business_id = b.id) AS bookmark_count,
              EXISTS(SELECT 1 FROM business_subscriptions WHERE business_id=b.id AND customer_id=$2) AS is_subscribed,
              CASE WHEN $2::uuid IS NULL THEN FALSE
                   ELSE EXISTS(SELECT 1 FROM bookmarks bk WHERE bk.business_id = b.id AND bk.customer_id = $2::uuid)
              END AS is_bookmarked
       FROM businesses b
       LEFT JOIN users u ON u.id = b.owner_id
       WHERE b.id = $1 AND ${visibleShopSql}`,
      shopParams(request),
    );
    if (!result.rowCount) return response.status(404).json({ message: 'Business not found.' });
    response.json({ business: result.rows[0] });
  } catch (error) { next(error); }
}

function validLocation(pin) {
  return pin != null && (Number.isFinite(pin.lat) && Math.abs(pin.lat) <= 90 &&
    Number.isFinite(pin.lng) && Math.abs(pin.lng) <= 180);
}

function validBusinessThumbnail(value) {
  return value == null || (typeof value === 'string' && value.length <= 400000 &&
    /^data:image\/webp;base64,UklGR[A-Za-z0-9+/]+={0,2}$/.test(value));
}

export async function createBusiness(request, response, next) {
  try {
    const { name, category, description = '', city = '', address = '', photo = '', websiteUrl = '' } = request.body;
    if (typeof name !== 'string' || name.trim().length < 2 || name.length > 160 || typeof category !== 'string' || !category.trim() || category.length > 100) {
      return response.status(400).json({ message: 'Add a business name and category to continue.' });
    }
    if (typeof address !== 'string' || !address.trim() || address.trim().length > 500) return response.status(400).json({ message: 'Enter a business address (up to 500 characters).' });
    if (typeof city !== 'string' || !city.trim()) return response.status(400).json({ message: 'Select a district.' });
    if (!validLocation(request.body.location)) return response.status(400).json({ message: 'Choose a valid map location.' });
    if (!validBusinessThumbnail(request.body.thumbnail)) return response.status(400).json({ message: 'Choose a valid directory thumbnail.' });
    const serviceRequired = Boolean(request.body.servicePersonRequired);
    const seatCount = Math.max(0, Math.min(100, Number(request.body.seatCount) || 0));
    if (serviceRequired && seatCount < 1) return response.status(400).json({ message: 'Set at least one service person seat.' });
    const normalizedWebsite = normalizeWebsiteUrl(websiteUrl);
    if (!normalizedWebsite.valid) {
      return response.status(400).json({ message: 'Enter a valid website URL starting with http:// or https://.' });
    }
    const slugBase = name.trim().toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 140) || 'business';
    const slug = `${slugBase}-${randomUUID().slice(0, 8)}`;
    const geo = String(city).toLowerCase() === 'dhaka' ? await geocodeDhaka(address) : null;
    const result = await query(
      `INSERT INTO businesses AS b (owner_id, name, slug, category, description, city, address, logo_url, website_url, area, latitude, longitude, status, service_person_required, service_seat_count, cover_image_url, logo_preview)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'pending', $13, $14, $15, $16)
       RETURNING id, name, description, category, city, address, latitude, longitude, ${shopImagesSql}, website_url, status, is_verified, verification_pending`,
      [request.user.sub, name.trim(), slug, category.trim(), String(description).slice(0, 2000), String(city).slice(0, 100), address.trim(), photo || null, normalizedWebsite.url, geo?.area ?? null, request.body.location.lat, request.body.location.lng, serviceRequired, seatCount, request.body.thumbnail ?? null, await makeLogoPreview(photo)],
    );
    response.status(201).json({ business: result.rows[0] });
  } catch (error) { next(error); }
}

export async function updateBusiness(request, response, next) {
  try {
    const { name, category, description = '', city = '', address = '', photo = '', websiteUrl = '' } = request.body;
    if (typeof name !== 'string' || name.trim().length < 2 || name.length > 160 || typeof category !== 'string' || !category.trim() || category.length > 100) return response.status(400).json({ message: 'Add a business name and category to continue.' });
    if (typeof address !== 'string' || !address.trim() || address.trim().length > 500) return response.status(400).json({ message: 'Enter a business address (up to 500 characters).' });
    if (typeof city !== 'string' || !city.trim()) return response.status(400).json({ message: 'Select a district.' });
    if (!validLocation(request.body.location)) return response.status(400).json({ message: 'Choose a valid map location.' });
    if (!validBusinessThumbnail(request.body.thumbnail)) return response.status(400).json({ message: 'Choose a valid directory thumbnail.' });
    const normalizedWebsite = normalizeWebsiteUrl(websiteUrl);
    if (!normalizedWebsite.valid) {
      return response.status(400).json({ message: 'Enter a valid website URL starting with http:// or https://.' });
    }
    const geo = String(city).toLowerCase() === 'dhaka' ? await geocodeDhaka(address) : null;
    const result = await query(
      `UPDATE businesses AS b SET name=$1, category=$2, description=$3, city=$4, address=$5, website_url=$7,
              logo_url=CASE WHEN $15 THEN $6 ELSE logo_url END,
              logo_preview=CASE WHEN $15 THEN $16 ELSE logo_preview END,
              area=COALESCE($8, area), latitude=$9, longitude=$10, cover_image_url=CASE WHEN $13 THEN $14 ELSE cover_image_url END, updated_at=NOW()
       WHERE id=$11 AND owner_id=$12 AND NOT verification_pending
       RETURNING id, name, description, category, city, address, latitude, longitude, ${shopImagesSql}, website_url, status, is_verified, verification_pending`,
      [name.trim(), category.trim(), String(description).slice(0, 2000), String(city).slice(0, 100), address.trim(), photo || null, normalizedWebsite.url, geo?.area ?? null, request.body.location.lat, request.body.location.lng, request.params.businessId, request.user.sub, Object.hasOwn(request.body, 'thumbnail'), request.body.thumbnail ?? null, Object.hasOwn(request.body, 'photo'), await makeLogoPreview(photo)],
    );
    if (!result.rowCount) return response.status(404).json({ message: 'Business not found.' });
    response.json({ business: result.rows[0] });
  } catch (error) { next(error); }
}

export async function addBookmark(request, response, next) {
  try {
    const { businessId } = request.params;
    if (!UUID_RE.test(businessId)) return response.status(404).json({ message: 'Business not found.' });
    const exists = await query(`SELECT id FROM businesses WHERE id = $1 AND status = 'active'`, [businessId]);
    if (!exists.rowCount) return response.status(404).json({ message: 'Business not found.' });

    const inserted = await query(
      `INSERT INTO bookmarks (customer_id, business_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING business_id`,
      [request.user.sub, businessId],
    );
    if (inserted.rowCount > 0) {
      await recordAnalyticsEvents(
        [{ businessId, eventType: 'interaction', source: 'shop_detail', metadata: { action: 'bookmark' } }],
        { userId: request.user.sub },
      );
    }
    const countResult = await query('SELECT COUNT(*)::int AS count FROM bookmarks WHERE business_id = $1', [businessId]);
    response.json({ bookmarked: true, bookmarkCount: countResult.rows[0].count });
  } catch (error) { next(error); }
}

export async function removeBookmark(request, response, next) {
  try {
    const { businessId } = request.params;
    if (!UUID_RE.test(businessId)) return response.status(404).json({ message: 'Business not found.' });
    await query('DELETE FROM bookmarks WHERE customer_id = $1 AND business_id = $2', [request.user.sub, businessId]);
    const countResult = await query('SELECT COUNT(*)::int AS count FROM bookmarks WHERE business_id = $1', [businessId]);
    await logUserActivitySafe({
      businessId,
      userId: request.user.sub,
      activityType: 'bookmark_removed',
      entityType: 'business',
      entityId: businessId,
      summary: 'Removed bookmark from shop',
    });
    response.json({ bookmarked: false, bookmarkCount: countResult.rows[0].count });
  } catch (error) { next(error); }
}

export async function deleteBusiness(request, response, next) {
  try {
    const result = await query('DELETE FROM businesses WHERE id=$1 AND owner_id=$2 RETURNING id', [request.params.businessId, request.user.sub]);
    if (!result.rowCount) return response.status(404).json({ message: 'Business not found.' });
    response.json({ deleted: true });
  } catch (error) { next(error); }
}

async function ownedBusiness(businessId, userId) {
  const result = await query('SELECT id FROM businesses WHERE id = $1 AND owner_id = $2', [businessId, userId]);
  return result.rowCount > 0;
}

export async function listMyProducts(request, response, next) {
  try {
    const result = await query(
      `SELECT p.id, p.name, p.description, p.price, p.stock_quantity, p.category, p.created_at,
              (SELECT COUNT(*)::int FROM product_photos WHERE product_id=p.id) AS photo_count,
              product_thumbnail(p.id) AS thumbnail, b.status='pending' AS private_preview
       FROM products p JOIN businesses b ON b.id=p.business_id
       WHERE b.id=$1 AND p.is_active AND ${visibleShopSql} ORDER BY p.created_at DESC`,
      shopParams(request),
    );
    response.json({ data: result.rows });
  } catch (error) { next(error); }
}

export async function createProduct(request, response, next) {
  try {
    if (!(await ownedBusiness(request.params.businessId, request.user.sub))) return response.status(404).json({ message: 'Business not found.' });
    const { name, description = '', price, stockQuantity = 0, category = '' } = request.body;
    const parsedPrice = Number(price);
    const parsedStock = Number(stockQuantity);
    if (typeof name !== 'string' || name.trim().length < 2 || name.length > 160 || !Number.isFinite(parsedPrice) || parsedPrice < 0 || !Number.isInteger(parsedStock) || parsedStock < 0) {
      return response.status(400).json({ message: 'Enter a product name, a valid price, and a whole-number quantity.' });
    }
    const slugBase = name.trim().toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 140) || 'item';
    const result = await saveProductWithPhotos(
      `INSERT INTO products (business_id, name, slug, description, price, stock_quantity, category)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, name, description, price, stock_quantity, category, created_at`,
      [request.params.businessId, name.trim(), `${slugBase}-${randomUUID().slice(0, 8)}`, String(description).slice(0, 2000), parsedPrice, parsedStock, String(category).slice(0, 100)],
      request.files, undefined, request.body.thumbnail,
      {
        onSaved: async (client, product) => {
          await recordProductHistory(client, {
            businessId: request.params.businessId,
            productId: product.id,
            productName: product.name,
            changedBy: request.user.sub,
            newPrice: product.price,
            newStock: product.stock_quantity,
            isCreate: true,
            changeSource: 'owner_create',
          });
          await recordUserActivity(client, {
            businessId: request.params.businessId,
            userId: request.user.sub,
            productId: product.id,
            activityType: 'product_created',
            entityType: 'product',
            entityId: product.id,
            summary: buildProductChangeSummary(product.name, 'created', {
              newPrice: product.price,
              newStock: product.stock_quantity,
            }),
            metadata: { price: Number(product.price), stock: Number(product.stock_quantity) },
          });
        },
      },
    );
    response.status(201).json({ product: result.rows[0] });
  } catch (error) { next(error); }
}

export async function updateProduct(request, response, next) {
  try {
    if (!(await ownedBusiness(request.params.businessId, request.user.sub))) {
      return response.status(404).json({ message: 'Business not found.' });
    }

    const { name, description = '', price, stockQuantity = 0, category = '' } = request.body;
    const parsedPrice = Number(price);
    const parsedStock = Number(stockQuantity);
    if (
      typeof name !== 'string' || name.trim().length < 2 || name.length > 160 ||
      !Number.isFinite(parsedPrice) || parsedPrice < 0 ||
      !Number.isInteger(parsedStock) || parsedStock < 0 ||
      typeof description !== 'string' || typeof category !== 'string'
    ) {
      return response.status(400).json({ message: 'Enter a valid item name, price, and whole-number quantity.' });
    }

    const previousRes = await query(
      `SELECT name, price, stock_quantity
       FROM products
       WHERE id=$1 AND business_id=$2 AND is_active=TRUE`,
      [request.params.productId, request.params.businessId],
    );
    const previousProduct = previousRes.rows[0] || null;
    if (!previousProduct) return response.status(404).json({ message: 'Item not found.' });

    const result = await saveProductWithPhotos(
      `UPDATE products
       SET name=$1, description=$2, price=$3, stock_quantity=$4, category=$5, updated_at=NOW()
       WHERE id=$6 AND business_id=$7 AND is_active=TRUE
       RETURNING id, name, description, price, stock_quantity, category, created_at`,
      [name.trim(), description.slice(0, 2000), parsedPrice, parsedStock, category.slice(0, 100), request.params.productId, request.params.businessId],
      request.files,
      request.body.removePhotoIds, request.body.thumbnail,
      {
        onSaved: async (client, product) => {
          const hist = await recordProductHistory(client, {
            businessId: request.params.businessId,
            productId: product.id,
            productName: product.name,
            changedBy: request.user.sub,
            oldPrice: previousProduct.price,
            newPrice: product.price,
            oldStock: previousProduct.stock_quantity,
            newStock: product.stock_quantity,
            changeSource: 'owner_edit',
          });
          if (hist) {
            await recordUserActivity(client, {
              businessId: request.params.businessId,
              userId: request.user.sub,
              productId: product.id,
              activityType: 'product_updated',
              entityType: 'product',
              entityId: product.id,
              summary: buildProductChangeSummary(product.name, hist.change_type, {
                oldPrice: previousProduct.price,
                newPrice: product.price,
                oldStock: previousProduct.stock_quantity,
                newStock: product.stock_quantity,
              }),
              metadata: {
                changeType: hist.change_type,
                oldPrice: Number(previousProduct.price),
                newPrice: Number(product.price),
                oldStock: Number(previousProduct.stock_quantity),
                newStock: Number(product.stock_quantity),
              },
            });
          }
        },
      },
    );
    if (!result.rowCount) return response.status(404).json({ message: 'Item not found.' });
    response.json({ product: result.rows[0] });
  } catch (error) { next(error); }
}

async function ownsBusiness(businessId, userId) {
    const r = await query("SELECT id FROM businesses WHERE id=$1 AND owner_id=$2 AND LOWER(category) IN ('market','grocery','groceries')", [businessId, userId]);
  return r.rowCount > 0;
}
export async function listMarketItems(req, res, next) {
  try {
    const r = await query(`SELECT p.id,p.name,p.description,p.price,p.stock_quantity,p.category,p.quantity_unit,p.currency,
      product_thumbnail(p.id) AS thumbnail,b.status='pending' AS private_preview
      FROM products p JOIN businesses b ON b.id=p.business_id WHERE b.id=$1 AND ${visibleShopSql}
      AND LOWER(b.category) IN ('market','grocery','groceries') AND p.is_active=TRUE ORDER BY p.name`, shopParams(req));
    res.json({ data: r.rows });
  } catch (e) { next(e); }
}
export async function saveMarketItems(req, res, next) {
  const rows = req.body.items;
  if (!Array.isArray(rows) || !rows.length || rows.length > 200 || rows.some((i) => typeof i.name !== 'string' || !i.name.trim() || !Number.isFinite(Number(i.price)) || Number(i.price)<0 || !Number.isInteger(Number(i.quantity)) || Number(i.quantity)<1 || !['Dozen','KG','Per Item'].includes(i.unit))) return res.status(400).json({ message:'Check item names, prices, quantities, and units.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const own = await client.query("SELECT id FROM businesses WHERE id=$1 AND owner_id=$2 AND LOWER(category) IN ('market','grocery','groceries') FOR UPDATE", [req.params.businessId, req.user.sub]);
    if (!own.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({message:'Market business not found.'}); }
    for (const item of rows) {
      const found = await client.query(
        'SELECT id, name, price, stock_quantity FROM products WHERE business_id=$1 AND LOWER(name)=LOWER($2) LIMIT 1 FOR UPDATE',
        [req.params.businessId, item.name.trim()],
      );
      if (found.rowCount) {
        const prev = found.rows[0];
        const nextPrice = Number(item.price);
        const addedQty = Number(item.quantity);
        const nextStock = Number(prev.stock_quantity) + addedQty;
        await client.query(
          'UPDATE products SET price=$1,stock_quantity=stock_quantity+$2,quantity_unit=$3,currency=\'BDT\',updated_at=NOW() WHERE id=$4',
          [nextPrice, addedQty, item.unit, prev.id],
        );
        const hist = await recordProductHistory(client, {
          businessId: req.params.businessId,
          productId: prev.id,
          productName: prev.name,
          changedBy: req.user.sub,
          oldPrice: prev.price,
          newPrice: nextPrice,
          oldStock: prev.stock_quantity,
          newStock: nextStock,
          changeSource: 'market_bulk',
          note: `Bulk restock (+${addedQty})`,
        });
        if (hist) {
          await recordUserActivity(client, {
            businessId: req.params.businessId,
            userId: req.user.sub,
            productId: prev.id,
            activityType: 'product_updated',
            entityType: 'product',
            entityId: prev.id,
            summary: buildProductChangeSummary(prev.name, hist.change_type, {
              oldPrice: prev.price,
              newPrice: nextPrice,
              oldStock: prev.stock_quantity,
              newStock: nextStock,
            }),
            metadata: { source: 'market_bulk', addedQty },
          });
        }
      } else {
        const inserted = await client.query(
          'INSERT INTO products(business_id,name,slug,description,price,stock_quantity,category,quantity_unit,currency) VALUES($1,$2,$3,$4,$5,$6,$7,$8,\'BDT\') RETURNING id,name,price,stock_quantity',
          [req.params.businessId, item.name.trim(), `${item.name.trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,120)||'item'}-${randomUUID().slice(0,8)}`, item.description||'', Number(item.price), Number(item.quantity), item.category||'Market', item.unit],
        );
        const created = inserted.rows[0];
        await recordProductHistory(client, {
          businessId: req.params.businessId,
          productId: created.id,
          productName: created.name,
          changedBy: req.user.sub,
          newPrice: created.price,
          newStock: created.stock_quantity,
          isCreate: true,
          changeSource: 'market_bulk',
        });
        await recordUserActivity(client, {
          businessId: req.params.businessId,
          userId: req.user.sub,
          productId: created.id,
          activityType: 'product_created',
          entityType: 'product',
          entityId: created.id,
          summary: buildProductChangeSummary(created.name, 'created', {
            newPrice: created.price,
            newStock: created.stock_quantity,
          }),
          metadata: { source: 'market_bulk' },
        });
      }
    }
    await client.query('COMMIT');
    const saved = await query('SELECT id,name,price,stock_quantity,quantity_unit,currency,product_thumbnail(id) AS thumbnail FROM products WHERE business_id=$1 AND is_active=TRUE ORDER BY name',[req.params.businessId]);
    res.status(201).json({data:saved.rows});
  } catch(e) { await client.query('ROLLBACK'); next(e); } finally { client.release(); }
}
export async function updateMarketItem(req,res,next) {
  try { if (!(await ownsBusiness(req.params.businessId,req.user.sub))) return res.status(404).json({message:'Market business not found.'});
    const {name,price,quantity,unit}=req.body;
    if(typeof name!=='string'||!name.trim()||!Number.isFinite(Number(price))||Number(price)<0||!Number.isInteger(Number(quantity))||Number(quantity)<0||!['Dozen','KG','Per Item'].includes(unit)) return res.status(400).json({message:'Check item details.'});
    const prevRes = await query('SELECT name, price, stock_quantity FROM products WHERE id=$1 AND business_id=$2', [req.params.itemId, req.params.businessId]);
    const prevItem = prevRes.rows[0] || null;
    if (!prevItem) return res.status(404).json({ message: 'Item not found.' });
    const r = await saveProductWithPhotos(
      'UPDATE products SET name=$1,price=$2,stock_quantity=$3,quantity_unit=$4,updated_at=NOW() WHERE id=$5 AND business_id=$6 RETURNING id,name,price,stock_quantity,quantity_unit,currency,updated_at',
      [name.trim(), Number(price), Number(quantity), unit, req.params.itemId, req.params.businessId],
      [], req.body.removePhotoIds, req.body.thumbnail,
      {
        onSaved: async (client, product) => {
          const hist = await recordProductHistory(client, {
            businessId: req.params.businessId,
            productId: product.id,
            productName: product.name,
            changedBy: req.user.sub,
            oldPrice: prevItem.price,
            newPrice: product.price,
            oldStock: prevItem.stock_quantity,
            newStock: product.stock_quantity,
            changeSource: 'market_edit',
          });
          if (hist) {
            await recordUserActivity(client, {
              businessId: req.params.businessId,
              userId: req.user.sub,
              productId: product.id,
              activityType: 'product_updated',
              entityType: 'product',
              entityId: product.id,
              summary: buildProductChangeSummary(product.name, hist.change_type, {
                oldPrice: prevItem.price,
                newPrice: product.price,
                oldStock: prevItem.stock_quantity,
                newStock: product.stock_quantity,
              }),
              metadata: { source: 'market_edit', changeType: hist.change_type },
            });
          }
        },
      },
    );
    if(!r.rowCount)return res.status(404).json({message:'Item not found.'}); res.json({item:r.rows[0]});
  } catch(e){next(e);}
}
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

export async function placeItemRequest(client, writer, { customerId, businessId, itemId, quantity, marketOnly = false, requireAvailableStock = false }) {
  const marketFilter = marketOnly ? "AND LOWER(b.category) IN ('market','grocery','groceries')" : '';
  const found = await client.query(
    `SELECT p.id AS product_id, p.name AS product_name, p.stock_quantity,
            b.id AS business_id, b.name AS business_name, b.owner_id,
            u.id AS customer_id, u.full_name AS customer_name, u.email AS customer_email
     FROM products p
     JOIN businesses b ON b.id = p.business_id
     JOIN users u ON u.id = $1
     WHERE p.id = $2 AND b.id = $3 AND b.status = 'active' AND p.is_active = TRUE
       AND NOT ${listedCategorySql} ${marketFilter}
     FOR UPDATE OF p`,
    [customerId, itemId, businessId],
  );
  if (!found.rowCount) {
    throw Object.assign(new Error(marketOnly ? 'That item is not available for request.' : 'Item not found.'), { status: marketOnly ? 400 : 404 });
  }

  const item = found.rows[0];
  if (item.owner_id === customerId) {
    throw Object.assign(new Error('You cannot request an item from your own business.'), { status: 400 });
  }
  if (requireAvailableStock && item.stock_quantity < quantity) {
    throw Object.assign(new Error('That quantity is not currently available.'), { status: 400 });
  }

  const inserted = await client.query(
    'INSERT INTO item_requests(product_id, customer_id, quantity) VALUES ($1, $2, $3) RETURNING id, product_id, customer_id, quantity, status, created_at',
    [item.product_id, item.customer_id, quantity],
  );
  const requester = item.customer_name || item.customer_email;
  await recordUserActivity(client, {
    businessId: item.business_id,
    userId: item.customer_id,
    productId: item.product_id,
    activityType: 'item_request_created',
    entityType: 'item_request',
    entityId: inserted.rows[0].id,
    summary: `Requested ${quantity} × ${item.product_name}`,
    metadata: { quantity, productName: item.product_name },
  });
  await writer.createNotification({
    userId: item.owner_id, type: 'item_request',
    title: `${item.business_name} received an item request`,
    message: `<p>${escapeHtml(requester)} requested ${quantity} × <strong>${escapeHtml(item.product_name)}</strong> from ${escapeHtml(item.business_name)}.</p>`,
    data: {
      requestId: inserted.rows[0].id, businessId: item.business_id,
      productId: item.product_id, productName: item.product_name,
      customerId: item.customer_id, customerName: requester, quantity,
    },
  });
  return inserted.rows[0];
}

async function createItemRequest(req, res, next, { marketOnly = false, requireAvailableStock = false } = {}) {
  const quantity = Number(req.body.quantity);
  if (!Number.isInteger(quantity) || quantity < 1) return res.status(400).json({ message: 'Choose a valid quantity.' });

  try {
    const request = await withNotificationTransaction((client, writer) => placeItemRequest(client, writer, {
      customerId: req.user.sub, businessId: req.params.businessId, itemId: req.params.itemId,
      quantity, marketOnly, requireAvailableStock,
    }));
    res.status(201).json({ request });
  } catch (error) { next(error); }
}

export async function requestMarketItem(req, res, next) {
  return createItemRequest(req, res, next, { marketOnly: true, requireAvailableStock: true });
}

export async function requestProduct(req, res, next) {
  return createItemRequest(req, res, next);
}

async function resolveItemRequest(client, writer, { requestId, businessId, ownerId, status, marketOnly = false }) {
  const marketFilter = marketOnly ? "AND LOWER(b.category) IN ('market','grocery','groceries')" : '';
  const { rows } = await client.query(
    `SELECT ir.quantity, ir.product_id, ir.customer_id, p.name, p.price, p.stock_quantity, b.name AS business_name,
            b.id AS business_id, b.category
     FROM item_requests ir JOIN products p ON p.id=ir.product_id JOIN businesses b ON b.id=p.business_id
     WHERE ir.id=$1 AND ir.status='pending' AND b.id=$2 AND b.owner_id=$3 ${marketFilter}
     FOR UPDATE OF ir,p`,
    [requestId, businessId, ownerId],
  );
  const item = rows[0];
  if (!item) throw Object.assign(new Error('Pending request not found.'), { status: 404 });

  if (status === 'provided' && ['market', 'grocery', 'groceries'].includes(item.category?.trim().toLowerCase())) {
    const stock = await client.query(
      'UPDATE products SET stock_quantity=stock_quantity-$1,updated_at=NOW() WHERE id=$2 AND stock_quantity >= $1 RETURNING stock_quantity',
      [item.quantity, item.product_id],
    );
    if (!stock.rowCount) throw Object.assign(new Error('Not enough stock remains to provide this request.'), { status: 409 });
    const nextStock = stock.rows?.[0]?.stock_quantity ?? (
      item.stock_quantity !== undefined && item.stock_quantity !== null
        ? Number(item.stock_quantity) - item.quantity
        : null
    );
    if (nextStock !== null && item.stock_quantity !== undefined && item.stock_quantity !== null) {
      await recordProductHistory(client, {
        businessId: item.business_id,
        productId: item.product_id,
        productName: item.name,
        changedBy: ownerId,
        oldPrice: item.price ?? null,
        newPrice: item.price ?? null,
        oldStock: item.stock_quantity,
        newStock: nextStock,
        changeSource: 'item_request_fulfilled',
        note: `Fulfilled request for ${item.quantity} unit${item.quantity > 1 ? 's' : ''}`,
      });
    }
  }

  await client.query('UPDATE item_requests SET status=$1,updated_at=NOW() WHERE id=$2', [status, requestId]);
  await recordUserActivity(client, {
    businessId: item.business_id,
    userId: ownerId,
    productId: item.product_id,
    activityType: status === 'provided' ? 'item_request_provided' : 'item_request_rejected',
    entityType: 'item_request',
    entityId: requestId,
    summary: `${status === 'provided' ? 'Provided' : 'Declined'} request: ${item.quantity} × ${item.name}`,
    metadata: { quantity: item.quantity, customerId: item.customer_id },
  });
  await writer.createNotification({
    userId: item.customer_id, type: 'item_request_confirmation',
    title: status === 'provided' ? 'Item request provided' : 'Item request declined',
    message: `${item.quantity} × <strong>${escapeHtml(item.name)}</strong>`,
    data: { businessId: item.business_id, businessName: item.business_name, requestId },
  });
}

registerNotificationResponseHandler('item_request', async (notification, decision, client, writer) => {
  await resolveItemRequest(client, writer, {
    requestId: notification.data?.requestId,
    businessId: notification.data?.businessId,
    ownerId: notification.user_id,
    status: decision === 'accept' ? 'provided' : 'rejected',
  });
});

export async function listMarketRequests(req,res,next) {
  try {if(!(await ownsBusiness(req.params.businessId,req.user.sub)))return res.status(404).json({message:'Market business not found.'});
    const r=await query('SELECT ir.id,ir.quantity,ir.status,ir.created_at,p.name FROM item_requests ir JOIN products p ON p.id=ir.product_id WHERE p.business_id=$1 ORDER BY ir.created_at DESC',[req.params.businessId]);res.json({data:r.rows});
  }catch(e){next(e);}
}
export async function decideMarketRequest(req,res,next) {
  const { status } = req.body;
  if (!['provided', 'rejected'].includes(status)) return res.status(400).json({ message: 'Invalid request decision.' });
  try {
    await withNotificationTransaction(async (client, writer) => {
      await resolveItemRequest(client, writer, {
        requestId: req.params.requestId,
        businessId: req.params.businessId,
        ownerId: req.user.sub,
        status,
        marketOnly: true,
      });
    });
    res.json({ status });
  } catch (error) { next(error); }
}
