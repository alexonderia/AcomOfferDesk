import { useEffect, useState } from 'react';
import { getContractor, type ContractorProfile } from '@shared/api/contractors/getContractor';

export const useRequestEmailRecipient = (recipientId: string | null, canView: boolean) => {
  const [profile, setProfile] = useState<ContractorProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!canView || !recipientId) return;
    const controller = new AbortController();
    setLoading(true);
    setProfile(null);
    setError(null);
    void getContractor(recipientId, controller.signal)
      .then(value => { if (!controller.signal.aborted) setProfile(value); })
      .catch(() => { if (!controller.signal.aborted) setError('Не удалось загрузить информацию о получателе. Повторите попытку.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [recipientId, canView, revision]);

  return { profile, error, loading,
    retry: () => setRevision(value => value + 1) };
};
