import { useState } from 'react';
import { shopImageUrl } from '../api/http.js';

// Vite bundles these as versioned URLs. Only the selected image is downloaded.
const photos = import.meta.glob('../assets/shop-photos/*.webp', { eager: true, import: 'default' });
const subjects = [
  [/\b(?:sweets?|mishti|mithai|rasgulla|desserts?)\b/i, 'sweets', 'Traditional sweets'],
  [/\b(?:book(?:s|store|shop)?|library)\b/i, 'books', 'Bookshelves'],
  [/\b(?:stationery|school supplies|art supplies)\b/i, 'stationery', 'Notebooks and pencils'],
  [/\b(?:hair|haircuts?|barber(?:shop)?|barbar|salon)\b/i, 'salon', 'Hair salon chairs'],
  [/\b(?:dry\s*clean(?:ing|ers?)|laundry|laundromat)\b/i, 'laundry', 'Iron and folded laundry'],
  [/\b(?:hotels?|resort|guest\s*house)\b/i, 'hotel', 'Hotel room overlooking the water'],
  [/\b(?:green basket|grocers?|vegetables?|torkari)\b/i, 'greens', 'Basket of fresh vegetables'],
  [/\b(?:mart|supermarket|minimart)\b/i, 'mart', 'Grocery store aisle'],
  [/\b(?:market|grocer(?:y|ies))\b/i, 'market', 'Local produce market'],
];

function representativePhoto(business, detail) {
  const match = subjects.find(([pattern]) => pattern.test(business.name))
    ?? subjects.find(([pattern]) => pattern.test(business.category));
  if (!match) return null;
  const [, subject, description] = match;
  const file = detail ? subject : subject + '-small';
  return { src: photos[`../assets/shop-photos/${file}.webp`], description };
}

// Keep illustrative photos out of owner edit forms and verification evidence.
export default function ShopImage({ business, detail = false, preferCover = false, className, children = null }) {
  const [failed, setFailed] = useState([]);
  const { logo_url: logo, cover_image_url: cover } = business;
  const sources = preferCover ? [cover, logo] : [logo, cover];
  const original = sources.map(shopImageUrl).find(url => url?.trim() && !failed.includes(url));
  const sample = original ? null : representativePhoto(business, detail);
  const src = original || sample?.src;
  if (!src || failed.includes(src)) return children;

  return <img
    className={className}
    src={src}
    alt={sample ? `${sample.description} (illustrative photo)` : business.name}
    title={sample ? 'Illustrative photo' : undefined}
    loading={detail ? 'eager' : 'lazy'}
    decoding="async"
    onError={() => setFailed(urls => [...urls, src])}
  />;
}
