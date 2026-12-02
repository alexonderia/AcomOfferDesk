-- Additive reliability migration. Stop old background consumers before rollout.
CREATE TABLE notification_outbox (
  event_id TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  published_at TIMESTAMPTZ NULL,
  failed_at TIMESTAMPTZ NULL,
  last_error_code TEXT NULL
);
CREATE INDEX notification_outbox_pending ON notification_outbox(available_at, created_at)
  WHERE published_at IS NULL AND failed_at IS NULL;

CREATE TABLE notification_inbox (
  consumer TEXT NOT NULL,
  event_key TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (consumer, event_key)
);

CREATE TABLE storage_deletion_tasks (
  id BIGSERIAL PRIMARY KEY,
  storage_object_id BIGINT NULL REFERENCES storage_objects(id) ON DELETE SET NULL,
  storage_bucket TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  content_sha256 TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  failed_at TIMESTAMPTZ NULL,
  last_error_code TEXT NULL,
  UNIQUE (storage_bucket, storage_key)
);
CREATE INDEX storage_deletion_tasks_pending ON storage_deletion_tasks(available_at)
  WHERE failed_at IS NULL;
