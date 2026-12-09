ALTER TABLE business_service_people
  ADD COLUMN IF NOT EXISTS service_duration_minutes INTEGER NOT NULL DEFAULT 20 CHECK (service_duration_minutes BETWEEN 1 AND 480),
  ADD COLUMN IF NOT EXISTS booking_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS booking_accepted_at TIMESTAMPTZ;
