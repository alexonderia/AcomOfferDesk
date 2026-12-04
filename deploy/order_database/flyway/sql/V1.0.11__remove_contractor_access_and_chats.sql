-- Deploy with application workers stopped. Export chat history/objects beforehand
-- if it must remain recoverable. This migration does not delete MinIO objects.
CREATE TABLE inbound_offer_emails (
    message_id TEXT PRIMARY KEY,
    offer_id BIGINT NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
    sender_email TEXT NOT NULL,
    body TEXT NOT NULL,
    received_at TIMESTAMP NOT NULL DEFAULT LOCALTIMESTAMP
);

-- Preserve email import deduplication and source text independently of chats.
INSERT INTO inbound_offer_emails (message_id, offer_id, sender_email, body, received_at)
SELECT DISTINCT ON (substring(m.text from '^\[email_message_id:([^]]+)\]'))
    substring(m.text from '^\[email_message_id:([^]]+)\]'), c.id,
    coalesce(nullif(cc.mail, '-'), nullif(p.mail, '-'), ''),
    regexp_replace(m.text, '^\[email_message_id:[^]]+\]\s*', ''), m.created_at
FROM messages m JOIN chats c ON c.id = m.id_chat
LEFT JOIN profiles p ON p.id = m.id_user
LEFT JOIN company_contacts cc ON cc.id = m.id_user
WHERE m.text ~ '^\[email_message_id:[^]]+\]'
ORDER BY substring(m.text from '^\[email_message_id:([^]]+)\]'), m.created_at, m.id;

-- Preserve former message attachments as offer evidence before dropping links.
INSERT INTO offer_files (id, id_offer)
SELECT mf.id, m.id_chat FROM message_files mf JOIN messages m ON m.id = mf.id_message
ON CONFLICT DO NOTHING;

DROP TRIGGER IF EXISTS offer_create_chat ON offers;
DROP TRIGGER IF EXISTS requests_sync_chat_participants ON requests;
DROP FUNCTION IF EXISTS trg_offer_create_chat();
DROP FUNCTION IF EXISTS trg_requests_sync_chat_participants();
DROP FUNCTION IF EXISTS sync_chat_participants(BIGINT, TEXT, TEXT, TIMESTAMP);
ALTER TABLE chats DROP CONSTRAINT IF EXISTS fk_chats_last_message;
-- Break the circular last-message reference without CASCADE on unrelated objects.
DO $$ DECLARE item RECORD; BEGIN
    FOR item IN SELECT conname FROM pg_constraint
        WHERE conrelid = 'chats'::regclass AND confrelid = 'messages'::regclass
    LOOP EXECUTE format('ALTER TABLE chats DROP CONSTRAINT %I', item.conname); END LOOP;
END $$;
DROP TABLE message_files;
DROP TABLE message_receipts;
DROP TABLE chat_participants;
DROP TABLE messages;
DROP TABLE chats;
DROP FUNCTION IF EXISTS trg_messages_set_created_at();
DROP FUNCTION IF EXISTS trg_messages_touch_updated_at_on_change();
DROP FUNCTION IF EXISTS trg_messages_set_last_in_chat();

-- A company remains a business record, but never a runtime identity.
UPDATE user_auth_accounts SET is_active = FALSE
WHERE provider = 'iam' AND id_user IN (SELECT id FROM users WHERE id_role = 3);
DELETE FROM user_notification_preferences WHERE notification_type = 'chat';
ALTER TABLE user_notification_preferences DROP CONSTRAINT IF EXISTS user_notification_preferences_type_chk;
ALTER TABLE user_notification_preferences DROP CONSTRAINT IF EXISTS user_notification_preferences_notification_type_check;
ALTER TABLE user_notification_preferences ADD CONSTRAINT user_notification_preferences_type_chk
    CHECK (notification_type IN ('request', 'offer', 'system'));
DELETE FROM user_notifications WHERE type = 'message.created';

DELETE FROM notification_outbox WHERE payload->>'event_type' = 'message.created';
