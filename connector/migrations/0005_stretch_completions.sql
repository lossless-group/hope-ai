-- Counting completions: the class's Stretches as announced in its Telegram
-- group, everyone who posts there (the roster), and which posts complete
-- which Stretch. Captains aggregate this and report it back to the class.

CREATE TABLE class_stretches (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id         INTEGER NOT NULL,
  circle_id       TEXT,
  title           TEXT NOT NULL,
  catalog         TEXT,              -- slug in the repo's stretches/, when it's one we have
  announced_at    TEXT NOT NULL,
  due_text        TEXT,              -- as announced, e.g. "Tuesday, 4:44 PM"
  due_at          TEXT,              -- ISO, when it could be worked out (an admin can correct it)
  announcement_id INTEGER,           -- stretch_posts.id of the announcement
  found_by        TEXT NOT NULL      -- ai | manual
);
CREATE INDEX class_stretches_chat ON class_stretches(chat_id, announced_at);

-- Everyone who posts in a Stretch group. Role decides who counts toward
-- "not completed": only participants do.
CREATE TABLE telegram_members (
  chat_id    INTEGER NOT NULL,
  tg_user_id INTEGER NOT NULL,
  name       TEXT,
  role       TEXT NOT NULL DEFAULT 'participant',  -- participant | coach | staff | exclude
  first_seen TEXT NOT NULL,
  last_seen  TEXT NOT NULL,
  PRIMARY KEY (chat_id, tg_user_id)
);

ALTER TABLE stretch_posts ADD COLUMN class_stretch_id INTEGER;
ALTER TABLE stretch_posts ADD COLUMN completes INTEGER NOT NULL DEFAULT 0;  -- 1: the AI (or an admin) judged this post a completion
ALTER TABLE stretch_posts ADD COLUMN note TEXT;                             -- the judge's one-line reason
CREATE INDEX stretch_posts_class_stretch ON stretch_posts(class_stretch_id, completes);
