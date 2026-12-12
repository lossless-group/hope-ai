-- The Momentum Board: a class's Day 1 (for the 100-day sun), and "I already
-- did this" flags from personal links, for the captains to check.
ALTER TABLE circles ADD COLUMN day_one TEXT;          -- ISO date of the class's Day 1; null: the first Stretch's date
ALTER TABLE circles ADD COLUMN length_days INTEGER;   -- null: 100

CREATE TABLE board_flags (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id          INTEGER NOT NULL,
  tg_user_id       INTEGER NOT NULL,
  class_stretch_id INTEGER NOT NULL,
  created_at       TEXT NOT NULL,
  resolved_at      TEXT,
  UNIQUE (chat_id, tg_user_id, class_stretch_id)
);
