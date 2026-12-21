-- The class roster (/m/<class>/roster): each person's handle and three-part
-- name. display_name stays the name every page and tool shows; the roster
-- works it out from called_as (or given_name) and sur_name when it saves.
ALTER TABLE telegram_members ADD COLUMN username TEXT;
ALTER TABLE telegram_members ADD COLUMN given_name TEXT;
ALTER TABLE telegram_members ADD COLUMN called_as TEXT;
ALTER TABLE telegram_members ADD COLUMN sur_name TEXT;
-- Who added someone by hand, before they had posted. They sit under a negative
-- id until their first post, which is matched by handle, then by name.
ALTER TABLE telegram_members ADD COLUMN added_by TEXT;

-- Every roster change: who said they made it, and the values before and after.
CREATE TABLE roster_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id    INTEGER NOT NULL,
  tg_user_id INTEGER NOT NULL,
  who        TEXT NOT NULL,     -- the name they picked on the page, or members.name
  action     TEXT NOT NULL,     -- add | edit | merge | undo
  person     TEXT NOT NULL,     -- the name shown at the time
  before     TEXT,              -- JSON of the fields that changed
  after      TEXT,
  at         TEXT NOT NULL,
  undone_at  TEXT
);
CREATE INDEX roster_log_chat ON roster_log(chat_id, id);
