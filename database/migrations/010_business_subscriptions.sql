BEGIN;

CREATE TABLE IF NOT EXISTS business_subscriptions (
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notifications_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  booking_at TIMESTAMPTZ,
  booking_items JSONB NOT NULL DEFAULT '[]',
  PRIMARY KEY (business_id, customer_id),
  CHECK ((booking_at IS NULL) = (jsonb_array_length(booking_items) = 0))
);

CREATE INDEX IF NOT EXISTS idx_subscription_bookings_due
  ON business_subscriptions(booking_at) WHERE booking_at IS NOT NULL;

COMMIT;
