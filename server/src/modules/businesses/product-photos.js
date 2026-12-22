import multer from 'multer';
import sharp from 'sharp';
import { pool, query } from '../../config/database.js';
import { shopParams, visibleShopSql } from './business.repository.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 3, fileSize: 8 * 1024 * 1024, fields: 7, fieldSize: 8192, parts: 11 },
}).array('photos', 3);

export function readProductPhotos(req, res, next) {
  upload(req, res, async (error) => {
    if (error) {
      const tooLarge = error.code === 'LIMIT_FILE_SIZE';
      return res.status(tooLarge ? 413 : 400).json({
        message: tooLarge ? 'Each photo must be 8 MiB or smaller.' : 'Submit up to three photos with the item details.',
      });
    }
    try {
      for (const file of req.files ?? []) {
        const image = sharp(file.buffer, { limitInputPixels: 64_000_000 });
        const { format } = await image.metadata();
        if (!['jpeg', 'png', 'webp'].includes(format)) throw new Error('Unsupported format');
        await image.resize(1, 1).png().toBuffer();
        file.contentType = 'image/' + format;
      }
    } catch {
      return res.status(400).json({ message: 'Choose readable JPEG, PNG or WebP photos of up to 64 megapixels.' });
    }
    next();
  });
}

// The product INSERT or UPDATE locks the item for the duration of this transaction.
export async function saveProductWithPhotos(sql, values, files = [], removePhotoIds = '', thumbnail, options = {}) {
  const ids = typeof removePhotoIds === 'string' ? removePhotoIds.split(',').filter(Boolean) : null;
  const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
  if (!ids || ids.length > 3 || ids.some(id => !uuid.test(id))) {
    throw Object.assign(new Error('Invalid photo selection.'), { status: 400 });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(sql, values);
    const product = result.rows[0];
    if (product) {
      if (ids.length) {
        const removed = await client.query(
          'DELETE FROM product_photos WHERE product_id=$1 AND id=ANY($2::uuid[])',
          [product.id, ids],
        );
        if (removed.rowCount !== ids.length) {
          throw Object.assign(new Error('The photos changed. Reopen Edit item to see the current photos.'), { status: 409 });
        }
      }
      const positions = await client.query('SELECT position FROM product_photos WHERE product_id=$1', [product.id]);
      const free = [1, 2, 3].filter(slot => !positions.rows.some(row => row.position === slot));
      if (files.length > free.length) {
        throw Object.assign(new Error('An item can have up to three photos.'), { status: 409 });
      }
      let thumbnailId = thumbnail;
      for (const [index, file] of files.entries()) {
        const added = await client.query(
          'INSERT INTO product_photos (product_id, position, content_type, image_data) VALUES ($1,$2,$3,$4) RETURNING id',
          [product.id, free[index], file.contentType, file.buffer],
        );
        if (thumbnail === `new:${index}`) thumbnailId = added.rows[0].id;
      }
      if (thumbnailId !== undefined) {
        if (typeof thumbnailId !== 'string' || !uuid.test(thumbnailId)) {
          throw Object.assign(new Error('Choose a photo from this item.'), { status: 400 });
        }
        await client.query('UPDATE product_photos SET is_thumbnail=FALSE WHERE product_id=$1 AND is_thumbnail', [product.id]);
        const selected = await client.query('UPDATE product_photos SET is_thumbnail=TRUE WHERE product_id=$1 AND id=$2', [product.id, thumbnailId]);
        if (!selected.rowCount) throw Object.assign(new Error('This photo is no longer available for this item.'), { status: 409 });
      }
      const cover = await client.query(`SELECT product_thumbnail(p.id) AS thumbnail,b.status='pending' AS private_preview
        FROM products p JOIN businesses b ON b.id=p.business_id WHERE p.id=$1`, [product.id]);
      product.thumbnail = cover.rows[0].thumbnail;
      product.private_preview = cover.rows[0].private_preview;
      product.photo_count = positions.rowCount + files.length;
      if (typeof options?.onSaved === 'function') {
        await options.onSaved(client, product);
      }
    }
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

const visiblePhotos = `FROM product_photos ph
  JOIN products p ON p.id = ph.product_id
  JOIN businesses b ON b.id = p.business_id
  WHERE b.id = $1 AND p.id = $4 AND p.is_active AND ${visibleShopSql}`;

export async function listProductPhotos(req, res) {
  const result = await query("SELECT ph.id, ph.position, b.status='pending' AS private_preview " + visiblePhotos + ' ORDER BY ph.position', [...shopParams(req), req.params.productId]);
  res.json({ positions: result.rows.map(row => row.position), photos: result.rows });
}

export async function getProductPhoto(req, res) {
  const { productId, position } = req.params;
  if (!/^[123]$/.test(position)) return res.sendStatus(404);
  const result = await query(
    "SELECT ph.content_type, ph.image_data,b.status='pending' AS private_preview " + visiblePhotos + ' AND ph.position=$5 AND ($6::text IS NULL OR ph.id::text=$6)',
    [...shopParams(req), productId, position, req.query.id ?? null],
  );
  if (!result.rowCount) return res.sendStatus(404);
  const photo = result.rows[0];
  if (photo.private_preview) res.set('Cache-Control', 'private, no-store');
  res.set('Cross-Origin-Resource-Policy', 'cross-origin');
  if (req.query.size === 'thumbnail' && req.query.download !== '1') {
    const small = await sharp(photo.image_data).rotate().resize(480, 300, { fit: 'inside', withoutEnlargement: true }).webp().toBuffer();
    if (!photo.private_preview && req.query.id) res.set('Cache-Control', 'public, max-age=86400');
    return res.type('image/webp').send(small);
  }
  if (req.query.download === '1') {
    const extension = photo.content_type.split('/')[1];
    res.attachment(`item-${productId}-${position}.${extension}`);
  }
  res.type(photo.content_type).send(photo.image_data);
}
