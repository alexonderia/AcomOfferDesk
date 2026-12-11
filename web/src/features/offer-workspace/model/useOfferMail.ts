import { useCallback, useEffect, useRef, useState } from 'react';
import { assignOfferContractor, getContractorAssignmentOptions, getOfferEmail, listOfferEmails,
  type OfferEmailDetail, type OfferEmailSummary } from '@shared/api/offers/offerMail';
import type { RequestContractorItem } from '@shared/api/users/getRequestContractors';
import { getErrorMessage } from '@shared/lib/errors';

export const useOfferContractorAssignment = (offerId: number, onAssigned: (id: number) => Promise<void>) => {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<RequestContractorItem[]>([]);
  const [selected, setSelected] = useState<RequestContractorItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [optionsRevision, setOptionsRevision] = useState(0);
  const active = useRef(true);
  const submitting = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    getContractorAssignmentOptions(offerId, controller.signal).then(result => {
      if (!controller.signal.aborted) setOptions(result.data.items);
    }).catch(err => {
      if (!controller.signal.aborted) setError(getErrorMessage(err, 'Не удалось загрузить контрагентов'));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [offerId, optionsRevision]);
  const submit = async () => {
    if (!open || !selected || selected.can_select !== true || submitting.current) return;
    submitting.current = true;
    setPending(true);
    setError(null);
    try {
      const result = await assignOfferContractor(offerId, selected.user_id);
      if (active.current) {
        await onAssigned(result.offer_id);
        setOpen(false);
      }
    } catch (err) {
      if (active.current) setError(getErrorMessage(err, 'Не удалось указать контрагента'));
    } finally {
      submitting.current = false;
      if (active.current) setPending(false);
    }
  };
  return { open, options, selected, setSelected, loading, pending, error, submit,
    reloadOptions: () => setOptionsRevision(value => value + 1),
    show: () => { if (!loading && selected?.can_select === true) setOpen(true); }, close: () => { if (!submitting.current) setOpen(false); } };
};

export const useOfferEmails = (offerId: number, enabled: boolean, revision?: string | null) => {
  const [items, setItems] = useState<OfferEmailSummary[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [details, setDetails] = useState<Record<number, OfferEmailDetail>>({});
  const [detailError, setDetailError] = useState<Record<number, string>>({});
  const [detailLoading, setDetailLoading] = useState<number | null>(null);
  const controllers = useRef(new Set<AbortController>());
  const version = useRef(0);
  const listBusy = useRef(false);
  const load = useCallback(async (afterId: number, reset: boolean) => {
    if (!enabled || listBusy.current) return;
    listBusy.current = true;
    const generation = version.current;
    const controller = new AbortController();
    controllers.current.add(controller);
    setLoading(true);
    setError(null);
    try {
      const result = await listOfferEmails(offerId, afterId, controller.signal);
      if (!controller.signal.aborted && generation === version.current) {
        setItems(prev => reset ? result.items : [...prev, ...result.items.filter(item => !prev.some(old => old.id === item.id))]);
        setHasMore(result.has_more);
      }
    } catch (err) {
      if (!controller.signal.aborted && generation === version.current) setError(getErrorMessage(err, 'Не удалось загрузить письма'));
    } finally {
      controllers.current.delete(controller);
      if (generation === version.current) { listBusy.current = false; setLoading(false); }
    }
  }, [offerId, enabled]);
  useEffect(() => {
    version.current += 1;
    listBusy.current = false;
    setItems([]); setDetails({}); setExpandedId(null); setDetailError({}); setDetailLoading(null);
    void load(0, true);
    const owned = controllers.current;
    return () => { version.current += 1; for (const controller of owned) controller.abort(); owned.clear(); };
  }, [load, revision]);
  const toggle = async (id: number) => {
    if (expandedId === id) { setExpandedId(null); return; }
    setExpandedId(id); setDetailError(prev => ({ ...prev, [id]: '' }));
    if (details[id]) return;
    const generation = version.current;
    const controller = new AbortController();
    controllers.current.add(controller);
    setDetailLoading(id);
    try {
      const result = await getOfferEmail(offerId, id, controller.signal);
      if (!controller.signal.aborted && generation === version.current) setDetails(prev => ({ ...prev, [id]: result }));
    } catch (err) {
      if (!controller.signal.aborted && generation === version.current) setDetailError(prev => ({ ...prev, [id]: getErrorMessage(err, 'Не удалось загрузить письмо') }));
    } finally {
      controllers.current.delete(controller);
      if (generation === version.current) setDetailLoading(prev => prev === id ? null : prev);
    }
  };
  return { items, hasMore, loading, error, details, expandedId, toggle, detailLoading, detailError,
    loadMore: () => load(items.at(-1)?.id ?? 0, false), reload: () => load(0, true) };
};
