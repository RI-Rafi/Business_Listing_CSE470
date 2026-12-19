UPDATE businesses SET area='Dhanmondi', latitude=23.7461, longitude=90.3742 WHERE slug='dhaka-daily-market';
UPDATE businesses SET area='Mirpur',    latitude=23.8069, longitude=90.3687 WHERE slug='rafiq-hardware-tools';

INSERT INTO businesses (owner_id, name, slug, description, category, city, area, address, latitude, longitude, status, is_verified)
SELECT u.id, v.name, v.slug, v.description, v.category, 'Dhaka', v.area, v.address, v.lat, v.lng, 'active', FALSE
FROM users u
CROSS JOIN (VALUES
  ('Gulshan Fresh Mart', 'gulshan-fresh-mart', 'Groceries and daily needs.', 'Groceries', 'Gulshan', 'Gulshan 1, Dhaka', 23.7925, 90.4078),
  ('Uttara Style Salon', 'uttara-style-salon', 'Haircuts and grooming.', 'Haircut', 'Uttara', 'Sector 7, Uttara, Dhaka', 23.8759, 90.3795),
  ('Old Dhaka Sweets', 'old-dhaka-sweets', 'Traditional sweets.', 'Food', 'Old Dhaka', 'Chawkbazar, Dhaka', 23.7104, 90.4074),
  ('Dhanmondi Book Corner', 'dhanmondi-book-corner', 'Books and stationery.', 'Stationery', 'Dhanmondi', 'Road 27, Dhanmondi, Dhaka', 23.7561, 90.3757)
) AS v(name, slug, description, category, area, address, lat, lng)
WHERE LOWER(u.email) = 'owner@example.com'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO products (business_id, name, slug, price, stock_quantity, category)
SELECT b.id, v.name, v.slug, v.price, 20, v.category
FROM (VALUES
  ('gulshan-fresh-mart', 'Rice 5kg', 'rice-5kg', 450, 'Groceries'),
  ('gulshan-fresh-mart', 'Cooking Oil 1L', 'cooking-oil-1l', 210, 'Groceries'),
  ('uttara-style-salon', 'Haircut', 'haircut', 300, 'Service'),
  ('old-dhaka-sweets', 'Rasgulla 1kg', 'rasgulla-1kg', 600, 'Food'),
  ('dhanmondi-book-corner', 'Notebook', 'notebook', 120, 'Stationery')
) AS v(bslug, name, slug, price, category)
JOIN businesses b ON b.slug = v.bslug
ON CONFLICT (business_id, slug) DO NOTHING;
