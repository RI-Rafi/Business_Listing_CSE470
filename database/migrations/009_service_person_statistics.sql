ALTER TABLE business_service_people
  ADD COLUMN IF NOT EXISTS hourly_wage NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (hourly_wage >= 0),
  ADD COLUMN IF NOT EXISTS service_started_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS service_person_work_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  service_person_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  customer_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  customer_name VARCHAR(120) NOT NULL,
  started_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ NOT NULL,
  worked_minutes INTEGER NOT NULL CHECK (worked_minutes > 0),
  hourly_wage NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (hourly_wage >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_service_work_month ON service_person_work_sessions(business_id, service_person_user_id, started_at DESC);

CREATE OR REPLACE FUNCTION record_completed_service_person_work() RETURNS TRIGGER AS $$
DECLARE
  customer_label VARCHAR(120);
  session_end TIMESTAMPTZ;
  duration_minutes INTEGER;
BEGIN
  IF OLD.status = 'busy' AND NEW.status = 'available' AND OLD.customer_id IS NOT NULL THEN
    session_end := CASE WHEN OLD.status_until <= NOW() THEN OLD.status_until ELSE NOW() END;
    duration_minutes := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (session_end - COALESCE(OLD.service_started_at, session_end))) / 60.0)::INTEGER);
    SELECT COALESCE(full_name, 'Customer') INTO customer_label FROM users WHERE id=OLD.customer_id;
    INSERT INTO service_person_work_sessions (business_id,service_person_user_id,customer_user_id,customer_name,started_at,ended_at,worked_minutes,hourly_wage)
    VALUES (OLD.business_id,OLD.user_id,OLD.customer_id,COALESCE(customer_label,'Customer'),COALESCE(OLD.service_started_at,session_end),session_end,duration_minutes,OLD.hourly_wage);
    NEW.service_started_at := NULL;
    NEW.customer_id := NULL;
    NEW.status_until := NULL;
    NEW.booking_expires_at := NULL;
    NEW.booking_accepted_at := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_record_completed_service_person_work ON business_service_people;
CREATE TRIGGER trg_record_completed_service_person_work
BEFORE UPDATE OF status ON business_service_people
FOR EACH ROW EXECUTE FUNCTION record_completed_service_person_work();
