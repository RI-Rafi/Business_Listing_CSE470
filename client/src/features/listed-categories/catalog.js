export function isHaircutShop(category) {
  return category?.trim().toLowerCase() === 'haircut';
}

export function splitCatalog(category, products) {
  if (!isHaircutShop(category)) return { listed: [], inventory: products };
  const listed = [];
  const inventory = [];
  for (const product of products) {
    (product.stock_quantity === 0 ? listed : inventory).push(product);
  }
  return { listed, inventory };
}

export function descriptionPreview(description) {
  const words = description?.trim().split(/\s+/) ?? [];
  return words.length > 12 ? words.slice(0, 12).join(' ') + '…' : words.join(' ');
}
