import { passwordSchema, usernameSchema } from '@aegis/api-contracts';
import { i18n } from '@aegis/web/core';

import { translateCredentialMessage } from './credential-messages';

export interface SetupFormValues extends Record<string, string> {
  username: string;
  password: string;
  confirmPassword: string;
}

export function validateSetupForm({
  username,
  password,
  confirmPassword,
}: SetupFormValues): Partial<Record<keyof SetupFormValues, string>> {
  const errors: Partial<Record<keyof SetupFormValues, string>> = {};

  const usernameResult = usernameSchema.safeParse(username);
  if (username === '') errors.username = i18n.t('auth.validation.usernameRequired');
  else if (!usernameResult.success) {
    errors.username = translateCredentialMessage(usernameResult.error.issues[0]?.message);
  }

  const passwordResult = passwordSchema.safeParse(password);
  if (password === '') errors.password = i18n.t('auth.validation.passwordRequired');
  else if (!passwordResult.success) {
    errors.password = translateCredentialMessage(passwordResult.error.issues[0]?.message);
  } else if (password !== confirmPassword) {
    errors.confirmPassword = i18n.t('auth.validation.passwordsDoNotMatch');
  }

  return errors;
}
