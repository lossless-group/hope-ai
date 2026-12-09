-- 1. The ChoiceCenter model's words (references/ChoiceCenter-Model.md): a pair is
--    two participants and their coach; the whole class replaces "team".
UPDATE visibility SET level = 'pair' WHERE level = 'dyad';
UPDATE visibility SET level = 'class' WHERE level = 'team';
UPDATE stretch_responses SET level = 'pair' WHERE level = 'dyad';
UPDATE stretch_responses SET level = 'class' WHERE level = 'team';
UPDATE circles SET kind = 'pair' WHERE kind = 'dyad';
UPDATE circles SET kind = 'class' WHERE kind = 'team';

-- 2. Telegram. A class's Telegram group is bound to its class circle. The bot
--    reads the group, keeps only posts about a Stretch (the archive), and drops
--    everything else unstored.
CREATE TABLE telegram_groups (
  chat_id    INTEGER PRIMARY KEY,
  title      TEXT,
  circle_id  TEXT REFERENCES circles(id),   -- null until an admin binds it to a class
  added_at   TEXT NOT NULL,
  active     INTEGER NOT NULL DEFAULT 1      -- 0 once the bot is removed
);

-- A member's Telegram account, linked by a one-time deep link.
CREATE TABLE telegram_links (
  member_id  TEXT PRIMARY KEY REFERENCES members(id),
  tg_user_id INTEGER NOT NULL UNIQUE,
  tg_name    TEXT,
  linked_at  TEXT NOT NULL
);
CREATE TABLE telegram_link_tokens (
  token      TEXT PRIMARY KEY,
  member_id  TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- The class archive: Stretch-related posts only.
CREATE TABLE stretch_posts (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id        INTEGER NOT NULL,
  message_id     INTEGER NOT NULL,
  thread_id      INTEGER,
  circle_id      TEXT,                 -- the class, if the group is bound
  tg_user_id     INTEGER,
  author_name    TEXT,                 -- as Telegram showed it when posted
  stretch        TEXT,                 -- slug in stretches/, or null if not in the catalog yet
  stretch_guess  TEXT,                 -- the classifier's title for a Stretch we don't have yet
  kind           TEXT NOT NULL,        -- announcement | response | checkin | reflection
  text           TEXT,
  media          TEXT,                 -- JSON array of {type, file_id}
  media_group_id TEXT,
  reply_to       INTEGER,              -- message_id this replied to
  posted_at      TEXT NOT NULL,
  classified_by  TEXT NOT NULL,        -- ai | rule | manual | import
  confidence     REAL,
  level          TEXT NOT NULL DEFAULT 'class',  -- the author can narrow it, or delete it
  UNIQUE (chat_id, message_id)
);
CREATE INDEX stretch_posts_circle ON stretch_posts(circle_id, stretch, posted_at);
CREATE INDEX stretch_posts_author ON stretch_posts(tg_user_id);
