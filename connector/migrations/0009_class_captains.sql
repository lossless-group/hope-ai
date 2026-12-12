-- Captains of a class, by kind. ChoiceCenter classes have pairs of captains who
-- each steward one outcome (enrollment, motivation, Stretches, accountability);
-- one person can hold more than one. Keyed like telegram_members, so a
-- placeholder from an export carries its captaincy to the live account.
CREATE TABLE class_captains (
  chat_id    INTEGER NOT NULL,
  tg_user_id INTEGER NOT NULL,
  kind       TEXT NOT NULL,     -- enrollment | motivation | stretch | accountability | …
  created_at TEXT NOT NULL,
  PRIMARY KEY (chat_id, tg_user_id, kind)
);
