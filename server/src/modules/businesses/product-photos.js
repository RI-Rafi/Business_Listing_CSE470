import multer from 'multer';
import sharp from 'sharp';
import { pool, query } from '../../config/database.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 3, fileSize: 8 * 1024 * 1024, fields: 6, fieldSize: 8192, parts: 10 },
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
export async function saveProductWithPhotos(sql, values, files = [], removePhotoIds = '') {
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
      for (const [index, file] of files.entries()) {
        await client.query(
          'INSERT INTO product_photos (product_id, position, content_type, image_data) VALUES ($1,$2,$3,$4)',
          [product.id, free[index], file.contentType, file.buffer],
        );
      }
      product.photo_count = positions.rowCount + files.length;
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

const publicPhotos = `FROM product_photos ph
  JOIN products p ON p.id = ph.product_id
  JOIN businesses b ON b.id = p.business_id
  WHERE b.id = $1 AND p.id = $2 AND p.is_active AND b.status = 'active'`;

export async function listProductPhotos(req, res) {
  const result = await query('SELECT ph.id, ph.position ' + publicPhotos + ' ORDER BY ph.position', [req.params.businessId, req.params.productId]);
  res.json({ positions: result.rows.map(row => row.position), photos: result.rows });
}

export async function getProductPhoto(req, res) {
  const { businessId, productId, position } = req.params;
  if (!/^[123]$/.test(position)) return res.sendStatus(404);
  const result = await query(
    'SELECT ph.content_type, ph.image_data ' + publicPhotos + ' AND ph.position=$3 AND ($4::text IS NULL OR ph.id::text=$4)',
    [businessId, productId, position, req.query.id ?? null],
  );
  if (!result.rowCount) return res.sendStatus(404);
  const photo = result.rows[0];
  if (req.query.download === '1') {
    const extension = photo.content_type.split('/')[1];
    res.attachment(`item-${productId}-${position}.${extension}`);
  }
  res.set('Cross-Origin-Resource-Policy', 'cross-origin').type(photo.content_type).send(photo.image_data);
}
