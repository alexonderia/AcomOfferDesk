-- создание stats-строки при создании заявки
CREATE OR REPLACE FUNCTION trg_requests_create_stats()
RETURNS trigger AS $$
BEGIN
  INSERT INTO request_offer_stats(request_id)
  VALUES (NEW.id)
  ON CONFLICT (request_id) DO NOTHING;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS requests_create_status ON requests;
DROP TRIGGER IF EXISTS requests_create_stats ON requests;
CREATE TRIGGER requests_create_stats
AFTER INSERT ON requests
FOR EACH ROW
EXECUTE FUNCTION trg_requests_create_stats();

-- timestamps on users
CREATE OR REPLACE FUNCTION trg_users_timestamps()
RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := COALESCE(NEW.created_at, now());
    NEW.updated_at := COALESCE(NEW.updated_at, NEW.created_at);
  ELSE
    NEW.updated_at := now();
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS users_timestamps ON users;
CREATE TRIGGER users_timestamps
BEFORE INSERT OR UPDATE ON users
FOR EACH ROW
EXECUTE FUNCTION trg_users_timestamps();

-- timestamps on user_contact_channels
CREATE OR REPLACE FUNCTION trg_user_contact_channels_timestamps()
RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := COALESCE(NEW.created_at, now());
    NEW.updated_at := COALESCE(NEW.updated_at, NEW.created_at);
  ELSE
    NEW.updated_at := now();
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS user_contact_channels_timestamps ON user_contact_channels;
CREATE TRIGGER user_contact_channels_timestamps
BEFORE INSERT OR UPDATE ON user_contact_channels
FOR EACH ROW
EXECUTE FUNCTION trg_user_contact_channels_timestamps();

-- timestamps on user_notification_preferences
CREATE OR REPLACE FUNCTION trg_user_notification_preferences_timestamps()
RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := COALESCE(NEW.created_at, now());
    NEW.updated_at := COALESCE(NEW.updated_at, NEW.created_at);
  ELSE
    NEW.updated_at := now();
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS user_notification_preferences_timestamps ON user_notification_preferences;
CREATE TRIGGER user_notification_preferences_timestamps
BEFORE INSERT OR UPDATE ON user_notification_preferences
FOR EACH ROW
EXECUTE FUNCTION trg_user_notification_preferences_timestamps();

-- timestamps on insert + closed_at
CREATE OR REPLACE FUNCTION trg_requests_timestamps()
RETURNS trigger AS $$
DECLARE
  v_now TIMESTAMP := now();
  v_accepted_offer_id BIGINT;
  v_accepted_offer_count INT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := COALESCE(NEW.created_at, v_now);
    NEW.updated_at := COALESCE(NEW.updated_at, v_now);
  ELSE
    NEW.updated_at := v_now;
  END IF;

  IF TG_OP = 'UPDATE'
     AND OLD.status IS DISTINCT FROM NEW.status
     AND NEW.status IN ('closed', 'cancelled') THEN
    NEW.closed_at := COALESCE(NEW.closed_at, v_now);
  END IF;

  IF NEW.status = 'closed' THEN
    SELECT COUNT(*), MIN(id)
    INTO v_accepted_offer_count, v_accepted_offer_id
    FROM offers
    WHERE id_request = NEW.id
      AND status = 'accepted';

    IF v_accepted_offer_count > 1 THEN
      RAISE EXCEPTION 'Request % cannot be closed: found % accepted offers', NEW.id, v_accepted_offer_count;
    ELSIF v_accepted_offer_count = 1 THEN
      NEW.id_offer := v_accepted_offer_id;
    ELSE
      NEW.id_offer := NULL;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE'
     AND OLD.status IS DISTINCT FROM NEW.status
     AND OLD.status IN ('closed', 'cancelled')
     AND NEW.status IN ('open', 'review') THEN
    NEW.closed_at := NULL;
    NEW.id_offer := NULL;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS requests_timestamps ON requests;
CREATE TRIGGER requests_timestamps
BEFORE INSERT OR UPDATE ON requests
FOR EACH ROW
EXECUTE FUNCTION trg_requests_timestamps();

-- timestamps on offers
CREATE OR REPLACE FUNCTION trg_offers_timestamps()
RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := COALESCE(NEW.created_at, now());
    NEW.updated_at := COALESCE(NEW.updated_at, now());
    RETURN NEW;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS offers_timestamps ON offers;
CREATE TRIGGER offers_timestamps
BEFORE INSERT OR UPDATE ON offers
FOR EACH ROW
EXECUTE FUNCTION trg_offers_timestamps();

-- статистика при создании нового offer
CREATE OR REPLACE FUNCTION trg_offers_stats_on_insert()
RETURNS trigger AS $$
BEGIN
  IF NEW.status <> 'submitted' THEN
    RAISE EXCEPTION 'New offer must have status submitted';
  END IF;

  INSERT INTO request_offer_stats(request_id)
  VALUES (NEW.id_request)
  ON CONFLICT (request_id) DO NOTHING;

  UPDATE request_offer_stats
  SET count_submitted = count_submitted + 1,
      updated_at = now()
  WHERE request_id = NEW.id_request;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS offers_status_on_insert ON offers;
DROP TRIGGER IF EXISTS offers_stats_on_insert ON offers;
CREATE TRIGGER offers_stats_on_insert
BEFORE INSERT ON offers
FOR EACH ROW
EXECUTE FUNCTION trg_offers_stats_on_insert();

-- статистика при смене статуса offer
CREATE OR REPLACE FUNCTION trg_offers_stats_on_status_update()
RETURNS trigger AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status = 'submitted' AND NEW.status = 'accepted' THEN
      UPDATE request_offer_stats
      SET count_submitted = GREATEST(count_submitted - 1, 0),
          count_accepted_total = count_accepted_total + 1,
          updated_at = now()
      WHERE request_id = NEW.id_request;
      RETURN NEW;
    END IF;

    IF OLD.status = 'submitted' AND NEW.status = 'rejected' THEN
      UPDATE request_offer_stats
      SET count_submitted = GREATEST(count_submitted - 1, 0),
          count_rejected_total = count_rejected_total + 1,
          updated_at = now()
      WHERE request_id = NEW.id_request;
      RETURN NEW;
    END IF;

    IF OLD.status = 'submitted' AND NEW.status = 'deleted' THEN
      UPDATE request_offer_stats
      SET count_submitted = GREATEST(count_submitted - 1, 0),
          updated_at = now()
      WHERE request_id = NEW.id_request;
      RETURN NEW;
    END IF;

    IF OLD.status = 'accepted' AND NEW.status = 'deleted' THEN
      UPDATE request_offer_stats
      SET count_deleted_alert = count_deleted_alert + 1,
          updated_at = now()
      WHERE request_id = NEW.id_request;
      RETURN NEW;
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS offers_status_on_update ON offers;
DROP TRIGGER IF EXISTS offers_stats_on_status_update ON offers;
CREATE TRIGGER offers_stats_on_status_update
AFTER UPDATE OF status ON offers
FOR EACH ROW
EXECUTE FUNCTION trg_offers_stats_on_status_update();

-- если один offer принят, остальные автоматически отклоняются
CREATE OR REPLACE FUNCTION trg_offers_accept_reject_others()
RETURNS trigger AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status
     AND NEW.status = 'accepted' THEN
    UPDATE offers
    SET status = 'rejected'
    WHERE id_request = NEW.id_request
      AND id <> NEW.id
      AND status = 'submitted';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS offers_accept_reject_others ON offers;
CREATE TRIGGER offers_accept_reject_others
AFTER UPDATE OF status ON offers
FOR EACH ROW
EXECUTE FUNCTION trg_offers_accept_reject_others();

-- синхронизация участников чата:
-- контрагент оффера, ответственный по заявке и его иерархия вверх до ведущего экономиста включительно
CREATE OR REPLACE FUNCTION sync_chat_participants(
  p_chat_id BIGINT,
  p_request_id BIGINT,
  p_contractor_user_id TEXT,
  p_joined_at TIMESTAMP
)
RETURNS void AS $$
DECLARE
  v_responsible_user_id TEXT;
  v_responsible_role_id SMALLINT;
BEGIN
  SELECT r.id_user
  INTO v_responsible_user_id
  FROM requests r
  WHERE r.id = p_request_id;

  SELECT u.id_role
  INTO v_responsible_role_id
  FROM users u
  WHERE u.id = v_responsible_user_id;

  WITH RECURSIVE management_chain AS (
    SELECT
      u.id,
      u.id_parent,
      u.id_role,
      0 AS depth
    FROM users u
    WHERE u.id = v_responsible_user_id
      AND v_responsible_role_id IS DISTINCT FROM 7

    UNION ALL

    SELECT
      parent.id,
      parent.id_parent,
      parent.id_role,
      child.depth + 1
    FROM management_chain child
    JOIN users parent
      ON parent.id = child.id_parent
    WHERE child.id_role <> 5
  ),
  desired_participants AS (
    SELECT
      p_contractor_user_id AS id_user,
      FALSE AS is_muted
    WHERE p_contractor_user_id IS NOT NULL

    UNION

    SELECT
      mc.id AS id_user,
      CASE
        WHEN mc.depth = 0 THEN FALSE
        ELSE TRUE
      END AS is_muted
    FROM management_chain mc
  )
  INSERT INTO chat_participants (
    id_chat,
    id_user,
    joined_at,
    left_at,
    last_read_at,
    is_muted,
    is_archived
  )
  SELECT
    p_chat_id,
    dp.id_user,
    p_joined_at,
    NULL,
    p_joined_at,
    dp.is_muted,
    FALSE
  FROM desired_participants dp
  ON CONFLICT (id_chat, id_user) DO UPDATE
  SET is_muted = EXCLUDED.is_muted,
      left_at = NULL;

  WITH RECURSIVE management_chain AS (
    SELECT
      u.id,
      u.id_parent,
      u.id_role,
      0 AS depth
    FROM users u
    WHERE u.id = v_responsible_user_id
      AND v_responsible_role_id IS DISTINCT FROM 7

    UNION ALL

    SELECT
      parent.id,
      parent.id_parent,
      parent.id_role,
      child.depth + 1
    FROM management_chain child
    JOIN users parent
      ON parent.id = child.id_parent
    WHERE child.id_role <> 5
  ),
  desired_participants AS (
    SELECT p_contractor_user_id AS id_user
    WHERE p_contractor_user_id IS NOT NULL

    UNION

    SELECT mc.id AS id_user
    FROM management_chain mc
  )
  UPDATE chat_participants cp
  SET left_at = now()
  WHERE cp.id_chat = p_chat_id
    AND cp.left_at IS NULL
    AND NOT EXISTS (
      SELECT 1
      FROM desired_participants dp
      WHERE dp.id_user = cp.id_user
    );
END;
$$ LANGUAGE plpgsql;

-- создание chat и участников при создании offer
CREATE OR REPLACE FUNCTION trg_offer_create_chat()
RETURNS trigger AS $$
DECLARE
  v_joined_at TIMESTAMP;
BEGIN
  v_joined_at := COALESCE(NEW.created_at, now());

  INSERT INTO chats (id, last_message_id, last_message_at)
  VALUES (NEW.id, NULL, v_joined_at)
  ON CONFLICT (id) DO NOTHING;

  PERFORM sync_chat_participants(
    NEW.id,
    NEW.id_request,
    NEW.id_user,
    v_joined_at
  );

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS offer_create_chat ON offers;
CREATE TRIGGER offer_create_chat
AFTER INSERT ON offers
FOR EACH ROW
EXECUTE FUNCTION trg_offer_create_chat();

-- при смене ответственного по заявке пересчитать участников всех чатов по этой заявке
CREATE OR REPLACE FUNCTION trg_requests_sync_chat_participants()
RETURNS trigger AS $$
DECLARE
  v_synced_at TIMESTAMP;
  rec RECORD;
BEGIN
  IF OLD.id_user IS NOT DISTINCT FROM NEW.id_user THEN
    RETURN NEW;
  END IF;

  v_synced_at := now();

  FOR rec IN
    SELECT
      o.id AS chat_id,
      o.id_request,
      o.id_user AS contractor_user_id
    FROM offers o
    WHERE o.id_request = NEW.id
  LOOP
    PERFORM sync_chat_participants(
      rec.chat_id,
      rec.id_request,
      rec.contractor_user_id,
      v_synced_at
    );
  END LOOP;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS requests_sync_chat_participants ON requests;
CREATE TRIGGER requests_sync_chat_participants
AFTER UPDATE OF id_user ON requests
FOR EACH ROW
EXECUTE FUNCTION trg_requests_sync_chat_participants();

-- timestamps on messages
CREATE OR REPLACE FUNCTION trg_messages_set_created_at()
RETURNS trigger AS $$
BEGIN
  NEW.created_at := COALESCE(NEW.created_at, now());
  NEW.updated_at := COALESCE(NEW.updated_at, NEW.created_at);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS messages_set_created_at ON messages;
CREATE TRIGGER messages_set_created_at
BEFORE INSERT ON messages
FOR EACH ROW
EXECUTE FUNCTION trg_messages_set_created_at();

-- обновление updated_at при изменении содержимого
CREATE OR REPLACE FUNCTION trg_messages_touch_updated_at_on_change()
RETURNS trigger AS $$
BEGIN
  IF NEW.text IS DISTINCT FROM OLD.text
     OR NEW.type IS DISTINCT FROM OLD.type
     OR NEW.reply_to_id IS DISTINCT FROM OLD.reply_to_id THEN
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS messages_touch_updated_at_on_text ON messages;
DROP TRIGGER IF EXISTS messages_touch_updated_at_on_change ON messages;
CREATE TRIGGER messages_touch_updated_at_on_change
BEFORE UPDATE OF text, type, reply_to_id ON messages
FOR EACH ROW
EXECUTE FUNCTION trg_messages_touch_updated_at_on_change();

-- при новом сообщении обновить последнее сообщение в чате
CREATE OR REPLACE FUNCTION trg_messages_set_last_in_chat()
RETURNS trigger AS $$
BEGIN
  UPDATE chats
  SET last_message_id = NEW.id,
      last_message_at = NEW.created_at
  WHERE id = NEW.id_chat;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS messages_set_last_in_chat ON messages;
CREATE TRIGGER messages_set_last_in_chat
AFTER INSERT ON messages
FOR EACH ROW
EXECUTE FUNCTION trg_messages_set_last_in_chat();
