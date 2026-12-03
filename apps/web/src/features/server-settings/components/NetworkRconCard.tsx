import { Card, Input, PasswordInput } from '@aegis/ui';

import type { SetServerSettingsField } from '../hooks/useServerSettingsForm';
import type { ServerSettingsValues } from '../server-settings.utils';

interface NetworkRconCardProps {
  values: ServerSettingsValues;
  errors: Partial<Record<string, string>>;
  isServerLocked: boolean;
  setField: SetServerSettingsField;
}

export function NetworkRconCard({
  values,
  errors,
  isServerLocked,
  setField,
}: NetworkRconCardProps) {
  return (
    <Card
      title="Network & BattlEye RCON"
      subtitle="UDP listening port for DayZ game engine and BattlEye RCON configuration"
    >
      <div className="p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Input
            label="Game Port (UDP)"
            type="number"
            value={values.gamePort}
            disabled={isServerLocked}
            error={errors.gamePort}
            onChange={e => {
              setField('gamePort', Number(e.target.value));
            }}
          />
          <Input
            label="BattlEye RCON Port"
            type="number"
            value={values.rconPort}
            disabled={isServerLocked}
            error={errors.rconPort}
            onChange={e => {
              setField('rconPort', Number(e.target.value));
            }}
          />
          <Input
            label="BattlEye RCON Bind IP"
            type="text"
            placeholder="127.0.0.1"
            value={values.rconIp}
            disabled={isServerLocked}
            error={errors.rconIp}
            onChange={e => {
              setField('rconIp', e.target.value);
            }}
          />
          <PasswordInput
            id="server-rcon-password"
            label="BattlEye RCON Password"
            placeholder="Min 6 characters"
            value={values.rconPassword}
            disabled={isServerLocked}
            error={errors.rconPassword}
            onChange={e => {
              setField('rconPassword', e.target.value);
            }}
          />
        </div>
        {isServerLocked && (
          <p className="text-xs text-[var(--color-text-muted)] italic">
            Network ports, RCON bind IP, and RCON password cannot be altered while the server
            process is active.
          </p>
        )}
      </div>
    </Card>
  );
}
