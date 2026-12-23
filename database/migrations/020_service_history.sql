BEGIN;

ALTER TABLE business_service_people
  ADD COLUMN IF NOT EXISTS history_public boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS duty_kind text CHECK (duty_kind IN ('store', 'selling')),
  ADD COLUMN IF NOT EXISTS duty_started_at timestamptz;

ALTER TABLE service_person_work_sessions
  ADD COLUMN IF NOT EXISTS work_type text NOT NULL DEFAULT 'service'
    CHECK (work_type IN ('service', 'store', 'selling')),
  ADD COLUMN IF NOT EXISTS service_name varchar(100),
  ADD COLUMN IF NOT EXISTS booking_accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS worked_seconds integer CHECK (worked_seconds >= 0);

-- An employee can be available for bookings at multiple shops, but only
-- one shop can count their time. This also guards concurrent tab requests.
CREATE UNIQUE INDEX IF NOT EXISTS one_active_service_clock
  ON business_service_people(user_id) WHERE duty_kind IS NOT NULL OR status='busy';
CREATE INDEX IF NOT EXISTS work_sessions_by_person
  ON service_person_work_sessions(service_person_user_id, started_at DESC);

-- Extend the completion trigger from 009. A customer timer pauses the
-- store clock. Restoring it at the actual deadline avoids counting time twice.
CREATE OR REPLACE FUNCTION record_completed_service_person_work() RETURNS trigger AS $$
DECLARE
  moment timestamptz := statement_timestamp();
  began timestamptz;
  kind text;
  customer_label text;
  seconds_worked integer;
BEGIN
  IF NEW.status IN ('absent','break','pending') THEN
    NEW.duty_kind := NULL;
  END IF;
  IF OLD.status='busy' AND NEW.status<>'busy' THEN
    kind := 'service';
    moment := LEAST(moment, OLD.status_until);
    began := COALESCE(OLD.service_started_at, moment);
    SELECT full_name INTO customer_label FROM users WHERE id=OLD.customer_id;
    NEW.service_started_at := NULL;
    NEW.customer_id := NULL;
    NEW.status_until := NULL;
    NEW.booking_expires_at := NULL;
    NEW.booking_accepted_at := NULL;
    NEW.duty_started_at := CASE WHEN NEW.duty_kind IS NOT NULL THEN moment END;
  ELSIF NEW.duty_kind IS DISTINCT FROM OLD.duty_kind OR
        (NEW.status='busy' AND OLD.status<>'busy') THEN
    kind := OLD.duty_kind;
    began := OLD.duty_started_at;
    NEW.duty_started_at := CASE WHEN NEW.duty_kind IS NOT NULL AND NEW.status<>'busy' THEN moment END;
    IF NEW.status='busy' THEN NEW.service_started_at := moment; END IF;
  END IF;

  IF began IS NOT NULL AND kind IS NOT NULL THEN
    seconds_worked := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM moment - began))::integer);
    INSERT INTO service_person_work_sessions
      (business_id, service_person_user_id, customer_user_id, customer_name,
       started_at, ended_at, worked_minutes, worked_seconds, hourly_wage, work_type, service_name, booking_accepted_at)
    VALUES (OLD.business_id, OLD.user_id, CASE WHEN kind='service' THEN OLD.customer_id END,
      COALESCE(customer_label, CASE WHEN kind='service' THEN 'Customer' ELSE '' END),
      began, moment, GREATEST(1, CEIL(seconds_worked/60.0)::integer), seconds_worked, OLD.hourly_wage,
      kind, OLD.service_name, CASE WHEN kind='service' THEN OLD.booking_accepted_at END);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER trg_record_completed_service_person_work
BEFORE UPDATE OF status, duty_kind ON business_service_people
FOR EACH ROW EXECUTE FUNCTION record_completed_service_person_work();

COMMIT;
