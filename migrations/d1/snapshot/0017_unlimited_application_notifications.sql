-- Joining notifications is a baseline capability for Free and Pro accounts.
-- Keep the historical quota migration intact for reproducible snapshots, but
-- remove its runtime trigger from the production database permanently.
DROP TRIGGER IF EXISTS main_application_quota;
INSERT INTO _runtime_state(key,value)
VALUES('application_notification_limit','unlimited')
ON CONFLICT(key) DO UPDATE SET value=excluded.value;
