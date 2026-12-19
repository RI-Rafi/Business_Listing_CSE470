INSERT INTO businesses (owner_id, name, slug, description, category, city, address, status, is_verified)
SELECT u.id, sample.name, sample.slug, sample.description, sample.category, sample.city, sample.address, 'active', FALSE
FROM users u
CROSS JOIN (VALUES
  ('Rafiq Hardware & Tools', 'rafiq-hardware-tools', 'Tools, paint, and building essentials for homes and local projects.', 'Hardware Store', 'Dhaka', 'Mirpur, Dhaka'),
  ('Shapla Hair Studio', 'shapla-hair-studio', 'Haircuts and everyday grooming in a friendly neighborhood salon.', 'Haircut', 'Chattogram', 'GEC Circle, Chattogram'),
  ('Green Basket Grocers', 'green-basket-grocers', 'Fresh produce, pantry staples, and locally sourced groceries.', 'Groceries', 'Sylhet', 'Zindabazar, Sylhet'),
  ('Paper Plane Stationery', 'paper-plane-stationery', 'School, office, and art supplies for students and creators.', 'Stationery', 'Rajshahi', 'Shaheb Bazar, Rajshahi'),
  ('Meghna Riverside Hotel', 'meghna-riverside-hotel', 'Comfortable stays and warm hospitality for visitors to Barishal.', 'Hotel', 'Barishal', 'Band Road, Barishal'),
  ('Fresh Press Dry Cleaning', 'fresh-press-dry-cleaning', 'Laundry, pressing, and garment care with convenient local service.', 'Drycleaning', 'Gazipur', 'Joydebpur, Gazipur')
) AS sample(name, slug, description, category, city, address)
WHERE LOWER(u.email) = 'admin@gmail.com'
ON CONFLICT (slug) DO NOTHING;
