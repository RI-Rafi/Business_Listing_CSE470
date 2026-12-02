-- Idempotent demo analytics and grocery request seed data for the Trending page

-- Remove placeholder example.com URLs if previously seeded so website links never fail DNS lookup
UPDATE businesses
SET website_url = NULL
WHERE website_url LIKE 'https://local-listing.example.com/%';

-- Seed representative analytics events across businesses (deterministic UUIDs for idempotency)
WITH seed_specs(slug, event_type, source, count_val, hours_ago, seed_offset) AS (
  VALUES
    -- Dhaka Daily Market (high visits, strong CTR, website views, interactions, grocery orders)
    ('dhaka-daily-market', 'impression'::shop_event_type, 'businesses_page', 38, 18, 100),
    ('dhaka-daily-market', 'business_click'::shop_event_type, 'businesses_page', 24, 16, 200),
    ('dhaka-daily-market', 'shop_visit'::shop_event_type, 'businesses_page', 28, 14, 300),
    ('dhaka-daily-market', 'website_view'::shop_event_type, 'shop_detail', 19, 12, 400),
    ('dhaka-daily-market', 'interaction'::shop_event_type, 'shop_detail', 14, 8, 500),

    -- Gulshan Fresh Mart (very high grocery orders + visits)
    ('gulshan-fresh-mart', 'impression'::shop_event_type, 'businesses_page', 42, 20, 600),
    ('gulshan-fresh-mart', 'business_click'::shop_event_type, 'businesses_page', 26, 17, 700),
    ('gulshan-fresh-mart', 'shop_visit'::shop_event_type, 'businesses_page', 30, 15, 800),
    ('gulshan-fresh-mart', 'website_view'::shop_event_type, 'shop_detail', 21, 10, 900),
    ('gulshan-fresh-mart', 'interaction'::shop_event_type, 'shop_detail', 16, 6, 1000),

    -- Uttara Style Salon (strong non-grocery visits, high click rate, website views & interactions)
    ('uttara-style-salon', 'impression'::shop_event_type, 'businesses_page', 30, 24, 1100),
    ('uttara-style-salon', 'business_click'::shop_event_type, 'businesses_page', 21, 20, 1200),
    ('uttara-style-salon', 'shop_visit'::shop_event_type, 'businesses_page', 24, 18, 1300),
    ('uttara-style-salon', 'website_view'::shop_event_type, 'shop_detail', 18, 12, 1400),
    ('uttara-style-salon', 'interaction'::shop_event_type, 'shop_detail', 17, 5, 1500),

    -- Old Dhaka Sweets (high click rate & website engagement)
    ('old-dhaka-sweets', 'impression'::shop_event_type, 'businesses_page', 28, 36, 1600),
    ('old-dhaka-sweets', 'business_click'::shop_event_type, 'businesses_page', 16, 30, 1700),
    ('old-dhaka-sweets', 'shop_visit'::shop_event_type, 'businesses_page', 19, 26, 1800),
    ('old-dhaka-sweets', 'website_view'::shop_event_type, 'shop_detail', 13, 22, 1900),
    ('old-dhaka-sweets', 'interaction'::shop_event_type, 'shop_detail', 11, 10, 2000),

    -- Dhanmondi Book Corner
    ('dhanmondi-book-corner', 'impression'::shop_event_type, 'businesses_page', 26, 48, 2100),
    ('dhanmondi-book-corner', 'business_click'::shop_event_type, 'businesses_page', 12, 40, 2200),
    ('dhanmondi-book-corner', 'shop_visit'::shop_event_type, 'businesses_page', 14, 34, 2300),
    ('dhanmondi-book-corner', 'website_view'::shop_event_type, 'shop_detail', 9, 28, 2400),
    ('dhanmondi-book-corner', 'interaction'::shop_event_type, 'shop_detail', 8, 14, 2500),

    -- Rafiq Hardware & Tools (if seeded)
    ('rafiq-hardware-tools', 'impression'::shop_event_type, 'businesses_page', 24, 60, 2600),
    ('rafiq-hardware-tools', 'business_click'::shop_event_type, 'businesses_page', 10, 52, 2700),
    ('rafiq-hardware-tools', 'shop_visit'::shop_event_type, 'businesses_page', 11, 46, 2800),
    ('rafiq-hardware-tools', 'website_view'::shop_event_type, 'shop_detail', 7, 38, 2900),
    ('rafiq-hardware-tools', 'interaction'::shop_event_type, 'shop_detail', 6, 20, 3000)
),
expanded AS (
  SELECT
    ('30000000-0000-0000-0000-' || LPAD((s.seed_offset + gs.n)::TEXT, 12, '0'))::UUID AS event_id,
    b.id AS business_id,
    s.event_type,
    s.source,
    'demo-seed-' || s.slug || '-' || gs.n AS session_id,
    jsonb_build_object('seeded', true) AS metadata,
    NOW() - ((s.hours_ago + (gs.n % 6)) * INTERVAL '1 hour') AS created_at
  FROM seed_specs s
  JOIN businesses b ON b.slug = s.slug
  CROSS JOIN LATERAL generate_series(1, s.count_val) AS gs(n)
)
INSERT INTO shop_analytics_events (id, business_id, session_id, event_type, source, metadata, created_at)
SELECT event_id, business_id, session_id, event_type, source, metadata, created_at
FROM expanded
ON CONFLICT (id) DO NOTHING;

-- Seed sample grocery item requests so grocery ordering factor has realistic baseline data
INSERT INTO item_requests (id, product_id, customer_id, quantity, status, created_at, updated_at)
SELECT
  req.id::UUID,
  p.id,
  u.id,
  req.qty,
  req.status::item_request_status,
  NOW() - (req.hours_ago * INTERVAL '1 hour'),
  NOW() - (req.hours_ago * INTERVAL '1 hour')
FROM (VALUES
  ('40000000-0000-0000-0000-000000000001', 'dhaka-daily-market', 'fresh-vegetable-box', 2, 'provided', 12),
  ('40000000-0000-0000-0000-000000000002', 'dhaka-daily-market', 'local-honey', 1, 'provided', 9),
  ('40000000-0000-0000-0000-000000000003', 'dhaka-daily-market', 'fresh-vegetable-box', 3, 'pending', 3),
  ('40000000-0000-0000-0000-000000000004', 'gulshan-fresh-mart', 'rice-5kg', 2, 'provided', 15),
  ('40000000-0000-0000-0000-000000000005', 'gulshan-fresh-mart', 'cooking-oil-1l', 3, 'provided', 11),
  ('40000000-0000-0000-0000-000000000006', 'gulshan-fresh-mart', 'rice-5kg', 1, 'provided', 6),
  ('40000000-0000-0000-0000-000000000007', 'gulshan-fresh-mart', 'cooking-oil-1l', 2, 'pending', 2)
) AS req(id, bslug, pslug, qty, status, hours_ago)
JOIN businesses b ON b.slug = req.bslug
JOIN products p ON p.business_id = b.id AND p.slug = req.pslug
JOIN users u ON LOWER(u.email) = 'owner@example.com'
ON CONFLICT (id) DO NOTHING;
