-- A member's responses to the program's Stretches. The Stretch itself (the
-- assignment, verbatim) lives in the repo's stretches/ and ships in the
-- Worker; the response is private data and lives only here. It names other
-- people (a hero, what they said), so it starts private and is shared only
-- when the member sets a level for it.
CREATE TABLE stretch_responses (
  member_id  TEXT NOT NULL REFERENCES members(id),
  stretch    TEXT NOT NULL,                     -- the Stretch's slug (its file name)
  body       TEXT NOT NULL,                     -- markdown, in the member's words
  level      TEXT NOT NULL DEFAULT 'private',   -- private | dyad | power-group | team
  updated_at TEXT NOT NULL,
  PRIMARY KEY (member_id, stretch)
);
