import sharp from 'sharp';
import { query } from '../../config/database.js';

// Active shops can use cacheable URLs. Private shops keep their images inside
// the authorized JSON response so an <img> never needs the user's token.
const imagePath = kind => "'/businesses/' || b.id || '/images/" + kind + "?v=' || (extract(epoch from b.updated_at)*1000000)::bigint";
export const logoSql = `CASE
  WHEN b.logo_preview IS NULL THEN b.logo_url
  WHEN b.status='active' THEN ${imagePath('logo')}
  ELSE 'data:image/webp;base64,' || replace(encode(b.logo_preview, 'base64'), chr(10), '')
  END AS logo_url`;
export const shopImagesSql = `${logoSql},
  CASE WHEN b.status='active' AND left(b.cover_image_url,23)='data:image/webp;base64,'
    THEN ${imagePath('cover')} ELSE b.cover_image_url END AS cover_image_url`;

export async function makeLogoPreview(photo) {
  if (typeof photo !== 'string' || !/^data:image\/[\w.+-]+;base64,/i.test(photo)) return null;
  try {
    const bytes = Buffer.from(photo.slice(photo.indexOf(',') + 1), 'base64');
    return await sharp(bytes, { limitInputPixels: 50000000 })
      .rotate().resize(800, 800, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 }).toBuffer();
  } catch {
    // Retain the original for browser-supported formats unavailable in sharp.
    return null;
  }
}

export async function getBusinessImage(req, res, next) {
  try {
    const { businessId, kind } = req.params;
    const image = kind === 'logo' ? 'logo_preview'
      : "CASE WHEN left(cover_image_url,23)='data:image/webp;base64,' THEN decode(substr(cover_image_url,24), 'base64') END";
    const { rows } = await query(
      `SELECT ${image} AS image, (extract(epoch from updated_at)*1000000)::bigint AS version
         FROM businesses WHERE id=$1 AND status='active'`, [businessId]);
    if (!rows[0]?.image) return res.sendStatus(404);
    res.set('Cross-Origin-Resource-Policy', 'cross-origin');
    res.set('Cache-Control', req.query.v === String(rows[0].version) ? 'public, max-age=86400' : 'no-store');
    res.type('image/webp').send(rows[0].image);
  } catch (error) { next(error); }
}
