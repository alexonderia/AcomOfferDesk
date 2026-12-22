-- Contractor records now belong solely to the Acom directory.
UPDATE roles SET is_active = FALSE WHERE name = 'contractor';
UPDATE accounts SET auth_status = 'disabled'
WHERE role_id IN (SELECT id FROM roles WHERE name = 'contractor');
UPDATE auth_sessions SET revoked_at = now()
WHERE revoked_at IS NULL AND account_id IN (
    SELECT a.id FROM accounts a JOIN roles r ON r.id = a.role_id WHERE r.name = 'contractor'
);
DELETE FROM authorization_codes WHERE account_id IN (
    SELECT a.id FROM accounts a JOIN roles r ON r.id = a.role_id WHERE r.name = 'contractor'
);
DELETE FROM auth_action_tokens WHERE account_id IN (
    SELECT a.id FROM accounts a JOIN roles r ON r.id = a.role_id WHERE r.name = 'contractor'
);
DELETE FROM role_permissions WHERE role_id IN (SELECT id FROM roles WHERE name = 'contractor');
DELETE FROM permissions WHERE name LIKE 'chat.%' OR name LIKE 'department.chats.%'
    OR name IN ('requests.open.read', 'requests.offered.read', 'requests.contractor_view.read', 'offers.create', 'offers.files.upload', 'offers.files.delete', 'users.registration.invite', 'company_contacts.manage_own');
