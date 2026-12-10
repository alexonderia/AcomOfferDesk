import FeedbackOutlined from '@mui/icons-material/FeedbackOutlined';
import {
  Box,
  Button,
  Chip,
  Stack,
  Tooltip,
  Typography
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { useRef } from 'react';
import { ValidatedTextField } from '@shared/components/forms/ValidatedTextField';
import { RequiredFieldLabel } from '@shared/components/forms/RequiredFieldLabel';
import { ActionButton } from '@shared/components/ActionButton';
import { AppDialog } from '@shared/components/AppDialog';

import { useFeedbackForm } from '@features/feedback/model/useFeedbackForm';
import { ALLOWED_UPLOAD_FILE_INPUT_ACCEPT } from '@shared/lib/files';

type FeedbackButtonProps = {
  iconOnly?: boolean;
  sidebar?: boolean;
};

export const FeedbackButton = ({ iconOnly = false, sidebar = false }: FeedbackButtonProps) => {
  const theme = useTheme();
  const fileInput = useRef<HTMLInputElement>(null);
  const { open, files, register, formState: { errors }, isSubmitting, currentTextLength, isTextValid,
    handleOpen, handleClose, onSubmit, addFiles, removeFile } = useFeedbackForm();

  return (
    <>
      {sidebar ? (
        <Tooltip title="Обратная связь" placement="right" enterDelay={150} disableHoverListener={!iconOnly}>
          <Box component="span" sx={{ display: 'block', width: '100%' }}>
            <ActionButton
              kind="custom"
              showNavigationIcons={false}
              onClick={handleOpen}
              aria-label="Открыть форму обратной связи"
              sx={{
                width: '100%',
                minHeight: 42,
                minWidth: 0,
                borderRadius: `${theme.acomShape.buttonRadius}px !important`,
                justifyContent: iconOnly ? 'center' : 'flex-start',
                px: iconOnly ? 0 : 1.75,
                gap: iconOnly ? 0 : 1.25,
                transition: 'padding 0.32s ease, gap 0.32s ease'
              }}
            >
              <Box component="span" sx={{ display: 'inline-flex', lineHeight: 1 }}>
                <FeedbackOutlined fontSize="small" />
              </Box>
              <Typography
                sx={{
                  maxWidth: iconOnly ? 0 : 160,
                  opacity: iconOnly ? 0 : 1,
                  transform: iconOnly ? 'translateX(-4px)' : 'translateX(0)',
                  overflow: 'hidden',
                  textOverflow: 'clip',
                  whiteSpace: 'nowrap',
                  fontSize: 14,
                  fontWeight: 500,
                  lineHeight: 1.2,
                  transition: 'max-width 0.34s ease, opacity 0.24s ease, transform 0.34s ease'
                }}
              >
                {'Обратная связь'}
              </Typography>
            </ActionButton>
          </Box>
        </Tooltip>
      ) : iconOnly ? (
        <Tooltip title="Обратная связь" placement="right">
          <Box component="span" sx={{ display: 'block', width: '100%' }}>
            <ActionButton
              kind="custom"
              showNavigationIcons={false}
              onClick={handleOpen}
              aria-label="Открыть форму обратной связи"
              sx={{
                width: '100%',
                minHeight: 42,
                minWidth: 0,
                borderRadius: `${theme.acomShape.buttonRadius}px !important`,
                justifyContent: 'center',
                px: 0,
                gap: 0,
              }}
            >
              <Box component="span" sx={{ display: 'inline-flex', lineHeight: 1 }}>
                <FeedbackOutlined fontSize="small" />
              </Box>
            </ActionButton>
          </Box>
        </Tooltip>
      ) : (
        <Button variant="outlined" onClick={handleOpen}>
          Обратная связь
        </Button>
      )}
      <AppDialog open={open} onClose={handleClose} title="Обратная связь по сервису" isPending={isSubmitting} actions={<>
        <Button onClick={handleClose} disabled={isSubmitting}>Отмена</Button>
        <Button type="submit" form="feedback-form" variant="contained" disabled={isSubmitting}>{isSubmitting ? 'Отправляем...' : 'Отправить'}</Button>
      </>}>
          <Box component="form" id="feedback-form" onSubmit={onSubmit}>
            <Stack spacing={2}>
              <Typography variant="body2" sx={{
                color: "text.secondary"
              }}>Опишите проблему или предложение. Ваше имя и время отправки сохранятся автоматически.</Typography>
              <ValidatedTextField
                label={<RequiredFieldLabel label="Подробное описание ситуации" isValid={isTextValid} />}
                fieldName="text"
                multiline
                minRows={7}
                maxRows={12}
                placeholder="Что произошло? Какие действия к этому привели? Что вы ожидали увидеть и что получилось? Укажите страницу или номер заявки."
                disabled={isSubmitting}
                slotProps={{ htmlInput: { maxLength: 20000, 'aria-required': true } }}
                error={Boolean(errors.text)}
                helperText={errors.text ? `${errors.text.message} · ${currentTextLength}/20000` : `${currentTextLength}/20000`}
                registration={register('text')}
                sx={{
                  '& .MuiOutlinedInput-root': {
                    borderRadius: 1,
                    backgroundColor: 'background.paper',
                    alignItems: 'flex-start'
                  }
                }}
              />
              <Button variant="outlined" disabled={isSubmitting} onClick={() => fileInput.current?.click()}>
                Прикрепить файлы или фотографии
              </Button>
              <input ref={fileInput} type="file" hidden multiple accept={ALLOWED_UPLOAD_FILE_INPUT_ACCEPT} disabled={isSubmitting}
                onChange={(event) => { addFiles(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
              <Typography variant="caption" sx={{
                color: "text.secondary"
              }}>До 10 файлов, каждый до 5 МБ, всего до 20 МБ: PDF, DOCX, XLSX, JPG, PNG. Выбрано: {files.length}/10.</Typography>
              <Stack direction="row" useFlexGap spacing={1} sx={{
                flexWrap: "wrap"
              }}>
                {files.map((file, index) => <Chip key={`${file.name}-${index}`} label={file.name} disabled={isSubmitting}
                  onDelete={() => removeFile(index)} sx={{ maxWidth: '100%' }} />)}
              </Stack>
            </Stack>
          </Box>
      </AppDialog>
    </>
  );
};
