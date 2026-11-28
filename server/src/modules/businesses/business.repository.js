import { query } from '../../config/database.js';

export async function findBusinesses({ search = '', limit = 20, offset = 0 }) {
  const searchTerm = `%${search}%`;
  const result = await query(
    `SELECT id, name, slug, description, category, city, address, logo_url, cover_image_url,
            is_verified, created_at
       FROM businesses
      WHERE ($1 = '%%' OR name ILIKE $1 OR category ILIKE $1 OR city ILIKE $1)
        AND status = 'active'
      ORDER BY is_verified DESC, created_at DESC
      LIMIT $2 OFFSET $3`,
    [searchTerm, limit, offset],
  );

  return result.rows;
}

