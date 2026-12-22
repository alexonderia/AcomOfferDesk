import { useEffect, useRef, useState } from 'react';
import type { RequestEmailOptions, RequestEmailPreview, RequestEmailReviewLoader } from '@shared/api/requests/previewRequestEmails';
import type { AdditionalEmailsFieldHandle } from '@shared/components/AdditionalEmailsField';
import { readReviewEditor, writeReviewEditor } from '@shared/lib/requestEmailReviewStorage';

type ActivePanel = { email: string; kind: 'recipient' | 'message' } | null;
type EditorDraft = {
  preview: RequestEmailPreview; emails: string[]; options: RequestEmailOptions; knownEmails: string[];
  selectedEmail: string; activePanel: ActivePanel; dirty: boolean; pendingInput: string;
};

const readDraft = (key?: string): EditorDraft | null => {
  const saved = readReviewEditor<EditorDraft>(key);
  const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');
  if (!saved || !strings(saved.emails) || !strings(saved.knownEmails) || !strings(saved.options?.excluded_emails)
    || !Array.isArray(saved.options?.overrides) || !saved.options.overrides.every(item => item && typeof item.to_email === 'string' && typeof item.subject === 'string' && typeof item.body_text === 'string')
    || !Array.isArray(saved.preview?.messages) || !strings(saved.preview.warnings)
    || !saved.preview.messages.every(item => item && typeof item.to_email === 'string' && typeof item.subject === 'string' && typeof item.body_text === 'string' && typeof item.html_content === 'string' && Array.isArray(item.attachments))
    || typeof saved.selectedEmail !== 'string' || typeof saved.pendingInput !== 'string' || typeof saved.dirty !== 'boolean'
    || (saved.activePanel !== null && (!saved.activePanel || typeof saved.activePanel.email !== 'string' || !['recipient', 'message'].includes(saved.activePanel.kind)))) return null;
  return saved;
};

export const useRequestEmailEditor = (initial: RequestEmailPreview, initialEmails: string[], load: RequestEmailReviewLoader,
  persistence?: { key?: string; requireFreshPreview?: boolean }) => {
  const [saved] = useState(() => readDraft(persistence?.key));
  const [preview, setPreview] = useState(saved?.preview ?? initial);
  const [emails, setEmails] = useState(saved?.emails ?? initialEmails);
  const [options, setOptions] = useState<RequestEmailOptions>(saved?.options ?? { excluded_emails: [], overrides: [] });
  const [knownEmails, setKnownEmails] = useState(saved?.knownEmails ?? initial.messages.map(item => item.to_email));
  const [selectedEmail, setSelectedEmail] = useState(saved?.selectedEmail ?? initial.messages[0]?.to_email ?? '');
  const [activePanel, setActivePanel] = useState<ActivePanel>(saved?.activePanel ?? null);
  const [dirty, setDirty] = useState(Boolean(saved?.dirty || persistence?.requireFreshPreview));
  const [pendingInput, setPendingInput] = useState(saved?.pendingInput ?? '');
  const [storageWarning, setStorageWarning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const emailsFieldRef = useRef<AdditionalEmailsFieldHandle | null>(null);
  useEffect(() => () => controllerRef.current?.abort(), []);
  const editorKey = persistence?.key;
  useEffect(() => {
    if (editorKey) setStorageWarning(!writeReviewEditor(editorKey, {
      preview, emails, options, knownEmails, selectedEmail, activePanel, dirty, pendingInput,
    } satisfies EditorDraft));
  }, [editorKey, preview, emails, options, knownEmails, selectedEmail, activePanel, dirty, pendingInput]);

  const message = preview.messages.find(item => item.to_email === selectedEmail) ?? preview.messages[0];
  const edit = options.overrides.find(item => item.to_email === message?.to_email);
  const invalid = options.overrides.some(item => !item.subject.trim() || /[\r\n]/.test(item.subject) || !item.body_text.trim());
  const changeEmails = (next: string[]) => { setEmails(next); setDirty(true); };
  const toggleEmail = (email: string) => {
    setActivePanel(current => current?.email === email ? null : current);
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
  const togglePanel = (email: string, kind: 'recipient' | 'message') => {
    setSelectedEmail(email);
    setActivePanel(current => current?.email === email && current.kind === kind ? null : { email, kind });
  };
  return { preview, emails, options, knownEmails, selectedEmail: message?.to_email ?? '', setSelectedEmail, message, edit, activePanel, togglePanel,
    dirty, error, loading, invalid, emailsFieldRef, changeEmails, toggleEmail, changeMessage, refresh, confirm,
    pendingInput, setPendingInput, storageWarning };
};
