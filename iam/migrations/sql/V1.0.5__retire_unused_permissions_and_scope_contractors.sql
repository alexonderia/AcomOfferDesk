-- Obsolete no-op grants are intentionally not converted into stronger grants.
DELETE FROM permissions WHERE name IN (
    'users.manager.update', 'profile.manage_any',
    'department.files.read', 'department.files.upload', 'department.files.delete'
);

-- This permission now bypasses contractor unit scope. Only superadmin inherits it.
-- Existing individual grants remain intentional assignments.
DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE name = 'company_contacts.manage_any')
  AND role_id IN (SELECT id FROM roles WHERE name <> 'superadmin');

-- Refresh must issue the revised role set; already issued access JWTs remain valid
-- until expiry. Wait at least the configured maximum access lifetime before
-- activating the new global contractor behavior in Acom.
UPDATE auth_sessions SET revoked_at = now(), revoke_reason = 'permission_scope_changed'
WHERE revoked_at IS NULL AND account_id IN (
    SELECT a.id FROM accounts a JOIN roles r ON r.id = a.role_id
    WHERE r.name IN ('admin', 'lead_economist')
);
