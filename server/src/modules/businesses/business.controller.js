import { findBusinesses } from './business.repository.js';
import { query } from '../../config/database.js';
import { randomUUID } from 'node:crypto';

export async function listBusinesses(request, response, next) {
  try {
    const businesses = await findBusinesses(request.validated.query);
    response.json({ data: businesses });
  } catch (error) {
    next(error);
  }
}

export async function listMyBusinesses(request, response, next) {
  try {
    const result = await query(
      'SELECT id, name, description, category, city, address, logo_url FROM businesses WHERE owner_id = $1 ORDER BY created_at DESC',
      [request.user.sub],
    );
    response.json({ data: result.rows });
  } catch (error) { next(error); }
}

export async function getBusiness(request, response, next) {
  try {
    const result = await query('SELECT id, name, description, category, city, address, logo_url FROM businesses WHERE id=$1 AND status=\'active\'', [request.params.businessId]);
    if (!result.rowCount) return response.status(404).json({ message: 'Business not found.' });
    response.json({ business: result.rows[0] });
  } catch (error) { next(error); }
}

export async function createBusiness(request, response, next) {
  try {
    const { name, category, description = '', city = '', address = '', photo = '' } = request.body;
    if (typeof name !== 'string' || name.trim().length < 2 || name.length > 160 || typeof category !== 'string' || !category.trim() || category.length > 100) {
      return response.status(400).json({ message: 'Add a business name and category to continue.' });
    }
    const slugBase = name.trim().toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 140) || 'business';
    const slug = `${slugBase}-${randomUUID().slice(0, 8)}`;
    const result = await query(
      `INSERT INTO businesses (owner_id, name, slug, category, description, city, address, logo_url, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active')
       RETURNING id, name, description, category, city, address, logo_url`,
      [request.user.sub, name.trim(), slug, category.trim(), String(description).slice(0, 2000), String(city).slice(0, 100), String(address).slice(0, 500), photo || null],
    );
    response.status(201).json({ business: result.rows[0] });
  } catch (error) { next(error); }
}

export async function updateBusiness(request, response, next) {
  try {
    const { name, category, description = '', city = '', address = '', photo = '' } = request.body;
    if (typeof name !== 'string' || name.trim().length < 2 || name.length > 160 || typeof category !== 'string' || !category.trim() || category.length > 100) return response.status(400).json({ message: 'Add a business name and category to continue.' });
    const result = await query(
      `UPDATE businesses SET name=$1, category=$2, description=$3, city=$4, address=$5, logo_url=$6, updated_at=NOW()
       WHERE id=$7 AND owner_id=$8 RETURNING id, name, description, category, city, address, logo_url`,
      [name.trim(), category.trim(), String(description).slice(0, 2000), String(city).slice(0, 100), String(address).slice(0, 500), photo || null, request.params.businessId, request.user.sub],
    );
    if (!result.rowCount) return response.status(404).json({ message: 'Business not found.' });
    response.json({ business: result.rows[0] });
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
      `SELECT id, name, description, price, stock_quantity, category, created_at
       FROM products WHERE business_id = $1 AND is_active = TRUE ORDER BY created_at DESC`,
      [request.params.businessId],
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
    const result = await query(
      `INSERT INTO products (business_id, name, slug, description, price, stock_quantity, category)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, name, description, price, stock_quantity, category, created_at`,
      [request.params.businessId, name.trim(), `${slugBase}-${randomUUID().slice(0, 8)}`, String(description).slice(0, 2000), parsedPrice, parsedStock, String(category).slice(0, 100)],
    );
    response.status(201).json({ product: result.rows[0] });
  } catch (error) { next(error); }
}

