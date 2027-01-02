import { AddWhitelistModal } from './AddWhitelistModal';
import {
  BanModal,
  BroadcastModal,
  KickPlayerModal,
  LiftBanConfirmation,
  RemoveWhitelistConfirmation,
} from './ModerationModals';
import type { PlayerDialog } from './players.rows';

/** The one open dialog of the players page. */
export function PlayersDialogs({
  serverId,
  dialog,
  onClose,
}: {
  serverId: string;
  dialog: PlayerDialog;
  onClose: () => void;
}) {
  switch (dialog.kind) {
    case 'message':
      return <BroadcastModal serverId={serverId} onClose={onClose} />;
    case 'addBan':
      return <BanModal serverId={serverId} onClose={onClose} />;
    case 'addWhitelist':
      return <AddWhitelistModal serverId={serverId} player={dialog.player} onClose={onClose} />;
    case 'kick':
      return <KickPlayerModal serverId={serverId} player={dialog.player} onClose={onClose} />;
    case 'ban':
      return <BanModal serverId={serverId} player={dialog.player} onClose={onClose} />;
    case 'lift':
      return (
        <LiftBanConfirmation
          serverId={serverId}
          target={dialog.target}
          name={dialog.name}
          onClose={onClose}
        />
      );
    case 'removeWhitelist':
      return (
        <RemoveWhitelistConfirmation
          serverId={serverId}
          playerId={dialog.playerId}
          name={dialog.name}
          onClose={onClose}
        />
      );
  }
}
