import { type ReactNode, type SyntheticEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Ban, Megaphone, UserMinus } from 'lucide-react';

import { apiClient, ApiError } from '@aegis/api-client';
import {
  BAN_DURATION_PRESET,
  type BanReloadDto,
  banTargetSchema,
  broadcastRequestSchema,
  MODERATION_REASON_MAX_LENGTH,
  moderationReasonSchema,
  STOP_MESSAGE_MAX_LENGTH,
} from '@aegis/api-contracts';
import { Button, Confirmation, Input, Modal, Select } from '@aegis/ui';
import {
  type NotificationCode,
  notifyApiError,
  notifyError,
  notifySuccess,
  notifyWarning,
  serverQueryKeys,
  useEditableForm,
} from '@aegis/web/core';

const DURATION_OPTIONS = ['60', '1440', '10080', '0'] as const;

const BROADCAST_ERROR_KEYS = {
  SERVER_NOT_RUNNING: 'players.messageModal.notRunning',
  SERVER_RCON_NOT_CONFIGURED: 'players.messageModal.noRcon',
  SERVER_RCON_LOGIN_FAILED: 'players.messageModal.loginFailed',
  SERVER_RCON_UNREACHABLE: 'players.messageModal.unreachable',
} as const;

function isBroadcastErrorCode(code: unknown): code is keyof typeof BROADCAST_ERROR_KEYS {
  return typeof code === 'string' && Object.hasOwn(BROADCAST_ERROR_KEYS, code);
}

const BAN_SAVED_CODES: Record<BanReloadDto, NotificationCode> = {
  reloaded: 'BAN_SAVED_RELOADED',
  'not-running': 'BAN_SAVED',
  'not-reloaded': 'BAN_SAVED_NOT_RELOADED',
};
const BAN_LIFTED_CODES: Record<BanReloadDto, NotificationCode> = {
  reloaded: 'BAN_LIFTED_RELOADED',
  'not-running': 'BAN_LIFTED',
  'not-reloaded': 'BAN_LIFTED_NOT_RELOADED',
};

function notifyBanChange(
  reload: BanReloadDto,
  codes: Record<BanReloadDto, NotificationCode>,
  params?: Record<string, string>,
) {
  const notify = reload === 'not-reloaded' ? notifyWarning : notifySuccess;
  notify(codes[reload], params);
}

function isPlayerGone(error: unknown): boolean {
  return error instanceof ApiError && error.errorCode === 'PLAYER_NOT_IN_SLOT';
}

function useInvalidatePlayers(serverId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: serverQueryKeys.players(serverId) });
  };
}

function ModerationDialog({
  formId,
  title,
  description,
  icon,
  role = 'alertdialog',
  confirmLabel,
  destructive = true,
  isPending,
  onCancel,
  registerForm,
  onSubmit,
  children,
}: {
  formId: string;
  title: string;
  description: string;
  icon: ReactNode;
  role?: 'dialog' | 'alertdialog';
  confirmLabel: string;
  destructive?: boolean;
  isPending: boolean;
  onCancel: () => void;
  registerForm: (form: HTMLFormElement | null) => void;
  onSubmit: (event: SyntheticEvent) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Modal
      title={title}
      description={description}
      icon={icon}
      size="sm"
      role={role}
      isBusy={isPending}
      onClose={onCancel}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={isPending}>
            {t('common.actions.cancel')}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            destructive={destructive}
            isLoading={isPending}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form id={formId} ref={registerForm} noValidate onSubmit={onSubmit} className="space-y-4">
        {children}
      </form>
    </Modal>
  );
}

export function KickPlayerModal({
  serverId,
  player,
  onClose,
}: {
  serverId: string;
  player: { slot: number; guid: string; name: string };
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const invalidate = useInvalidatePlayers(serverId);
  const [reason, setReason] = useState('');

  const mutation = useMutation({
    mutationFn: () =>
      apiClient.servers.kickPlayer(serverId, player.slot, { guid: player.guid, reason }),
    onSuccess: () => {
      notifySuccess('PLAYER_KICKED', { name: player.name });
      invalidate();
      onClose();
    },
    onError: error => {
      const gone = isPlayerGone(error);
      if (!gone && form.reportServerErrors(error)) return;
      notifyApiError(error, t('players.errors.kick'));
      if (gone) {
        invalidate();
        onClose();
      }
    },
  });
  const form = useEditableForm({
    values: { reason },
    baseline: null,
    validate: values =>
      moderationReasonSchema.safeParse(values.reason).success
        ? {}
        : { reason: t('players.validation.reason') },
    isPending: mutation.isPending,
  });

  return (
    <ModerationDialog
      formId="kick-player-form"
      title={t('players.kickModal.title', { name: player.name })}
      description={t('players.kickModal.description')}
      icon={<UserMinus className="w-5 h-5 text-[var(--color-status-warning)]" />}
      confirmLabel={t('players.kickModal.confirm')}
      isPending={mutation.isPending}
      onCancel={() => form.confirmDiscard(onClose)}
      registerForm={form.registerForm}
      onSubmit={event => form.handleSubmit(event, () => mutation.mutate())}
    >
      <Input
        id="kick-reason"
        label={t('players.kickModal.reasonLabel')}
        error={form.errors.reason && t('players.validation.reason')}
        value={reason}
        maxLength={MODERATION_REASON_MAX_LENGTH}
        placeholder={t('players.kickModal.reasonPlaceholder')}
        onChange={e => setReason(e.target.value)}
        disabled={mutation.isPending}
      />
    </ModerationDialog>
  );
}

export function BroadcastModal({ serverId, onClose }: { serverId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const invalidate = useInvalidatePlayers(serverId);
  const [message, setMessage] = useState('');

  const mutation = useMutation({
    mutationFn: () => apiClient.servers.broadcast(serverId, { message }),
    onSuccess: () => {
      notifySuccess('PLAYER_MESSAGE_SENT');
      onClose();
    },
    onError: error => {
      if (form.reportServerErrors(error)) return;
      if (error instanceof ApiError && error.status === 409) invalidate();
      const code = error instanceof ApiError ? error.errorCode : undefined;
      if (isBroadcastErrorCode(code)) {
        notifyError(t('players.errors.message'), t(BROADCAST_ERROR_KEYS[code]));
      } else {
        notifyApiError(error, t('players.errors.message'));
      }
    },
  });
  const form = useEditableForm({
    values: { message },
    baseline: null,
    validate: values =>
      broadcastRequestSchema.safeParse(values).success
        ? {}
        : { message: t('players.validation.message') },
    isPending: mutation.isPending,
  });

  return (
    <ModerationDialog
      formId="broadcast-form"
      title={t('players.messageModal.title')}
      description={t('players.messageModal.description')}
      icon={<Megaphone className="w-5 h-5 text-[var(--color-primary)]" />}
      role="dialog"
      destructive={false}
      confirmLabel={t('players.messageModal.confirm')}
      isPending={mutation.isPending}
      onCancel={() => form.confirmDiscard(onClose)}
      registerForm={form.registerForm}
      onSubmit={event => form.handleSubmit(event, () => mutation.mutate())}
    >
      <Input
        id="broadcast-message"
        label={t('players.messageModal.label')}
        error={form.errors.message && t('players.validation.message')}
        value={message}
        maxLength={STOP_MESSAGE_MAX_LENGTH}
        placeholder={t('players.messageModal.placeholder')}
        onChange={e => setMessage(e.target.value)}
        readOnly={mutation.isPending}
      />
    </ModerationDialog>
  );
}

/**
 * The one ban dialog. A connected player (`slot` set) is banned over RCON, an offline player by
 * GUID in `bans.txt`, and without `player` the operator types the GUID or IP.
 */
export function BanModal({
  serverId,
  player,
  onClose,
}: {
  serverId: string;
  player?: { name: string; guid: string; slot: number | null };
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const invalidate = useInvalidatePlayers(serverId);
  const [target, setTarget] = useState('');
  const [duration, setDuration] = useState<string>(String(BAN_DURATION_PRESET.ONE_DAY));
  const [reason, setReason] = useState('');

  const mutation = useMutation({
    /** Resolves to the reload outcome, or `null` for a live ban. */
    mutationFn: async (): Promise<BanReloadDto | null> => {
      const ban = { durationMinutes: Number(duration), reason };
      if (player && player.slot !== null) {
        await apiClient.servers.banPlayer(serverId, player.slot, { ...ban, guid: player.guid });
        return null;
      }
      const added = await apiClient.servers.addBan(serverId, {
        ...ban,
        target: player?.guid ?? target,
      });
      return added.reload;
    },
    onSuccess: reload => {
      if (reload === null) {
        notifySuccess('PLAYER_BANNED', { name: player?.name ?? '' });
      } else {
        notifyBanChange(reload, BAN_SAVED_CODES, { target: player?.name ?? target.trim() });
      }
      invalidate();
      onClose();
    },
    onError: error => {
      const gone = isPlayerGone(error);
      if (!gone && form.reportServerErrors(error)) return;
      notifyApiError(error, t('players.errors.ban'));
      if (gone) {
        invalidate();
        onClose();
      }
    },
  });
  const values: { target?: string; duration: string; reason: string } = player
    ? { duration, reason }
    : { target, duration, reason };
  const form = useEditableForm({
    values,
    baseline: null,
    validate: current => ({
      ...(current.target === undefined || banTargetSchema.safeParse(current.target).success
        ? {}
        : { target: t('players.validation.banTarget') }),
      ...(moderationReasonSchema.safeParse(current.reason).success
        ? {}
        : { reason: t('players.validation.reason') }),
    }),
    isPending: mutation.isPending,
  });

  let description = t('players.bans.addModal.description');
  if (player) {
    description =
      player.slot === null
        ? t('players.banModal.offlineDescription', { name: player.name })
        : t('players.banModal.description');
  }

  return (
    <ModerationDialog
      formId="ban-form"
      title={
        player
          ? t('players.banModal.title', { name: player.name })
          : t('players.bans.addModal.title')
      }
      description={description}
      icon={<Ban className="w-5 h-5 text-[var(--color-status-danger)]" />}
      role={player ? 'alertdialog' : 'dialog'}
      confirmLabel={player ? t('players.banModal.confirm') : t('players.bans.addModal.confirm')}
      isPending={mutation.isPending}
      onCancel={() => form.confirmDiscard(onClose)}
      registerForm={form.registerForm}
      onSubmit={event => form.handleSubmit(event, () => mutation.mutate())}
    >
      {!player && (
        <Input
          id="ban-target"
          label={t('players.bans.addModal.targetLabel')}
          error={form.errors.target && t('players.validation.banTarget')}
          value={target}
          placeholder={t('players.bans.addModal.targetPlaceholder')}
          className="font-mono"
          onChange={e => setTarget(e.target.value)}
          disabled={mutation.isPending}
        />
      )}
      <Select
        id="ban-duration"
        label={t('players.banModal.durationLabel')}
        value={duration}
        onChange={value => {
          if (value !== null) setDuration(value);
        }}
        disabled={mutation.isPending}
        options={DURATION_OPTIONS.map(value => ({
          value,
          label: t(`players.banModal.durations.${value}`),
        }))}
      />
      <Input
        id="ban-reason"
        label={t('players.banModal.reasonLabel')}
        error={form.errors.reason && t('players.validation.reason')}
        value={reason}
        maxLength={MODERATION_REASON_MAX_LENGTH}
        placeholder={t('players.banModal.reasonPlaceholder')}
        onChange={e => setReason(e.target.value)}
        disabled={mutation.isPending}
      />
    </ModerationDialog>
  );
}

export function LiftBanConfirmation({
  serverId,
  target,
  name,
  onClose,
}: {
  serverId: string;
  target: string;
  /** The row's name; the target itself when the row has no other. */
  name: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const invalidate = useInvalidatePlayers(serverId);
  const mutation = useMutation({
    mutationFn: () => apiClient.servers.removeBan(serverId, target),
    onSuccess: result => {
      notifyBanChange(result.reload, BAN_LIFTED_CODES);
      invalidate();
      onClose();
    },
    onError: error => notifyApiError(error, t('players.errors.lift')),
  });

  return (
    <Confirmation
      variant="danger"
      title={t('players.bans.liftConfirm.title')}
      description={
        name === target
          ? t('players.bans.liftConfirm.description', { target })
          : t('players.lift.description', { target, name })
      }
      confirmLabel={t('players.bans.liftConfirm.confirm')}
      isLoading={mutation.isPending}
      onCancel={onClose}
      onConfirm={() => mutation.mutate()}
    />
  );
}

export function RemoveWhitelistConfirmation({
  serverId,
  playerId,
  name,
  onClose,
}: {
  serverId: string;
  /** The Steam64 when known: the server then removes the derived UID entry too. */
  playerId: string;
  name: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const invalidate = useInvalidatePlayers(serverId);
  const mutation = useMutation({
    mutationFn: () => apiClient.servers.removeWhitelistEntry(serverId, playerId),
    onSuccess: () => {
      notifySuccess('WHITELIST_REMOVED');
      invalidate();
      onClose();
    },
    onError: error => notifyApiError(error, t('players.errors.whitelistRemove')),
  });

  return (
    <Confirmation
      variant="danger"
      title={t('players.whitelist.removeConfirm.title')}
      description={t('players.whitelist.removeConfirm.description', { name })}
      confirmLabel={t('players.whitelist.removeConfirm.confirm')}
      isLoading={mutation.isPending}
      onCancel={onClose}
      onConfirm={() => mutation.mutate()}
    />
  );
}
