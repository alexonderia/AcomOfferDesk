import { useCallback, useEffect, useRef, useState } from 'react';
import * as api from '@shared/api/inboundMail';
import { getErrorMessage } from '@shared/lib/errors';
import { useSystemToasts } from '@shared/ui/toasts';

export const useInboundMail = () => {
  const { showSystemToast } = useSystemToasts();
  const [view, setView] = useState<api.InboundMailView>('pending');
  const [items, setItems] = useState<api.InboundMailSummary[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<api.InboundMailDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<api.InboundMailRequestOption[]>([]);
  const [selectedRequest, setSelectedRequest] = useState<api.InboundMailRequestOption | null>(null);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);
  const active = useRef(true);
  const mutationBusy = useRef(false);
  const listVersion = useRef(0);
  const listController = useRef<AbortController | null>(null);

  useEffect(() => { active.current = true; return () => { active.current = false; listController.current?.abort(); }; }, []);
  const load = useCallback(async (beforeId = 0) => {
    listController.current?.abort();
    const controller = new AbortController();
    listController.current = controller;
    const version = ++listVersion.current;
    setLoading(true); setError(null);
    try {
      const result = await api.listInboundMail(view, beforeId, controller.signal);
      if (!controller.signal.aborted && active.current && version === listVersion.current) {
        setItems(prev => beforeId ? [...prev, ...result.items.filter(item => !prev.some(old => old.id === item.id))] : result.items);
        setHasMore(result.has_more);
      }
    } catch (err) {
      if (!controller.signal.aborted && active.current) setError(getErrorMessage(err, 'Не удалось загрузить письма'));
    } finally {
      if (active.current && version === listVersion.current) setLoading(false);
    }
  }, [view]);
  useEffect(() => { setItems([]); setHasMore(false); void load(); return () => { listController.current?.abort(); }; }, [load]);
  useEffect(() => {
    setDetail(null); setDetailError(null); setAssignOpen(false);
    if (selectedId === null) return;
    const controller = new AbortController();
    setDetailLoading(true);
    api.getInboundMail(selectedId, controller.signal).then(result => {
      if (!controller.signal.aborted) setDetail(result);
    }).catch(err => {
      if (!controller.signal.aborted) setDetailError(getErrorMessage(err, 'Не удалось открыть письмо'));
    }).finally(() => { if (!controller.signal.aborted) setDetailLoading(false); });
    return () => controller.abort();
  }, [selectedId]);
  useEffect(() => {
    if (!assignOpen) return;
    const controller = new AbortController();
    setOptionsLoading(true); setAssignError(null);
    const timer = window.setTimeout(() => {
      api.getInboundMailRequests(query, controller.signal).then(result => {
        if (!controller.signal.aborted) setOptions(result.items);
      }).catch(err => {
        if (!controller.signal.aborted) setAssignError(getErrorMessage(err, 'Не удалось загрузить заявки'));
      }).finally(() => { if (!controller.signal.aborted) setOptionsLoading(false); });
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [assignOpen, query]);
  const mutate = async (kind: 'assign' | 'spam') => {
    if (!detail || mutationBusy.current || (kind === 'assign' && !selectedRequest)) return;
    mutationBusy.current = true; setPending(true); setAssignError(null); setDetailError(null);
    try {
      if (kind === 'assign') {
        await api.assignInboundMail(detail.id, selectedRequest!.request_id);
        if (active.current) showSystemToast({ severity: 'success', message: 'Письмо распределено и исключено из отстойника у всех администраторов' });
      } else {
        const result = await api.markInboundMailSpam(detail.id);
        if (active.current) showSystemToast({ severity: 'success', message: result.routing_status === 'spam' ? 'Все обязательные участники отметили письмо как спам'
          : 'Ваш голос сохранён. Остальные администраторы продолжают разбор письма' });
      }
      if (active.current) { setAssignOpen(false); setSelectedId(null); await load(); }
    } catch (err) {
      if (active.current) (kind === 'assign' ? setAssignError : setDetailError)(getErrorMessage(err, 'Не удалось обработать письмо'));
    } finally { mutationBusy.current = false; if (active.current) setPending(false); }
  };
  return { view, setView, items: [...items].sort((a, b) => Date.parse(b.received_at) - Date.parse(a.received_at) || b.id - a.id), loading, error, hasMore, reload: () => load(),
    loadMore: () => load(items.at(-1)?.id ?? 0), selectedId, detail, detailLoading, detailError,
    open: setSelectedId, close: () => { if (!mutationBusy.current) setSelectedId(null); },
    pending, assignOpen, query, setQuery, options, optionsLoading, selectedRequest, setSelectedRequest, assignError,
    showAssign: () => { setQuery(''); setOptions([]); setSelectedRequest(null); setAssignOpen(true); },
    closeAssign: () => { if (!mutationBusy.current) setAssignOpen(false); },
    assign: () => mutate('assign'), spam: () => mutate('spam') };
};
