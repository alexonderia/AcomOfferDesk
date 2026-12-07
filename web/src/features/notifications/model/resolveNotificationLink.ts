const API_PREFIX = '/api/';

const normalizeNotificationPath = (path: string, notificationType?: string): string =>
  notificationType === 'contractor.unit_binding_changed' && path === '/admin/hierarchy'
    ? '/contractors'
    : path;

export const resolveNotificationLink = (linkUrl: string | null, notificationType?: string): string | null => {
  if (!linkUrl) {
    return null;
  }

  try {
    if (linkUrl.startsWith('/')) {
      return linkUrl.startsWith(API_PREFIX) ? null : normalizeNotificationPath(linkUrl, notificationType);
    }

    const parsed = new URL(linkUrl, window.location.origin);
    if (parsed.origin !== window.location.origin) {
      return null;
    }
    if (parsed.pathname.startsWith(API_PREFIX)) {
      return null;
    }

    return normalizeNotificationPath(`${parsed.pathname}${parsed.search}${parsed.hash}`, notificationType);
  } catch {
    return null;
  }
};
