import type { RequestEmailPreview } from '@shared/api/requests/previewRequestEmails';

const DATABASE = 'acom-request-email-reviews';
const STORE = 'reviews';
const PREFIX = 'acom.request-email-review.v1:';
const MAX_AGE = 24 * 60 * 60 * 1000;

export type StoredRequestEmailReview<T> = { snapshot: T; preview: RequestEmailPreview; savedAt: number; userId: string };
export type ReviewPersistence = { pointerKey: string; id: string; editorKey: string };

export const reviewPointerKey = (userId: string, scope: string) => `${PREFIX}${encodeURIComponent(userId)}:${encodeURIComponent(scope)}`;

const openDatabase = (): Promise<IDBDatabase> => new Promise((resolve, reject) => {
  const request = indexedDB.open(DATABASE, 1);
  request.onupgradeneeded = () => request.result.createObjectStore(STORE);
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
  request.onblocked = () => reject(new Error('Review storage unavailable'));
});

const transaction = async <T,>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = database.transaction(STORE, mode);
      const request = operation(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally { database.close(); }
};

export const readReviewPointer = (pointerKey: string): ReviewPersistence | null => {
  const id = window.sessionStorage.getItem(pointerKey);
  return id ? { pointerKey, id, editorKey: `${pointerKey}:${id}:editor` } : null;
};

export const createReviewPersistence = (pointerKey: string): ReviewPersistence => {
  const id = crypto.randomUUID();
  return { pointerKey, id, editorKey: `${pointerKey}:${id}:editor` };
};

export const readStoredReview = async <T,>(persistence: ReviewPersistence, userId: string): Promise<StoredRequestEmailReview<T> | null> => {
  const record = await transaction<StoredRequestEmailReview<T> | undefined>('readonly', store => store.get(persistence.id));
  if (!record || record.userId !== userId || !Number.isFinite(record.savedAt) || Date.now() - record.savedAt > MAX_AGE) return null;
  return record;
};

export const writeStoredReview = <T,>(persistence: ReviewPersistence, record: StoredRequestEmailReview<T>) => transaction('readwrite', store => store.put(record, persistence.id));

export const activateStoredReview = (persistence: ReviewPersistence) => window.sessionStorage.setItem(persistence.pointerKey, persistence.id);

export const discardStoredReview = (persistence: ReviewPersistence) => {
  if (window.sessionStorage.getItem(persistence.pointerKey) === persistence.id) window.sessionStorage.removeItem(persistence.pointerKey);
  window.sessionStorage.removeItem(persistence.editorKey);
  void transaction('readwrite', store => store.delete(persistence.id)).catch(() => undefined);
};

export const readReviewEditor = <T,>(key?: string): T | null => {
  if (!key) return null;
  try { return JSON.parse(window.sessionStorage.getItem(key) ?? 'null') as T | null; } catch { return null; }
};

export const writeReviewEditor = (key: string, value: unknown): boolean => {
  try { window.sessionStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
};

export const clearRequestEmailReviews = async (userId: string): Promise<void> => {
  const prefix = `${PREFIX}${encodeURIComponent(userId)}:`;
  for (const key of Object.keys(window.sessionStorage)) if (key.startsWith(prefix)) window.sessionStorage.removeItem(key);
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction(STORE, 'readwrite');
      const request = tx.objectStore(STORE).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (cursor.value.userId === userId || Date.now() - cursor.value.savedAt > MAX_AGE) cursor.delete();
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally { database.close(); }
};
