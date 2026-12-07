import { z } from 'zod';

import { i18n } from '@aegis/web/core';

// Messages resolve when a value is validated, so they follow the current language (R-STR-4).
export const signInSchema = z.object({
  usernameOrEmail: z
    .string()
    .min(1, { error: () => i18n.t('auth.validation.usernameOrEmailRequired') })
    .refine(val => !val.includes('@') || z.email().safeParse(val).success, {
      error: () => i18n.t('auth.validation.invalidEmail'),
    }),
  password: z.string().min(1, { error: () => i18n.t('auth.validation.passwordRequired') }),
  rememberMe: z.boolean(),
});

export type SignInFormValues = z.infer<typeof signInSchema>;
