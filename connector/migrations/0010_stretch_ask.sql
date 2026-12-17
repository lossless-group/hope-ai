-- A Stretch a captain adds by hand (announced on a call, or missed by the
-- judge) has no announcement post to take its wording from, so it keeps its own.
ALTER TABLE class_stretches ADD COLUMN ask TEXT;
