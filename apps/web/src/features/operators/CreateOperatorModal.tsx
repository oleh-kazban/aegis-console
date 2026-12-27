import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation } from '@tanstack/react-query';
import { UserPlus, UserRound } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import {
  type OperatorPasswordResponseDto,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  usernameSchema,
} from '@aegis/api-contracts';
import { Button, Input, Modal } from '@aegis/ui';
import { i18n, notifyApiError, notifySuccess, useEditableForm } from '@aegis/web/core';

import { translateCredentialMessage } from '../auth';

import { useInvalidateOperators } from './operators.queries';

function validate({ username }: { username: string }): { username?: string } {
  if (username === '') return { username: i18n.t('auth.validation.usernameRequired') };
  const issue = usernameSchema.safeParse(username).error?.issues[0];
  return issue ? { username: translateCredentialMessage(issue.message) } : {};
}

export function CreateOperatorModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (created: OperatorPasswordResponseDto) => void;
}) {
  const { t } = useTranslation();
  const [username, setUsername] = useState('');
  const invalidate = useInvalidateOperators();
  const mutation = useMutation({
    mutationFn: () => apiClient.operators.create({ username }),
    // The response holds a password, so it must not stay in the mutation cache.
    gcTime: 0,
    onSettled: invalidate,
  });
  const { registerForm, errors, handleSubmit, reportServerErrors, confirmDiscard } =
    useEditableForm({
      values: { username },
      baseline: null,
      validate,
      isPending: mutation.isPending,
    });
  const cancel = () => confirmDiscard(onClose);

  const submit = () =>
    mutation.mutate(undefined, {
      onSuccess: created => {
        notifySuccess('OPERATOR_CREATED', { username: created.operator.username });
        onCreated(created);
      },
      onError: error => {
        if (!reportServerErrors(error)) {
          notifyApiError(error, t('operators.createModal.failed'));
        }
      },
    });

  return (
    <Modal
      title={t('operators.createModal.title')}
      description={t('operators.createModal.description')}
      icon={<UserPlus className="w-5 h-5 text-[var(--color-primary)]" aria-hidden="true" />}
      size="sm"
      isBusy={mutation.isPending}
      onClose={cancel}
      footer={
        <>
          <Button variant="secondary" onClick={cancel} disabled={mutation.isPending}>
            {t('common.actions.cancel')}
          </Button>
          <Button
            type="submit"
            form="create-operator-form"
            variant="primary"
            isLoading={mutation.isPending}
          >
            {t('operators.createModal.submit')}
          </Button>
        </>
      }
    >
      <form
        id="create-operator-form"
        ref={registerForm}
        noValidate
        onSubmit={event => handleSubmit(event, submit)}
        className="space-y-1.5"
      >
        <Input
          id="operator-username"
          label={t('operators.createModal.usernameLabel')}
          leftIcon={UserRound}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby="operator-username-hint"
          value={username}
          error={errors.username}
          disabled={mutation.isPending}
          onChange={e => setUsername(e.target.value)}
        />
        <p id="operator-username-hint" className="text-caption text-[var(--color-text-muted)]">
          {t('auth.setup.usernameHint', { min: USERNAME_MIN_LENGTH, max: USERNAME_MAX_LENGTH })}
        </p>
      </form>
    </Modal>
  );
}
