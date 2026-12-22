-- Keep existing global documents unassigned for explicit superadmin allocation.
ALTER TABLE normative_files ADD COLUMN unit_id BIGINT NULL
    REFERENCES units(id) ON DELETE RESTRICT;
CREATE INDEX normative_files_unit_id_idx ON normative_files(unit_id);

-- A catalog belongs to an active root when it is assigned. Deactivation keeps
-- historical documents intact; the service denies further access to that catalog.
CREATE FUNCTION enforce_normative_root_unit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.unit_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM units WHERE id = NEW.unit_id AND id_parent IS NULL AND is_active
    ) THEN
        RAISE EXCEPTION 'Normative catalog requires an active root unit';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER normative_root_unit_guard
    BEFORE INSERT OR UPDATE OF unit_id ON normative_files
    FOR EACH ROW EXECUTE FUNCTION enforce_normative_root_unit();
