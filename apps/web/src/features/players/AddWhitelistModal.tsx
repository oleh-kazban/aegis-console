import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import {
  WHITELIST_BULK_MAX_ENTRIES,
  WHITELIST_COMMENT_MAX_LENGTH,
  whitelistCommentSchema,
  whitelistIdSchema,
} from '@aegis/api-contracts';
import { parseWhitelistBulkText } from '@aegis/dayz-config';
import {
  Button,
  FormField,
  getFieldDescribedBy,
  Input,
  Modal,
  Notice,
  TabList,
  Tabs,
  TabTrigger,
} from '@aegis/ui';
import {
  type FormErrors,
  notifyApiError,
  notifyInfo,
  notifySuccess,
  serverQueryKeys,
  useEditableForm,
} from '@aegis/web/core';

type AddMode = 'single' | 'bulk';

interface FormValues extends Record<string, unknown> {
  mode: AddMode;
  playerId: string;
  comment: string;
  bulk: string;
}

export function AddWhitelistModal({
  serverId,
  player,
  onClose,
}: {
  serverId: string;
  /** Set when opened from a player row without an ID: single mode, the nickname as the note. */
  player?: { label: string; nickname: string };
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<AddMode>('single');
  const [playerId, setPlayerId] = useState('');
  const [comment, setComment] = useState(
    () => player?.nickname.slice(0, WHITELIST_COMMENT_MAX_LENGTH) ?? '',
  );
  const [bulk, setBulk] = useState('');

  const validate = (values: FormValues): FormErrors<FormValues> => {
    const validComment = (value: string) => whitelistCommentSchema.safeParse(value).success;
    if (values.mode === 'single') {
      return {
        ...(whitelistIdSchema.safeParse(values.playerId).success
          ? {}
          : { playerId: t('players.validation.playerId') }),
        ...(validComment(values.comment) ? {} : { comment: t('players.validation.comment') }),
      };
    }
    const lines = values.bulk.split(/\r?\n/).filter(line => {
      const text = line.trim();
      return text && !text.startsWith('//');
    });
    if (lines.length > WHITELIST_BULK_MAX_ENTRIES) {
      return { bulk: t('players.validation.bulkTooMany') };
    }
    const { entries, invalidLines } = parseWhitelistBulkText(values.bulk);
    if (invalidLines.length > 0) {
      return {
        bulk: t('players.whitelist.addModal.bulkInvalidError', { sample: invalidLines[0] }),
      };
    }
    if (entries.length === 0) {
      return { bulk: t('players.whitelist.addModal.bulkEmptyError') };
    }
    return entries.every(entry => validComment(entry.comment))
      ? {}
      : { bulk: t('players.validation.comment') };
  };

  const mutation = useMutation({
    mutationFn: () =>
      apiClient.servers.addWhitelistEntries(serverId, {
        entries:
          mode === 'single'
            ? [{ id: playerId.trim(), comment }]
            : parseWhitelistBulkText(bulk).entries.map(entry => ({
                id: entry.id,
                comment: entry.comment,
              })),
      }),
    onSuccess: result => {
      if (mode === 'single') {
        notifySuccess('WHITELIST_ADDED');
      } else if (result.added.length === 0) {
        notifyInfo(t('players.whitelist.addModal.allSkipped'));
      } else {
        notifySuccess('WHITELIST_BULK_ADDED', {
          added: result.added.length,
          skipped: result.skipped.length,
        });
      }
      void queryClient.invalidateQueries({ queryKey: serverQueryKeys.players(serverId) });
      onClose();
    },
    onError: error => {
      if (!form.reportServerErrors(error)) {
        notifyApiError(error, t('players.errors.whitelistAdd'));
      }
    },
  });
  const form = useEditableForm<FormValues>({
    values: { mode, playerId, comment, bulk },
    baseline: null,
    // Switching the mode alone is not an unsaved change.
    toPayload: values => [values.playerId, values.comment, values.bulk],
    validate,
    isPending: mutation.isPending,
  });
  const { errors, registerForm } = form;
  const cancel = () => form.confirmDiscard(onClose);

  return (
    <Modal
      title={t('players.whitelist.addModal.title')}
      description={t('players.whitelist.addModal.description')}
      icon={<ShieldCheck className="w-5 h-5 text-[var(--color-primary)]" />}
      size="md"
      isBusy={mutation.isPending}
      onClose={cancel}
      footer={
        <>
          <Button variant="secondary" onClick={cancel} disabled={mutation.isPending}>
            {t('common.actions.cancel')}
          </Button>
          <Button
            type="submit"
            form="add-whitelist-form"
            variant="primary"
            isLoading={mutation.isPending}
          >
            {t('players.whitelist.addModal.confirm')}
          </Button>
        </>
      }
    >
      <form
        id="add-whitelist-form"
        ref={registerForm}
        noValidate
        onSubmit={event => form.handleSubmit(event, () => mutation.mutate())}
        className="space-y-4"
      >
        {player ? (
          <Notice variant="info">
            {t('players.whitelist.addModal.onlineHint', { name: player.label })}
          </Notice>
        ) : (
          <Tabs
            value={mode}
            onChange={next => {
              if (mutation.isPending) return;
              setMode(next === 'bulk' ? 'bulk' : 'single');
              form.markSaved();
            }}
            variant="segmented"
          >
            <TabList aria-label={t('players.whitelist.addModal.modeLabel')}>
              <TabTrigger value="single">{t('players.whitelist.addModal.modeSingle')}</TabTrigger>
              <TabTrigger value="bulk">{t('players.whitelist.addModal.modeBulk')}</TabTrigger>
            </TabList>
          </Tabs>
        )}

        {mode === 'single' ? (
          <>
            <Input
              id="whitelist-player-id"
              label={t('players.whitelist.addModal.idLabel')}
              error={errors.playerId}
              value={playerId}
              placeholder={t('players.whitelist.addModal.idPlaceholder')}
              className="font-mono"
              onChange={e => setPlayerId(e.target.value)}
              disabled={mutation.isPending}
            />
            <Input
              id="whitelist-comment"
              label={t('players.whitelist.addModal.commentLabel')}
              error={errors.comment}
              value={comment}
              maxLength={WHITELIST_COMMENT_MAX_LENGTH}
              placeholder={t('players.whitelist.addModal.commentPlaceholder')}
              onChange={e => setComment(e.target.value)}
              disabled={mutation.isPending}
            />
          </>
        ) : (
          <FormField
            id="whitelist-bulk"
            label={t('players.whitelist.addModal.bulkLabel')}
            error={errors.bulk}
          >
            <textarea
              id="whitelist-bulk"
              rows={6}
              value={bulk}
              placeholder={t('players.whitelist.addModal.bulkPlaceholder')}
              disabled={mutation.isPending}
              aria-invalid={Boolean(errors.bulk)}
              aria-describedby={getFieldDescribedBy({ id: 'whitelist-bulk', error: errors.bulk })}
              onChange={e => setBulk(e.target.value)}
              className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2.5 font-mono text-xs text-[var(--color-text-main)] placeholder:text-[var(--color-text-muted)] shadow-xs focus:border-[var(--color-primary)] focus:outline-none focus:focus-ring disabled:cursor-not-allowed disabled:opacity-50"
            />
          </FormField>
        )}
      </form>
    </Modal>
  );
}
