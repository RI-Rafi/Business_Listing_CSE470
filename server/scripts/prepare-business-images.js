import { pool } from '../src/config/database.js';
import { makeLogoPreview } from '../src/modules/businesses/business-images.js';

// Safe to rerun. Only write derived data if the original is still current.
try {
  const { rows } = await pool.query(`SELECT id FROM businesses
    WHERE logo_preview IS NULL AND logo_url LIKE 'data:image/%'`);
  let prepared = 0;
  for (const { id } of rows) {
    const { rows: [shop] } = await pool.query(
      'SELECT logo_url, xmin::text AS revision FROM businesses WHERE id=$1', [id]);
    const preview = await makeLogoPreview(shop?.logo_url);
    if (!preview) continue;
    const result = await pool.query(
      'UPDATE businesses SET logo_preview=$1 WHERE id=$2 AND xmin::text=$3 AND logo_preview IS NULL',
      [preview, id, shop.revision]);
    prepared += result.rowCount;
  }
  console.log(`Prepared ${prepared} of ${rows.length} business photo previews.`);
} finally {
  await pool.end();
}
