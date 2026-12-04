import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as storage from '@shared/lib/requestEmailReviewStorage';
import { useRequestEmailReview } from './useRequestEmailReview';
import type { RequestEmailPreview } from '@shared/api/requests/previewRequestEmails';

vi.mock('@shared/theme/documentFonts', () => ({ documentFontStyles: '' }));
vi.mock('@shared/lib/requestEmailReviewStorage', () => ({
  reviewPointerKey: (userId: string, scope: string) => `${userId}:${scope}`,
  readReviewPointer: vi.fn(), readStoredReview: vi.fn(), writeStoredReview: vi.fn(),
  createReviewPersistence: vi.fn(), activateStoredReview: vi.fn(), discardStoredReview: vi.fn(),
}));

describe('useRequestEmailReview', () => {
  const persistence = { pointerKey: 'user:create', id: 'draft-1', editorKey: 'editor-1' };
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(storage.readReviewPointer).mockReturnValue(null);
    vi.mocked(storage.createReviewPersistence).mockReturnValue(persistence);
  });

  it('persists File snapshots before showing review and restores without running the original preparation', async () => {
    const file = new File(['original bytes'], 'contract.docx');
    const snapshot = { file };
    const preview = { messages: [], warnings: [] };
    const options = { userId: 'user', scope: 'create' };
    const first = renderHook(() => useRequestEmailReview<typeof snapshot>(undefined, options));
    await act(async () => {});
    await act(async () => { await first.result.current.prepareReview(snapshot, async () => preview); });
    expect(storage.writeStoredReview).toHaveBeenCalledWith(persistence, expect.objectContaining({ snapshot, preview, userId: 'user' }));
    expect(storage.activateStoredReview).toHaveBeenCalledWith(persistence);
    first.unmount();
    expect(storage.discardStoredReview).not.toHaveBeenCalled();

    vi.mocked(storage.readReviewPointer).mockReturnValue(persistence);
    vi.mocked(storage.readStoredReview).mockResolvedValue({ snapshot, preview, userId: 'user', savedAt: Date.now() });
    const restored = renderHook(() => useRequestEmailReview<typeof snapshot>(undefined, options));
    await waitFor(() => expect(restored.result.current.review?.restored).toBe(true));
    expect(restored.result.current.review?.snapshot.file).toBe(file);
    act(() => restored.result.current.closeReview());
    expect(storage.discardStoredReview).toHaveBeenCalledWith(persistence);
    expect(restored.result.current.review).toBeNull();
  });

  it('ignores late restoration after changing the account or request', async () => {
    vi.mocked(storage.readReviewPointer).mockReturnValue(persistence);
    let finish!: (value: storage.StoredRequestEmailReview<string>) => void;
    vi.mocked(storage.readStoredReview).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const { result, rerender } = renderHook(({ userId, scope }) => useRequestEmailReview<string>(scope, { userId, scope }),
      { initialProps: { userId: 'user', scope: 'create' } });
    vi.mocked(storage.readReviewPointer).mockReturnValue(null);
    rerender({ userId: 'other-user', scope: 'request:17' });
    await act(async () => { finish({ snapshot: 'private', preview: { messages: [], warnings: [] }, userId: 'user', savedAt: Date.now() }); });
    expect(result.current.review).toBeNull();
    expect(storage.readReviewPointer).toHaveBeenLastCalledWith('other-user:request:17');
  });

  it('keeps the review available with a visible warning when local storage fails', async () => {
    vi.mocked(storage.writeStoredReview).mockRejectedValue(new Error('quota'));
    const { result } = renderHook(() => useRequestEmailReview<string>(undefined, { userId: 'user', scope: 'create' }));
    await act(async () => {});
    await act(async () => { await result.current.prepareReview('draft', async () => ({ messages: [], warnings: [] })); });
    expect(result.current.review?.snapshot).toBe('draft');
    expect(result.current.review?.persistence).toBeUndefined();
    expect(result.current.persistenceWarning).toContain('Не удалось сохранить проверку');
  });

  it('retains the restored review and exposes a retry when renewing its specification fails', async () => {
    vi.mocked(storage.readReviewPointer).mockReturnValue(persistence);
    vi.mocked(storage.readStoredReview).mockResolvedValue({ snapshot: 'draft', preview: { messages: [], warnings: [] }, userId: 'user', savedAt: Date.now() });
    const renew = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('renewed');
    const { result } = renderHook(() => useRequestEmailReview<string>(undefined, { userId: 'user', scope: 'create', restoreSnapshot: renew }));
    await waitFor(() => expect(result.current.restoreError).toBeTruthy());
    expect(result.current.review?.snapshot).toBe('draft');
    act(() => result.current.retryRestore());
    await waitFor(() => expect(result.current.review?.snapshot).toBe('renewed'));
    expect(result.current.restoreError).toBeNull();
  });
  it('aborts a pending preview on navigation and ignores its late result', async () => {
    const { result, rerender } = renderHook(({ id }) => useRequestEmailReview<string>(id), { initialProps: { id: 'first' } });
    let finish!: (preview: RequestEmailPreview) => void;
    let signal!: AbortSignal;
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.prepareReview('first', (input) => {
        signal = input;
        return new Promise(resolve => { finish = resolve; });
      });
    });
    expect(result.current.isLoadingReview).toBe(true);
    rerender({ id: 'second' });
    expect(signal.aborted).toBe(true);
    expect(result.current.isLoadingReview).toBe(false);
    await act(async () => {
      await result.current.prepareReview('second', async () => ({ messages: [], warnings: ['Новая проверка'] }));
    });
    await act(async () => {
      finish({ messages: [], warnings: [] });
      await pending;
    });
    expect(result.current.review?.snapshot).toBe('second');
    expect(result.current.review?.preview.warnings).toEqual(['Новая проверка']);
    rerender({ id: 'third' });
    expect(result.current.review).toBeNull();
  });
});
