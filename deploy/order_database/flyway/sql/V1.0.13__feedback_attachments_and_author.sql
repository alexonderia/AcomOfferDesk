-- Snapshot names for new submissions; historical names are resolved from profiles.
-- Version 1.0.12 is reserved by the database owner's contractor binding history migration.
ALTER TABLE feed_back ADD COLUMN author_name_snapshot TEXT;

CREATE TABLE feedback_files (
    id BIGINT PRIMARY KEY REFERENCES files(id) ON DELETE RESTRICT,
    feedback_id BIGINT NOT NULL REFERENCES feed_back(id) ON DELETE CASCADE
);
CREATE INDEX ix_feedback_files_feedback_id ON feedback_files(feedback_id);
