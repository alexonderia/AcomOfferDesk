import { useCallback, useEffect, useRef, useState } from 'react';
import type { RequestEmailPreview } from '@shared/api/requests/previewRequestEmails';
import {
  activateStoredReview, createReviewPersistence, discardStoredReview, readReviewPointer, readStoredReview,
  reviewPointerKey, writeStoredReview, type ReviewPersistence,
} from '@shared/lib/requestEmailReviewStorage';

type Review<T> = {
  snapshot: T; preview: RequestEmailPreview; fontStyles: string; persistence?: ReviewPersistence; restored?: boolean;
};
type PersistenceOptions<T> = { userId?: string; scope: string; restoreSnapshot?: (snapshot: T, signal: AbortSignal) => Promise<T> };
const STORAGE_WARNING = 'Не удалось сохранить проверку в браузере. При обновлении страницы данные могут быть потеряны.';

export const useRequestEmailReview = <T,>(scopeKey?: string | number, persistenceOptions?: PersistenceOptions<T>) => {
  const [review, setReview] = useState<Review<T> | null>(null);
  const [isLoadingReview, setIsLoadingReview] = useState(false);
  const [persistenceWarning, setPersistenceWarning] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoreRevision, setRestoreRevision] = useState(0);
  const controllerRef = useRef<AbortController | null>(null);
  const reviewRef = useRef<Review<T> | null>(null);
  const optionsRef = useRef(persistenceOptions);
  optionsRef.current = persistenceOptions;
  const userId = persistenceOptions?.userId;
  const pointerKey = userId && persistenceOptions ? reviewPointerKey(userId, persistenceOptions.scope) : undefined;

  useEffect(() => {
    setReview(null); reviewRef.current = null;
    setIsLoadingReview(false); setRestoreError(null); setPersistenceWarning(null);
    const controller = new AbortController();
    if (pointerKey && userId) controllerRef.current = controller;
    const restore = async () => {
      if (!pointerKey || !userId) return;
      try {
        const persistence = readReviewPointer(pointerKey);
        if (!persistence) return;
        setIsLoadingReview(true);
        const [stored, { documentFontStyles }] = await Promise.all([
          readStoredReview<T>(persistence, userId), import('@shared/theme/documentFonts'),
        ]);
        if (controller.signal.aborted) return;
        if (!stored) { discardStoredReview(persistence); return; }
        const restored: Review<T> = { ...stored, fontStyles: documentFontStyles, persistence, restored: true };
        reviewRef.current = restored; setReview(restored);
        try {
          const snapshot = (await optionsRef.current?.restoreSnapshot?.(stored.snapshot, controller.signal)) ?? stored.snapshot;
          if (!controller.signal.aborted) {
            const next = { ...restored, snapshot };
            reviewRef.current = next; setReview(next);
            if (snapshot !== stored.snapshot) {
              try {
                await writeStoredReview(persistence, { ...stored, snapshot });
              } catch {
                if (!controller.signal.aborted) setPersistenceWarning(STORAGE_WARNING);
              }
            }
          }
        } catch {
          if (!controller.signal.aborted) setRestoreError('Не удалось обновить спецификацию восстановленной заявки. Повторите восстановление или закройте проверку и подготовьте её заново.');
        }
      } catch {
        if (!controller.signal.aborted) setPersistenceWarning(STORAGE_WARNING);
      }
    };
    void restore().finally(() => {
      if (!controller.signal.aborted) setIsLoadingReview(false);
      if (controllerRef.current === controller) controllerRef.current = null;
    });
    return () => { controller.abort(); controllerRef.current?.abort(); controllerRef.current = null; };
  }, [scopeKey, pointerKey, userId, restoreRevision]);

  const prepareReview = async (snapshot: T, load: (signal: AbortSignal) => Promise<RequestEmailPreview | { preview: RequestEmailPreview; snapshot: T }>) => {
    if (controllerRef.current) return;
    const controller = new AbortController(); controllerRef.current = controller;
    setIsLoadingReview(true); setRestoreError(null); setPersistenceWarning(null);
    try {
      const [result, { documentFontStyles }] = await Promise.all([load(controller.signal), import('@shared/theme/documentFonts')]);
      const prepared = 'preview' in result ? result : { snapshot, preview: result };
      let persistence: ReviewPersistence | undefined;
      if (!controller.signal.aborted && pointerKey && userId) {
        try {
          persistence = createReviewPersistence(pointerKey);
          await writeStoredReview(persistence, { ...prepared, savedAt: Date.now(), userId });
          if (controller.signal.aborted) { discardStoredReview(persistence); return; }
          const previous = readReviewPointer(pointerKey);
          activateStoredReview(persistence);
          if (previous) discardStoredReview(previous);
        } catch {
          if (persistence) { try { discardStoredReview(persistence); } catch { /* Storage is unavailable. */ } }
          persistence = undefined;
          if (!controller.signal.aborted) setPersistenceWarning(STORAGE_WARNING);
        }
      }
      if (!controller.signal.aborted) {
        const next = { ...prepared, fontStyles: documentFontStyles, persistence };
        reviewRef.current = next; setReview(next);
      }
    } finally {
      if (!controller.signal.aborted) setIsLoadingReview(false);
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  };

  const closeReview = useCallback(() => {
    controllerRef.current?.abort(); controllerRef.current = null;
    const persistence = reviewRef.current?.persistence;
    if (persistence) { try { discardStoredReview(persistence); } catch { /* Storage may have been disabled. */ } }
    reviewRef.current = null; setReview(null); setIsLoadingReview(false); setRestoreError(null);
  }, []);

  return { review, isLoadingReview, prepareReview, closeReview, persistenceWarning, restoreError,
    retryRestore: () => setRestoreRevision(value => value + 1) };
};
