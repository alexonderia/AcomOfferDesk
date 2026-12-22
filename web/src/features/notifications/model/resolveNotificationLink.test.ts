import { describe, expect, it } from 'vitest';
import { resolveNotificationLink } from './resolveNotificationLink';

describe('notification navigation', () => {
  it.each(['/admin/hierarchy', `${window.location.origin}/admin/hierarchy`, '/contractors'])(
    'opens the contractor list for new and saved binding notifications: %s', link => {
      expect(resolveNotificationLink(link, 'contractor.unit_binding_changed')).toBe('/contractors');
    },
  );

  it('preserves unrelated notification links', () => {
    expect(resolveNotificationLink('/admin/hierarchy', 'system.warning')).toBe('/admin/hierarchy');
    expect(resolveNotificationLink('/requests/17?tab=offers', 'offer.created')).toBe('/requests/17?tab=offers');
  });

  it.each([null, '/api/v1/contractors', 'https://external.example/admin/hierarchy'])(
    'keeps forbidden or missing destinations blocked: %s', link => {
      expect(resolveNotificationLink(link, 'contractor.unit_binding_changed')).toBeNull();
    },
  );
});
