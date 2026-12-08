import { describe, expect, it } from 'vitest';
import { createFilePreviewGallery } from './gallery';

describe('file preview collections', () => {
  it('selects remote files by URL and preserves each download handler', () => {
    const download = () => {};
    const items = [
      { source: { name: 'same.pdf', downloadUrl: '/api/v1/files/1/download' } },
      { source: { name: 'same.pdf', downloadUrl: '/api/v1/files/2/download' }, onDownload: download },
    ];
    const result = createFilePreviewGallery(items, items[1].source);
    expect(result.initialIndex).toBe(1);
    expect(result.items[1].onDownload).toBe(download);
  });
  it('distinguishes local files with identical names without uploading them', () => {
    const first = new File(['one'], 'same.txt');
    const second = new File(['two'], 'same.txt');
    const items = [{ source: { name: first.name, file: first } }, { source: { name: second.name, file: second } }];
    expect(createFilePreviewGallery(items, items[1].source).initialIndex).toBe(1);
  });
  it('does not expose an unrelated collection for a source outside that group', () => {
    const source = { name: 'own.pdf', downloadUrl: '/api/v1/files/9/download' };
    const result = createFilePreviewGallery([{ source: { name: 'other.pdf', downloadUrl: '/api/v1/files/1/download' } }], source);
    expect(result.items).toEqual([{ source }]);
  });
});
