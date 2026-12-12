-- A name to show instead of the Telegram one (or the exporter's contact name,
-- which is what an HTML export carries). Matching still uses name.
ALTER TABLE telegram_members ADD COLUMN display_name TEXT;
