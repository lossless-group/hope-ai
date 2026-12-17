-- Enrollments: the class's shared climb on the Summit. A captain enters each
-- power team's running total from the class's own count; Tex never reads them
-- from chat, and no one being enrolled is ever named. Every entry is kept, and
-- a team's count is its latest by as_of.
CREATE TABLE team_enrollments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id    INTEGER NOT NULL,
  team       TEXT NOT NULL,              -- telegram_members.power_team
  enrolled   INTEGER NOT NULL CHECK (enrolled >= 0),
  as_of      TEXT NOT NULL,              -- YYYY-MM-DD in the class's time zone
  note       TEXT,                       -- where the number came from, shown on the board
  set_by     TEXT,                       -- members.name
  created_at TEXT NOT NULL
);
CREATE INDEX team_enrollments_latest ON team_enrollments(chat_id, team, as_of, id);

-- What the whole class is climbing toward; null: no Enrollments view.
ALTER TABLE circles ADD COLUMN enrollment_goal INTEGER;
