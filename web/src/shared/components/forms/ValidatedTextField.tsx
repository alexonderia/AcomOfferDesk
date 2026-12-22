import { TextField, type TextFieldProps } from '@mui/material';
import type { UseFormRegisterReturn } from 'react-hook-form';
import { isValidElement } from 'react';
import { textFieldAutocompleteProps } from '@shared/lib/forms';
import { PasswordTextField } from './PasswordTextField';
import { RequiredFieldLabel } from './RequiredFieldLabel';

type ValidatedTextFieldProps = TextFieldProps & {
  fieldName?: string;
  registration?: UseFormRegisterReturn;
};

export const ValidatedTextField = ({
  fieldName,
  registration,
  slotProps,
  ...props
}: ValidatedTextFieldProps) => {
  const autocompleteInputProps = fieldName ? textFieldAutocompleteProps(fieldName).inputProps : undefined;
  const { ref: registrationRef, ...registrationProps } = registration ?? {};
  const requiredLabel = isValidElement(props.label) && props.label.type === RequiredFieldLabel;
  const fieldProps: TextFieldProps = {
    ...registrationProps,
    inputRef: registrationRef,
    ...props,
    slotProps: {
      ...slotProps,
      htmlInput: (state) => ({
        ...autocompleteInputProps,
        'aria-required': requiredLabel || undefined,
        ...(typeof slotProps?.htmlInput === 'function' ? slotProps.htmlInput(state) : slotProps?.htmlInput),
      }),
    },
  };
  return props.type === 'password' ? <PasswordTextField {...fieldProps} /> : <TextField {...fieldProps} />;
};
