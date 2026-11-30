import { useEffect, useRef, useState } from 'react';
import type { RequestEmailOptions, RequestEmailPreview, RequestEmailReviewLoader } from '@shared/api/requests/previewRequestEmails';
import type { AdditionalEmailsFieldHandle } from '@shared/components/AdditionalEmailsField';

export const useRequestEmailEditor = (initial: RequestEmailPreview, initialEmails: string[], load: RequestEmailReviewLoader) => {
  const [preview, setPreview] = useState(initial);
  const [emails, setEmails] = useState(initialEmails);
  const [options, setOptions] = useState<RequestEmailOptions>({ excluded_emails: [], overrides: [] });
  const [knownEmails, setKnownEmails] = useState(initial.messages.map(item => item.to_email));
  const [selectedEmail, setSelectedEmail] = useState(initial.messages[0]?.to_email ?? '');
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const emailsFieldRef = useRef<AdditionalEmailsFieldHandle | null>(null);
  useEffect(() => () => controllerRef.current?.abort(), []);

  const message = preview.messages.find(item => item.to_email === selectedEmail) ?? preview.messages[0];
  const edit = options.overrides.find(item => item.to_email === message?.to_email);
  const invalid = options.overrides.some(item => !item.subject.trim() || /[\r\n]/.test(item.subject) || !item.body_text.trim());
  const changeEmails = (next: string[]) => { setEmails(next); setDirty(true); };
  const toggleEmail = (email: string) => {
    setOptions(current => ({ ...current, excluded_emails: current.excluded_emails.includes(email)
      ? current.excluded_emails.filter(item => item !== email) : [...current.excluded_emails, email] }));
    setDirty(true);
  };
  const changeMessage = (value: { subject?: string; body_text?: string }) => {
    if (!message) return;
    setOptions(current => ({ ...current, overrides: [
      ...current.overrides.filter(item => item.to_email !== message.to_email),
      { to_email: message.to_email, subject: message.subject, body_text: message.body_text,
        ...current.overrides.find(item => item.to_email === message.to_email), ...value },
    ] }));
    setDirty(true);
  };
  const refresh = async () => {
    if (controllerRef.current || invalid) return;
    const committed = emailsFieldRef.current?.commitPendingInput();
    if (committed === null) return;
    const nextEmails = committed ?? emails;
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError(null);
    try {
      const result = await load(nextEmails, options, controller.signal);
      if (controller.signal.aborted) return;
      setPreview(result);
      setKnownEmails(current => [...new Set([...current.filter(email => options.excluded_emails.includes(email)), ...result.messages.map(item => item.to_email)])]);
      setSelectedEmail(current => result.messages.some(item => item.to_email === current) ? current : result.messages[0]?.to_email ?? '');
      setDirty(false);
    } catch (error) {
      if (!controller.signal.aborted) {
        setDirty(true);
        setError(error instanceof Error ? error.message : 'Не удалось обновить предпросмотр');
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  };
  const confirm = async (send: (emails: string[], options: RequestEmailOptions) => Promise<void>) => {
    const committed = emailsFieldRef.current?.commitPendingInput();
    if (committed === null || dirty || loading || invalid) return;
    if (committed && (committed.length !== emails.length || committed.some((email, index) => email !== emails[index]))) {
      setError('Обновите предпросмотр после добавления адресов.');
      return;
    }
    await send(emails, options);
  };
  return { preview, emails, options, knownEmails, selectedEmail: message?.to_email ?? '', setSelectedEmail, message, edit,
    dirty, error, loading, invalid, emailsFieldRef, changeEmails, toggleEmail, changeMessage, refresh, confirm };
};
