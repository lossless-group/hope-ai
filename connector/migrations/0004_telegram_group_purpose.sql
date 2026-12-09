-- A group does nothing until an admin gives it a purpose. "stretches": the bot
-- archives its Stretch posts (e.g. LV236 STRETCH LINE). "linked": tied to its
-- class, nothing read or kept (e.g. LV236 OFFICIAL TEAM LINE). "none": ignored;
-- only its id and title are recorded, so an admin can recognize it.
ALTER TABLE telegram_groups ADD COLUMN purpose TEXT NOT NULL DEFAULT 'none';
UPDATE telegram_groups SET purpose = 'stretches' WHERE circle_id IS NOT NULL;
