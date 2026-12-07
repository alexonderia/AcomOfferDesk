import { useEffect, useState } from 'react';
import { getContractor, type ContractorProfile } from '@shared/api/contractors/getContractor';

export const useContractorProfile = (contractorId: string) => {
  const [profile, setProfile] = useState<ContractorProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setProfile(null);
    setError(null);
    void getContractor(contractorId, signal)
      .then((data) => { if (!signal.aborted) setProfile(data); })
      .catch(() => {
        if (!signal.aborted) setError('Не удалось загрузить карточку контрагента. Повторите попытку.');
      });
    return () => controller.abort();
  }, [contractorId, attempt]);

  return { profile, error, retry: () => setAttempt((value) => value + 1) };
};
