import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { createFeedback } from '@shared/api/feedback/createFeedback';
import { useLiveValidatedForm } from '@shared/lib/forms';
import { ALLOWED_UPLOAD_FILE_EXTENSIONS, getUploadFileSizeError, mergeUniqueFiles } from '@shared/lib/files';
import { useSystemToasts } from '@shared/ui/toasts';
import { blurActiveElement } from '@shared/lib/dom/blurActiveElement';

const schema = z.object({
  text: z.string().trim().min(1, 'Опишите ситуацию').max(20000, 'Максимум 20 000 символов'),
});

export const useFeedbackForm = () => {
  const { showErrorToast, showSuccessToast } = useSystemToasts();
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const form = useLiveValidatedForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { text: '' } });
  const isSubmitting = form.formState.isSubmitting;
  const text = form.watch('text') ?? '';
  const handleClose = () => {
    if (isSubmitting) return;
    setOpen(false);
    setFiles([]);
    form.reset({ text: '' });
  };
  const addFiles = (added: File[]) => {
    const next = mergeUniqueFiles(files, added);
    const invalid = added.find((file) => getUploadFileSizeError(file) || !ALLOWED_UPLOAD_FILE_EXTENSIONS.some((ext) => file.name.toLowerCase().endsWith(ext)) || file.size === 0);
    if (invalid) {
      showErrorToast(getUploadFileSizeError(invalid) ?? `Файл «${invalid.name}»: выберите непустой PDF, DOCX, XLSX, JPG или PNG`);
      return;
    }
    if (next.length > 10) { showErrorToast('Можно прикрепить не более 10 файлов'); return; }
    if (next.reduce((sum, file) => sum + file.size, 0) > 20 * 1024 * 1024) {
      showErrorToast('Общий размер вложений не должен превышать 20 МБ'); return;
    }
    setFiles(next);
  };
  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await createFeedback({ text: values.text.trim(), files });
      window.dispatchEvent(new Event('feedback:created'));
      showSuccessToast('Спасибо! Обратная связь отправлена.');
      setOpen(false);
      setFiles([]);
      form.reset({ text: '' });
    } catch (error) {
      showErrorToast(error instanceof Error ? error.message : 'Не удалось отправить обратную связь');
    }
  });
  return {
    ...form, open, files, isSubmitting, currentTextLength: text.length,
    isTextValid: schema.shape.text.safeParse(text).success,
    handleOpen: () => { blurActiveElement(); setOpen(true); }, handleClose, onSubmit, addFiles,
    removeFile: (index: number) => setFiles((current) => current.filter((_, i) => i !== index)),
  };
};
