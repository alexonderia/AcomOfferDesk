import { useEffect, useMemo, useState } from 'react';
import type { FeedbackDetails } from '@shared/api/feedback/getFeedbackList';
import { getPreviewKind, loadPreviewBlob } from '@shared/lib/files/preview';

type Attachment = FeedbackDetails['files'][number];
type PhotoState = { url?: string; blob?: Blob; error?: boolean };

export const useFeedbackPhotos = (files: Attachment[]) => {
  const photos = useMemo(() => files.filter((file) => getPreviewKind(file.name) === 'image'), [files]);
  const documents = useMemo(() => files.filter((file) => getPreviewKind(file.name) !== 'image'), [files]);
  const [states, setStates] = useState<Record<number, PhotoState>>({});
  const [revision, setRevision] = useState(0);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const urls: string[] = [];
    let active = true;
    setStates({});
    photos.forEach((file) => {
      void loadPreviewBlob({ name: file.name, downloadUrl: file.download_url }, controller.signal)
        .then((blob) => {
          if (!active) return;
          const url = URL.createObjectURL(blob);
          urls.push(url);
          setStates((previous) => ({ ...previous, [file.id]: { url, blob } }));
        })
        .catch(() => { if (active) setStates((previous) => ({ ...previous, [file.id]: { error: true } })); });
    });
    return () => { active = false; controller.abort(); urls.forEach((url) => URL.revokeObjectURL(url)); };
  }, [photos, revision]);

  return {
    photos, documents, states, expanded, setExpanded,
    retryPhotos: () => setRevision((value) => value + 1),
    markPhotoError: (id: number) => setStates((previous) => ({ ...previous, [id]: { ...previous[id], error: true } })),
  };
};
