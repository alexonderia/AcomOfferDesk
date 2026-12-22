import InsertDriveFileOutlined from '@mui/icons-material/InsertDriveFileOutlined';
import { Box, Skeleton, Stack, Typography } from '@mui/material';
import { useEffect, useRef, useState } from 'react';
import { getPreviewKind, loadPreviewBlob, MAX_PREVIEW_BYTES } from '@shared/lib/files/preview';
import type { FilePreviewGallery } from './types';

export const FilePreviewThumbnail = ({ item }: { item: FilePreviewGallery['items'][number] }) => {
  const element = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const { name, downloadUrl, file } = item.source;
  const { thumbnailUrl, previewBlob } = item;
  const isImage = getPreviewKind(name) === 'image';

  useEffect(() => {
    setUrl(null); setFailed(false);
    if (!isImage || thumbnailUrl) return;
    const controller = new AbortController();
    let active = true;
    let objectUrl: string | undefined;
    const load = async () => {
      try {
        const blob = previewBlob ?? (await loadPreviewBlob(file ? { name, file } : { name, downloadUrl: downloadUrl! }, controller.signal));
        if (!active) return;
        if (blob.size > MAX_PREVIEW_BYTES) throw new Error('Preview size limit');
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      } catch { if (active) setFailed(true); }
    };
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { observer?.disconnect(); void load(); }
    });
    if (observer && element.current) observer.observe(element.current); else void load();
    return () => { active = false; observer?.disconnect(); controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [name, downloadUrl, file, thumbnailUrl, previewBlob, isImage]);

  return (
    <Box ref={element} sx={{ width: '100%', height: '100%', display: 'grid', placeItems: 'center', bgcolor: 'action.hover', overflow: 'hidden' }}>
      {isImage && !failed ? (thumbnailUrl || url)
        ? <Box component="img" src={thumbnailUrl || url!} alt={name} onError={() => setFailed(true)} sx={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        : <Skeleton variant="rectangular" width="100%" height="100%" aria-label={`Загружаем миниатюру: ${name}`} />
        : <Stack spacing={0.5} sx={{
        alignItems: "center"
      }}><InsertDriveFileOutlined /><Typography variant="caption">{name.split('.').pop()?.toUpperCase().slice(0, 5)}</Typography></Stack>}
    </Box>
  );
};
