import type { FilePreviewSource } from '@shared/lib/files/preview';

export type FilePreviewGallery = {
  title?: string;
  initialIndex?: number;
  items: Array<{
    source: FilePreviewSource;
    thumbnailUrl?: string;
    /** Already read through the authorized, size-limited preview loader. */
    previewBlob?: Blob;
    onDownload?: () => void | Promise<void>;
  }>;
};
