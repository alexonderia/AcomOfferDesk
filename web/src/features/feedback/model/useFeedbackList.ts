import { useEffect, useState } from 'react';
import { getFeedbackDetails, getFeedbackPage, type FeedbackDetails, type FeedbackListItem } from '@shared/api/feedback/getFeedbackList';

export const useFeedbackList = () => {
  const [items, setItems] = useState<FeedbackListItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState({ search: '', author: '', sortBy: 'created_at', sortOrder: 'desc', page: 0, pageSize: 20 });
  const [total, setTotal] = useState(0);
  const [revision, setRevision] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [details, setDetails] = useState<FeedbackDetails | null>(null);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsRevision, setDetailsRevision] = useState(0);

  useEffect(() => {
    if (selectedId === null) return;
    let active = true;
    setDetails(null); setDetailsError(null); setDetailsLoading(true);
    void getFeedbackDetails(selectedId).then((item) => { if (active) setDetails(item); })
      .catch((error) => { if (active) setDetailsError(error instanceof Error ? error.message : 'Не удалось загрузить обратную связь'); })
      .finally(() => { if (active) setDetailsLoading(false); });
    return () => { active = false; };
  }, [selectedId, detailsRevision]);

  useEffect(() => {
    const reload = () => setRevision((n) => n + 1);
    window.addEventListener('focus', reload);
    window.addEventListener('feedback:created', reload);
    return () => { window.removeEventListener('focus', reload); window.removeEventListener('feedback:created', reload); };
  }, []);

  useEffect(() => {
    let isMounted = true;

    const load = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const list = await getFeedbackPage(query);
        if (isMounted) {
          setItems(list.items);
          setTotal(list.total);
        }
      } catch (loadError) {
        if (isMounted) {
          setError(loadError instanceof Error ? loadError.message : 'Не удалось загрузить обратную связь');
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    void load();

    return () => {
      isMounted = false;
    };
  }, [query, revision]);

  return { items, isLoading, error, query, setQuery, total, reload: () => setRevision((n) => n + 1),
    selectedId, details, detailsError, detailsLoading,
    openDetails: (item: FeedbackListItem) => { if (item.can_view_details) { setDetails(null); setDetailsError(null); setSelectedId(item.id); } },
    closeDetails: () => setSelectedId(null), retryDetails: () => setDetailsRevision((n) => n + 1),
  };
};
