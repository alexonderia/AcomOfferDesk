import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPreviewBlob } from '@shared/lib/files/preview';
import { FilePreviewThumbnail } from './FilePreviewThumbnail';

vi.mock('@shared/lib/files/preview', async (original) => ({ ...(await original<typeof import('@shared/lib/files/preview')>()), loadPreviewBlob: vi.fn() }));
const originalURL = URL;
const create = vi.fn(() => 'blob:thumbnail');
const revoke = vi.fn();
const source = { name: 'image.png', downloadUrl: '/api/v1/files/1/download' };

describe('gallery thumbnails', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('URL', class extends originalURL { static createObjectURL = create; static revokeObjectURL = revoke; });
    vi.mocked(loadPreviewBlob).mockResolvedValue(new Blob(['image']));
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
  it('loads only when a thumbnail is visible and aborts/releases it on unmount', async () => {
    let visible!: IntersectionObserverCallback;
    const disconnect = vi.fn();
    vi.stubGlobal('IntersectionObserver', class { constructor(callback: IntersectionObserverCallback) { visible = callback; } observe() {} disconnect = disconnect; });
    const view = render(<FilePreviewThumbnail item={{ source }} />);
    expect(loadPreviewBlob).not.toHaveBeenCalled();
    await act(async () => visible([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
    await waitFor(() => expect(screen.getByRole('img', { name: source.name })).toBeInTheDocument());
    const signal = vi.mocked(loadPreviewBlob).mock.calls[0][1];
    view.unmount();
    expect(signal.aborted).toBe(true);
    expect(revoke).toHaveBeenCalledWith('blob:thumbnail');
    expect(disconnect).toHaveBeenCalled();
  });
  it('uses existing authorized thumbnails without reloading or revoking their owners URL', () => {
    const view = render(<FilePreviewThumbnail item={{ source, thumbnailUrl: 'blob:owned-by-parent' }} />);
    expect(screen.getByRole('img')).toHaveAttribute('src', 'blob:owned-by-parent');
    expect(loadPreviewBlob).not.toHaveBeenCalled();
    view.unmount();
    expect(revoke).not.toHaveBeenCalled();
  });
});
