-- hope-ai connector: who's who, who sees what, and each member's PSP files.
-- A member's plan and logs are stored as the same YAML text as the PSP folder
-- layout (tracker.yaml, log/week-NN.yaml), so export_my_data hands back the
-- folder unchanged and the dashboard rollups are the ones in tracker.ts.

CREATE TABLE members (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  email       TEXT,
  handle      TEXT NOT NULL UNIQUE,
  role        TEXT NOT NULL DEFAULT 'member',   -- member | admin
  code_hash   TEXT NOT NULL UNIQUE,             -- SHA-256 of the personal access code
  created_at  TEXT NOT NULL,
  last_seen   TEXT
);

CREATE TABLE plans (
  member_id    TEXT PRIMARY KEY REFERENCES members(id),
  tracker_yaml TEXT,
  plan_md      TEXT,
  updated_at   TEXT NOT NULL
);

CREATE TABLE week_logs (
  member_id  TEXT NOT NULL REFERENCES members(id),
  week       INTEGER NOT NULL,
  yaml       TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (member_id, week)
);

-- Every overwrite keeps the version it replaced: undo, and the old cycles a restart sets aside.
CREATE TABLE history (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id  TEXT NOT NULL,
  kind       TEXT NOT NULL,    -- tracker | plan | week | restart
  ref        TEXT,             -- week number, or the restart label
  before     TEXT,             -- previous content (JSON for restart), null if it didn't exist
  at         TEXT NOT NULL
);
CREATE INDEX history_member ON history(member_id, id);

CREATE TABLE circles (
  id         TEXT PRIMARY KEY,
  slug       TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  kind       TEXT NOT NULL,    -- dyad | power-group | team (or another kind; see reach)
  reach      INTEGER NOT NULL, -- 1 dyad, 2 power group, 3 team: the visibility a goal needs to show here
  created_at TEXT NOT NULL
);

CREATE TABLE memberships (
  circle_id TEXT NOT NULL REFERENCES circles(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  role      TEXT NOT NULL DEFAULT 'member',  -- member | coach
  PRIMARY KEY (circle_id, member_id)
);

-- Per-goal visibility. goal_id '*' is the member's default for goals without their own row.
CREATE TABLE visibility (
  member_id TEXT NOT NULL REFERENCES members(id),
  goal_id   TEXT NOT NULL,
  level     TEXT NOT NULL,     -- private | dyad | power-group | team
  PRIMARY KEY (member_id, goal_id)
);
