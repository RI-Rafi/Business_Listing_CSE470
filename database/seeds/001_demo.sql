INSERT INTO users (id, full_name, email, password_hash, role)
VALUES
  ('10000000-0000-0000-0000-000000000001', 'Demo Business Owner', 'owner@example.com', 'development-only-password', 'owner')
ON CONFLICT (email) DO NOTHING;

INSERT INTO businesses (
  id, owner_id, name, slug, description, category, city, address, status, is_verified
)
VALUES (
  '20000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000001',
  'Dhaka Daily Market',
  'dhaka-daily-market',
  'Fresh groceries and household essentials from a local seller.',
  'Grocery',
  'Dhaka',
  'Dhanmondi, Dhaka',
  'active',
  FALSE
)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO products (business_id, name, slug, description, price, stock_quantity, category)
VALUES
  ('20000000-0000-0000-0000-000000000001', 'Fresh Vegetable Box', 'fresh-vegetable-box', 'A seasonal selection of fresh vegetables.', 650, 20, 'Groceries'),
  ('20000000-0000-0000-0000-000000000001', 'Local Honey', 'local-honey', 'Pure locally sourced honey.', 480, 12, 'Groceries')
ON CONFLICT (business_id, slug) DO NOTHING;

