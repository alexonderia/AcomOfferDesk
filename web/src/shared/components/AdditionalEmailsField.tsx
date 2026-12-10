import AddCircleOutlineIcon from '@mui/icons-material/AddCircleOutlined';
import { forwardRef, useImperativeHandle, useState } from 'react';
import {
  Box,
  Button,
  Chip,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
  Typography,
  type SxProps,
  type Theme,
} from '@mui/material';
import { isValidAdditionalEmail, mergeAdditionalEmails, splitAdditionalEmails } from '@shared/lib/additionalEmails';
import { textFieldAutocompleteProps } from '@shared/lib/forms';
import { RequiredFieldLabel } from './forms/RequiredFieldLabel';

export type AdditionalEmailsFieldHandle = {
  commitPendingInput: () => string[] | null;
};

type AdditionalEmailsFieldProps = {
  emails: string[];
  onChange: (emails: string[]) => void;
  initialInputValue?: string;
  onInputValueChange?: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  label?: string;
  description?: string;
  placeholder?: string;
  helperText?: string;
  hideHeader?: boolean;
  addButtonVariant?: 'button' | 'icon';
  containerSx?: SxProps<Theme>;
  textFieldSx?: SxProps<Theme>;
};

export const AdditionalEmailsField = forwardRef<AdditionalEmailsFieldHandle, AdditionalEmailsFieldProps>(
  (
    {
      emails,
      onChange,
      initialInputValue = '',
      onInputValueChange,
      disabled = false,
      required = false,
      label = 'Дополнительные e-mail для рассылки',
      description = 'Можно добавить адреса, которых нет в базе верифицированных контрагентов.',
      placeholder = 'name@example.com',
      helperText = 'Введите один или несколько email через запятую и нажмите Enter или кнопку добавления.',
      hideHeader = false,
      addButtonVariant = 'button',
      containerSx,
      textFieldSx,
    },
    ref
  ) => {
    const [inputValue, setInputValue] = useState(initialInputValue);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const commitPendingInput = () => {
      const parsedEmails = splitAdditionalEmails(inputValue);
      if (parsedEmails.length === 0) {
        setErrorMessage(null);
        return emails;
      }

      for (const email of parsedEmails) {
        if (!isValidAdditionalEmail(email)) {
          setErrorMessage(`Некорректный email: ${email}`);
          return null;
        }
      }

      const nextEmails = mergeAdditionalEmails(emails, parsedEmails);
      onChange(nextEmails);
      setInputValue('');
      onInputValueChange?.('');
      setErrorMessage(null);
      return nextEmails;
    };

    useImperativeHandle(
      ref,
      () => ({
        commitPendingInput,
      }),
      [commitPendingInput]
    );

    return (
      <Stack
        spacing={1.5}
        sx={[{
          mt: 3
        }, ...(Array.isArray(containerSx) ? containerSx : [containerSx])]}>
        {!hideHeader ? (
          <>
            <Typography variant="subtitle1" sx={{
              fontWeight: 600
            }}>
              {required ? <RequiredFieldLabel label={label} isValid={emails.length > 0 && !errorMessage} /> : label}
            </Typography>
            <Typography variant="body2" sx={{
              color: "text.secondary"
            }}>
              {description}
            </Typography>
          </>
        ) : null}

        <Stack
          direction={{ xs: 'column', sm: addButtonVariant === 'button' ? 'row' : 'column' }}
          spacing={1.5}
          sx={{
            alignItems: { xs: 'stretch', sm: 'flex-start' }
          }}
        >
          <TextField
            fullWidth
            label={required && hideHeader ? <RequiredFieldLabel label={label} isValid={emails.length > 0 && !errorMessage} /> : undefined}
            placeholder={placeholder}
            value={inputValue}
            disabled={disabled}
            {...textFieldAutocompleteProps('mail')}
            error={Boolean(errorMessage)}
            helperText={errorMessage ?? helperText}
            onChange={(event) => {
              setInputValue(event.target.value);
              onInputValueChange?.(event.target.value);
              if (errorMessage) {
                setErrorMessage(null);
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ',') {
                event.preventDefault();
                commitPendingInput();
              }
            }}
            sx={{
              '& .MuiOutlinedInput-root': {
                borderRadius: 2,
                backgroundColor: 'background.paper',
              },
              ...textFieldSx,
            }}
            slotProps={{
              input: addButtonVariant === 'icon'
                ? {
                    endAdornment: (
                      <InputAdornment position="end">
                        <IconButton
                          edge="end"
                          disabled={disabled}
                          aria-label="Добавить email"
                          onClick={() => {
                            commitPendingInput();
                          }}
                          sx={{ color: 'primary.main' }}
                        >
                          <AddCircleOutlineIcon />
                        </IconButton>
                      </InputAdornment>
                    ),
                  }
                : undefined,

              htmlInput: { ...textFieldAutocompleteProps('mail').inputProps, 'aria-label': label, 'aria-required': required || undefined }
            }} />

          {addButtonVariant === 'button' ? (
            <Button
              variant="outlined"
              disabled={disabled}
              onClick={() => {
                commitPendingInput();
              }}
              sx={{
                minWidth: { sm: 132 },
                borderRadius: 2,
                textTransform: 'none',
                px: 3,
              }}
            >
              Добавить
            </Button>
          ) : null}
        </Stack>

        {emails.length > 0 ? (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            {emails.map((email) => (
              <Chip
                key={email}
                label={email}
                onDelete={disabled ? undefined : () => onChange(emails.filter((item) => item !== email))}
                variant="outlined"
                sx={{
                  maxWidth: '100%',
                  borderRadius: 2,
                  backgroundColor: 'background.paper',
                  '& .MuiChip-label': {
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  },
                }}
              />
            ))}
          </Box>
        ) : null}
      </Stack>
    );
  }
);

AdditionalEmailsField.displayName = 'AdditionalEmailsField';
