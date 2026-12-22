-- roles
CREATE TABLE IF NOT EXISTS roles (
  id            SMALLINT PRIMARY KEY,
  role          TEXT NOT NULL UNIQUE
);

-- users
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  id_role       SMALLINT NOT NULL REFERENCES roles(id),
  id_parent     TEXT NULL,
  status        TEXT NOT NULL DEFAULT 'review' CHECK (status IN ('active', 'inactive', 'review', 'blacklist')),
  created_at    TIMESTAMP NOT NULL DEFAULT now(),
  updated_at    TIMESTAMP NOT NULL DEFAULT now(),
  CONSTRAINT users_parent_fk
    FOREIGN KEY (id_parent) REFERENCES users(id) ON DELETE SET NULL
);

-- profiles
CREATE TABLE IF NOT EXISTS profiles (
  id            TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  full_name     TEXT NOT NULL,
  phone         TEXT NULL,
  mail          TEXT NULL
);

-- company_contacts
CREATE TABLE IF NOT EXISTS company_contacts (
  id            TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  company_name  TEXT NOT NULL,
  inn           TEXT NOT NULL,
  phone         TEXT NULL,
  mail          TEXT NULL,
  address       TEXT NULL,
  note          TEXT NULL
);

-- user_auth_accounts
CREATE TABLE IF NOT EXISTS user_auth_accounts (
  id                    BIGSERIAL PRIMARY KEY,
  id_user               TEXT NOT NULL,
  provider              TEXT NOT NULL,
  external_subject_id   TEXT NOT NULL,
  external_username     TEXT NULL,
  external_email        TEXT NULL,
  is_active             BOOLEAN NOT NULL DEFAULT TRUE,
  linked_at             TIMESTAMP NOT NULL DEFAULT now(),
  last_login_at         TIMESTAMP NULL,
  CONSTRAINT user_auth_accounts_user_fk
    FOREIGN KEY (id_user) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT user_auth_accounts_provider_chk
    CHECK (provider IN ('keycloak', 'telegram', 'max', 'phone', 'email')),
  CONSTRAINT user_auth_accounts_subject_not_blank
    CHECK (btrim(external_subject_id) <> '')
);

-- user_contact_channels
CREATE TABLE IF NOT EXISTS user_contact_channels (
  id                        BIGSERIAL PRIMARY KEY,
  id_user                   TEXT NOT NULL,
  channel_type              TEXT NOT NULL,
  channel_value             TEXT NOT NULL,
  is_verified               BOOLEAN NOT NULL DEFAULT FALSE,
  verified_at               TIMESTAMP NULL,
  is_primary                BOOLEAN NOT NULL DEFAULT FALSE,
  is_active                 BOOLEAN NOT NULL DEFAULT TRUE,
  created_at                TIMESTAMP NOT NULL DEFAULT now(),
  updated_at                TIMESTAMP NOT NULL DEFAULT now(),
  CONSTRAINT user_contact_channels_user_fk
    FOREIGN KEY (id_user) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT user_contact_channels_type_chk
    CHECK (channel_type IN ('email', 'phone', 'telegram', 'max')),
  CONSTRAINT user_contact_channels_value_not_blank
    CHECK (btrim(channel_value) <> '')
);

-- user_notification_preferences
CREATE TABLE IF NOT EXISTS user_notification_preferences (
  id                  BIGSERIAL PRIMARY KEY,
  id_contact_channel  BIGINT NOT NULL,
  notification_type   TEXT NOT NULL,
  is_enabled          BOOLEAN NOT NULL DEFAULT TRUE,
  created_at          TIMESTAMP NOT NULL DEFAULT now(),
  updated_at          TIMESTAMP NOT NULL DEFAULT now(),
  CONSTRAINT user_notification_preferences_channel_fk
    FOREIGN KEY (id_contact_channel) REFERENCES user_contact_channels(id) ON DELETE CASCADE,
  CONSTRAINT user_notification_preferences_type_chk
    CHECK (notification_type IN ('chat', 'request', 'offer', 'system'))
);

-- storage_objects
CREATE TABLE IF NOT EXISTS storage_objects (
  id              BIGSERIAL PRIMARY KEY,
  storage_bucket  TEXT NOT NULL,
  storage_key     TEXT NOT NULL,
  content_sha256  TEXT NOT NULL,
  mime_type       TEXT NOT NULL,
  size_bytes      BIGINT NOT NULL,
  CONSTRAINT storage_objects_storage_key_uk
    UNIQUE (storage_key),
  CONSTRAINT storage_objects_storage_bucket_not_blank
    CHECK (btrim(storage_bucket) <> ''),
  CONSTRAINT storage_objects_storage_key_not_blank
    CHECK (btrim(storage_key) <> ''),
  CONSTRAINT storage_objects_content_sha256_not_blank
    CHECK (btrim(content_sha256) <> ''),
  CONSTRAINT storage_objects_mime_type_not_blank
    CHECK (btrim(mime_type) <> ''),
  CONSTRAINT storage_objects_size_bytes_non_negative
    CHECK (size_bytes >= 0)
);

-- files
CREATE TABLE IF NOT EXISTS files (
  id                 BIGSERIAL PRIMARY KEY,
  id_storage_object  BIGINT NOT NULL,
  original_name      TEXT NOT NULL,
  created_at         TIMESTAMP NOT NULL DEFAULT now(),
  CONSTRAINT files_id_storage_object_fk
    FOREIGN KEY (id_storage_object) REFERENCES storage_objects(id) ON DELETE RESTRICT,
  CONSTRAINT files_original_name_not_blank
    CHECK (btrim(original_name) <> '')
);

-- requests
CREATE TABLE IF NOT EXISTS requests (
  id              BIGSERIAL PRIMARY KEY,
  description     TEXT,
  status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'review', 'closed', 'cancelled')),
  deadline_at     TIMESTAMP NOT NULL,
  created_at      TIMESTAMP NOT NULL DEFAULT now(),
  closed_at       TIMESTAMP,
  id_offer        BIGINT,
  id_user         TEXT NOT NULL REFERENCES users(id),
  initial_amount  NUMERIC(14,2),
  final_amount    NUMERIC(14,2),
  updated_at      TIMESTAMP NOT NULL DEFAULT now()
);

-- request_hidden_contractors
CREATE TABLE IF NOT EXISTS request_hidden_contractors (
  id_request      BIGINT NOT NULL,
  id_user         TEXT NOT NULL,
  CONSTRAINT request_hidden_contractors_pk
    PRIMARY KEY (id_request, id_user),
  CONSTRAINT request_hidden_contractors_request_fk
    FOREIGN KEY (id_request) REFERENCES requests(id) ON DELETE CASCADE,
  CONSTRAINT request_hidden_contractors_user_fk
    FOREIGN KEY (id_user) REFERENCES users(id)
);

-- offers
CREATE TABLE IF NOT EXISTS offers (
  id            BIGSERIAL PRIMARY KEY,
  id_request    BIGINT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  id_user       TEXT NOT NULL REFERENCES users(id),
  status        TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'deleted', 'accepted', 'rejected')),
  offer_amount  NUMERIC(14,2),
  created_at    TIMESTAMP NOT NULL DEFAULT now(),
  updated_at    TIMESTAMP NOT NULL DEFAULT now()
);

-- chosen_offer_id FK
ALTER TABLE requests
  ADD CONSTRAINT requests_id_offer_fk
  FOREIGN KEY (id_offer) REFERENCES offers(id) ON DELETE SET NULL;

-- request_offer_stats: 1 row per request
CREATE TABLE IF NOT EXISTS request_offer_stats (
  request_id            BIGINT PRIMARY KEY REFERENCES requests(id) ON DELETE CASCADE,
  count_submitted       INT NOT NULL DEFAULT 0,
  count_deleted_alert   INT NOT NULL DEFAULT 0,
  count_accepted_total  INT NOT NULL DEFAULT 0,
  count_rejected_total  INT NOT NULL DEFAULT 0,
  updated_at            TIMESTAMP NOT NULL DEFAULT now()
);

-- chats: 1 row per offer
CREATE TABLE IF NOT EXISTS chats (
  id              BIGINT PRIMARY KEY REFERENCES offers(id) ON DELETE CASCADE,
  last_message_id BIGINT,
  last_message_at TIMESTAMP NOT NULL DEFAULT now()
);

-- messages
CREATE TABLE IF NOT EXISTS messages (
  id            BIGSERIAL PRIMARY KEY,
  id_chat       BIGINT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  id_user       TEXT NOT NULL REFERENCES users(id),
  text          TEXT NOT NULL,
  type          TEXT NOT NULL CHECK (type IN ('text', 'system', 'file', 'mixed', 'email')),
  reply_to_id   BIGINT,
  created_at    TIMESTAMP NOT NULL DEFAULT now(),
  updated_at    TIMESTAMP NOT NULL DEFAULT now(),
  CONSTRAINT messages_reply_to_fk
    FOREIGN KEY (reply_to_id) REFERENCES messages(id) ON DELETE SET NULL
);

ALTER TABLE chats
  ADD CONSTRAINT chats_last_message_fk
  FOREIGN KEY (last_message_id) REFERENCES messages(id) ON DELETE SET NULL;

-- chat_participants
CREATE TABLE IF NOT EXISTS chat_participants (
  id_chat               BIGINT NOT NULL,
  id_user               TEXT NOT NULL,
  joined_at             TIMESTAMP NOT NULL DEFAULT now(),
  left_at               TIMESTAMP,
  last_read_message_id  BIGINT,
  last_read_at          TIMESTAMP NOT NULL DEFAULT now(),
  is_muted              BOOLEAN NOT NULL DEFAULT FALSE,
  is_archived           BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT chat_participants_pk
    PRIMARY KEY (id_chat, id_user),
  CONSTRAINT chat_participants_chat_fk
    FOREIGN KEY (id_chat) REFERENCES chats(id) ON DELETE CASCADE,
  CONSTRAINT chat_participants_last_read_message_fk
    FOREIGN KEY (last_read_message_id) REFERENCES messages(id) ON DELETE SET NULL,
  CONSTRAINT chat_participants_user_fk
    FOREIGN KEY (id_user) REFERENCES users(id) ON DELETE CASCADE
);

-- message_receipts
CREATE TABLE IF NOT EXISTS message_receipts (
  id_message    BIGINT NOT NULL,
  id_user       TEXT NOT NULL,
  delivered_at  TIMESTAMP,
  read_at       TIMESTAMP,
  CONSTRAINT message_receipts_pk
    PRIMARY KEY (id_message, id_user),
  CONSTRAINT message_receipts_message_fk
    FOREIGN KEY (id_message) REFERENCES messages(id) ON DELETE CASCADE,
  CONSTRAINT message_receipts_user_fk
    FOREIGN KEY (id_user) REFERENCES users(id) ON DELETE CASCADE
);

-- request_files
CREATE TABLE IF NOT EXISTS request_files (
  id          BIGINT PRIMARY KEY REFERENCES files(id) ON DELETE RESTRICT,
  id_request  BIGINT NOT NULL REFERENCES requests(id) ON DELETE CASCADE
);

-- offer_files
CREATE TABLE IF NOT EXISTS offer_files (
  id        BIGINT PRIMARY KEY REFERENCES files(id) ON DELETE RESTRICT,
  id_offer  BIGINT NOT NULL REFERENCES offers(id) ON DELETE CASCADE
);

-- message_files
CREATE TABLE IF NOT EXISTS message_files (
  id          BIGINT PRIMARY KEY REFERENCES files(id) ON DELETE RESTRICT,
  id_message  BIGINT NOT NULL REFERENCES messages(id) ON DELETE CASCADE
);

-- normative_files
CREATE TABLE IF NOT EXISTS normative_files (
  id       BIGINT PRIMARY KEY,
  id_file  BIGINT NOT NULL REFERENCES files(id) ON DELETE RESTRICT
);

-- user_status_periods
CREATE TABLE IF NOT EXISTS user_status_periods (
  id         BIGSERIAL PRIMARY KEY,
  id_user    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status     TEXT NOT NULL CHECK (status IN ('sick', 'vacation', 'fired', 'maternity', 'business_trip', 'unavailable')),
  started_at TIMESTAMP NOT NULL DEFAULT now(),
  ended_at   TIMESTAMP NOT NULL,
  CONSTRAINT user_status_periods_period_chk
    CHECK (ended_at >= started_at)
);

CREATE TABLE IF NOT EXISTS feed_back (
  id    BIGSERIAL PRIMARY KEY,
  text  TEXT NOT NULL
);

-- users hierarchy lookups
CREATE INDEX IF NOT EXISTS idx_users_id_parent
ON users (id_parent);

-- employee/user lists by role
CREATE INDEX IF NOT EXISTS idx_users_id_role
ON users (id_role);

-- employee/user lists by status
CREATE INDEX IF NOT EXISTS idx_users_status
ON users (status);

CREATE UNIQUE INDEX IF NOT EXISTS ux_user_auth_accounts_provider_subject
ON user_auth_accounts (provider, external_subject_id);

CREATE INDEX IF NOT EXISTS idx_user_auth_accounts_id_user
ON user_auth_accounts (id_user, provider);

CREATE UNIQUE INDEX IF NOT EXISTS ux_user_contact_channels_type_value
ON user_contact_channels (channel_type, channel_value);

CREATE INDEX IF NOT EXISTS idx_user_contact_channels_user_type
ON user_contact_channels (id_user, channel_type);

CREATE UNIQUE INDEX IF NOT EXISTS ux_user_contact_channels_primary_per_type
ON user_contact_channels (id_user, channel_type)
WHERE is_primary = TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS ux_user_notification_preferences_channel_type
ON user_notification_preferences (id_contact_channel, notification_type);

-- case-insensitive profile search by email
CREATE INDEX IF NOT EXISTS idx_profiles_mail_lower
ON profiles ((lower(mail)));

-- deduplication by content hash; clean duplicates before applying on existing data
CREATE UNIQUE INDEX IF NOT EXISTS ux_storage_objects_content_sha256
ON storage_objects (content_sha256);

-- reverse lookup from file metadata to storage object
CREATE INDEX IF NOT EXISTS idx_files_id_storage_object
ON files (id_storage_object);

-- request lists by status
CREATE INDEX IF NOT EXISTS idx_requests_status_updated_at
ON requests (status, updated_at DESC, id DESC);

-- request lists by responsible user
CREATE INDEX IF NOT EXISTS idx_requests_id_user_updated_at
ON requests (id_user, updated_at DESC, id DESC);

-- reverse lookup for hidden contractors by user
CREATE INDEX IF NOT EXISTS idx_request_hidden_contractors_id_user
ON request_hidden_contractors (id_user, id_request);

-- offer lists by request
CREATE INDEX IF NOT EXISTS idx_offers_id_request_created_at
ON offers (id_request, created_at DESC, id DESC);

-- offer lists by status
CREATE INDEX IF NOT EXISTS idx_offers_status_created_at
ON offers (status, created_at DESC, id DESC);

-- offer lists by contractor/user
CREATE INDEX IF NOT EXISTS idx_offers_id_user_created_at
ON offers (id_user, created_at DESC, id DESC);

-- guarantee at most one accepted offer per request
CREATE UNIQUE INDEX IF NOT EXISTS ux_offers_one_accepted_per_request
ON offers (id_request)
WHERE status = 'accepted';

-- message history inside a chat
CREATE INDEX IF NOT EXISTS idx_messages_id_chat_created_at
ON messages (id_chat, created_at DESC, id DESC);

-- threaded replies lookup
CREATE INDEX IF NOT EXISTS idx_messages_reply_to_id
ON messages (reply_to_id)
WHERE reply_to_id IS NOT NULL;

-- active chat participants by chat
CREATE INDEX IF NOT EXISTS idx_chat_participants_active_chat
ON chat_participants (id_chat, id_user)
WHERE left_at IS NULL;

-- pending delivery receipts by user
CREATE INDEX IF NOT EXISTS idx_message_receipts_undelivered_user
ON message_receipts (id_user, id_message)
WHERE delivered_at IS NULL;

-- unread receipts by user
CREATE INDEX IF NOT EXISTS idx_message_receipts_unread_user
ON message_receipts (id_user, id_message)
WHERE read_at IS NULL;

-- files attached to a request
CREATE INDEX IF NOT EXISTS idx_request_files_id_request
ON request_files (id_request, id);

-- files attached to an offer
CREATE INDEX IF NOT EXISTS idx_offer_files_id_offer
ON offer_files (id_offer, id);

-- files attached to a message
CREATE INDEX IF NOT EXISTS idx_message_files_id_message
ON message_files (id_message, id);

-- status periods by user and recent range
CREATE INDEX IF NOT EXISTS idx_user_status_periods_id_user_started_at
ON user_status_periods (id_user, started_at DESC, ended_at DESC);

CREATE OR REPLACE VIEW v_request_economy AS
SELECT
  r.id AS request_id,
  r.id_user AS responsible_user_id,
  r.initial_amount,
  r.final_amount,
  r.id_offer,
  o.offer_amount,
  CASE
    WHEN r.final_amount = r.initial_amount THEN o.offer_amount - r.initial_amount
    WHEN r.final_amount = o.offer_amount THEN r.final_amount - o.offer_amount
    ELSE NULL
  END AS economy
FROM requests r
LEFT JOIN offers o
  ON o.id = r.id_offer
 AND o.id_request = r.id;

CREATE OR REPLACE VIEW v_request_economy_by_responsible AS
SELECT
  responsible_user_id,
  COUNT(*) AS request_count_with_economy,
  SUM(economy) AS total_economy,
  AVG(economy) AS avg_economy,
  MIN(economy) AS min_economy,
  MAX(economy) AS max_economy
FROM v_request_economy
WHERE economy IS NOT NULL
GROUP BY responsible_user_id;
