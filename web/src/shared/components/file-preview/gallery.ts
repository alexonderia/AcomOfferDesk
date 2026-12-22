import type { FilePreviewSource } from '@shared/lib/files/preview';
import type { FilePreviewGallery } from './types';

export const createFilePreviewGallery = (
  items: FilePreviewGallery['items'], source: FilePreviewSource, title?: string,
): FilePreviewGallery => {
  const initialIndex = items.findIndex((item) => source.file
    ? item.source.file === source.file
    : item.source.downloadUrl === source.downloadUrl);
  return initialIndex < 0 ? { items: [{ source }], title } : { items, initialIndex, title };
};
