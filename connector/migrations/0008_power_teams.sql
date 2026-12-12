-- Which power team each participant climbs with (the Summit view). Free text,
-- e.g. "Power Team 1"; null until a captain sets it.
ALTER TABLE telegram_members ADD COLUMN power_team TEXT;
