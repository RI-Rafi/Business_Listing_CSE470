ALTER TABLE businesses
  ADD COLUMN IF NOT EXISTS service_person_required BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS service_seat_count INTEGER NOT NULL DEFAULT 0 CHECK (service_seat_count >= 0);

CREATE TABLE IF NOT EXISTS business_service_people (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  service_name VARCHAR(100) NOT NULL,
  seat_number INTEGER,
  accepted_at TIMESTAMPTZ,
  status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','available','booked','busy','absent','break')),
  customer_id UUID REFERENCES users(id) ON DELETE SET NULL,
  status_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, user_id),
  UNIQUE (business_id, seat_number)
);

CREATE INDEX IF NOT EXISTS idx_business_service_people_business ON business_service_people(business_id, seat_number);
CREATE INDEX IF NOT EXISTS idx_business_service_people_user ON business_service_people(user_id);
