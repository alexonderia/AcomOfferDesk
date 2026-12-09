import { useEffect, useMemo, useRef, useState } from 'react';
import { getUserAccess, updateUserAccess, type UserAccess } from '@shared/api/users/userAccess';
import { useSystemToasts } from '@shared/ui/toasts';

export const useUserAccess = (userId: string) => {
  const { showSystemToast } = useSystemToasts();
  const [state, setState] = useState<UserAccess | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const epoch = useRef(0);

  useEffect(() => {
    const current = ++epoch.current;
    setLoading(true);
    setSaving(false);
    setState(null);
    setSelected(new Set());
    setError(null);
    void getUserAccess(userId).then((result) => {
      if (epoch.current !== current) return;
      setState(result);
      setSelected(new Set(result.accesses.filter((item) => item.grantedIndividually).map((item) => item.code)));
    }).catch((reason: unknown) => {
      if (epoch.current === current) setError(reason instanceof Error ? reason.message : 'Не удалось загрузить доступы');
    }).finally(() => {
      if (epoch.current === current) setLoading(false);
    });
    return () => { epoch.current += 1; };
  }, [userId, revision]);

  const changes = useMemo(() => {
    const initial = new Set(state?.accesses.filter((item) => item.grantedIndividually).map((item) => item.code));
    return {
      added: [...selected].filter((code) => !initial.has(code)).length,
      removed: [...initial].filter((code) => !selected.has(code)).length,
    };
  }, [selected, state]);

  const toggle = (codes: string[], checked: boolean) => {
    if (!state?.canManage || saving) return;
    setSelected((previous) => {
      const next = new Set(previous);
      for (const code of codes) {
        const item = state.accesses.find((candidate) => candidate.code === code);
        if (!item) continue;
        // Bulk assignment must not copy role permissions into individual grants.
        if (checked && !item.grantedViaRole) next.add(code);
        else if (!checked) next.delete(code);
      }
      return next;
    });
  };

  const save = async () => {
    if (!state?.canManage || saving || !(changes.added + changes.removed)) return;
    const current = epoch.current;
    setSaving(true);
    setError(null);
    try {
      const result = await updateUserAccess(userId, [...selected].sort());
      if (epoch.current !== current) return;
      setState(result);
      setSelected(new Set(result.accesses.filter((item) => item.grantedIndividually).map((item) => item.code)));
      showSystemToast({ severity: 'success', message: 'Индивидуальные доступы сохранены.' });
    } catch (reason) {
      if (epoch.current === current) setError(reason instanceof Error ? reason.message : 'Не удалось сохранить доступы');
    } finally {
      if (epoch.current === current) setSaving(false);
    }
  };

  const reset = () => setSelected(new Set(state?.accesses.filter((item) => item.grantedIndividually).map((item) => item.code)));
  return { state, selected, loading, saving, error, changes, toggle, save, reset, retry: () => setRevision((value) => value + 1) };
};

export type UserAccessModel = ReturnType<typeof useUserAccess>;
