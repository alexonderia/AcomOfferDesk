import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPreviewBlob } from '@shared/lib/files/preview';
import { useFeedbackPhotos } from './useFeedbackPhotos';

vi.mock('@shared/lib/files/preview', async (original) => ({
  ...(await original<typeof import('@shared/lib/files/preview')>()), loadPreviewBlob: vi.fn(),
}));
const originalURL = URL;
const create = vi.fn();
const revoke = vi.fn();
const files = [
  { id: 1, name: 'photo.png', download_url: '/api/v1/files/1/download' },
  { id: 2, name: 'second.jpg', download_url: '/api/v1/files/2/download' },
  { id: 3, name: 'report.pdf', download_url: '/api/v1/files/3/download' },
];

describe('feedback photos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    create.mockImplementation(() => `blob:photo-${create.mock.calls.length}`);
    vi.stubGlobal('URL', class extends originalURL { static createObjectURL = create; static revokeObjectURL = revoke; });
    vi.mocked(loadPreviewBlob).mockResolvedValue(new Blob(['image']));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('loads images once, shares authorized blobs with preview and releases URLs on close', async () => {
    const { result, unmount } = renderHook(() => useFeedbackPhotos(files));
    await waitFor(() => expect(result.current.states[2]?.url).toBeTruthy());
    expect(loadPreviewBlob).toHaveBeenCalledTimes(2);
    expect(result.current.documents.map((file) => file.id)).toEqual([3]);
    expect(result.current.states[1].blob).toBeInstanceOf(Blob);
    unmount();
    expect(revoke).toHaveBeenCalledTimes(2);
    expect(vi.mocked(loadPreviewBlob).mock.calls[0][1].aborted).toBe(true);
  });

  it('retries failed image reads', async () => {
    vi.mocked(loadPreviewBlob).mockRejectedValueOnce(new Error('private backend detail'));
    const { result, unmount } = renderHook(() => useFeedbackPhotos(files));
    await waitFor(() => expect(result.current.states[1]?.error).toBe(true));
    act(() => result.current.retryPhotos());
    await waitFor(() => expect(result.current.states[1]?.url).toBeTruthy());
    unmount();
  });

  it('does not create object URLs for image responses arriving after closing the review', async () => {
    let finish!: (blob: Blob) => void;
    vi.mocked(loadPreviewBlob).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const one = files.slice(0, 1);
    const { unmount } = renderHook(() => useFeedbackPhotos(one));
    unmount();
    await act(async () => { finish(new Blob(['image'])); });
    expect(create).not.toHaveBeenCalled();
  });
});
