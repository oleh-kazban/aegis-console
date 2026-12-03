import { StatusTag } from '@aegis/ui';

export function SteamSessionBadge({ status }: { status: string }) {
  switch (status) {
    case 'AUTHENTICATED':
      return <StatusTag status="online" label="Authenticated (Token Cached)" />;
    case 'CHALLENGE_REQUIRED':
      return <StatusTag status="warning" label="Steam Guard 2FA Pending" />;
    case 'EXPIRED':
      return <StatusTag status="danger" label="Session Expired" />;
    case 'UNAUTHENTICATED':
    default:
      return <StatusTag status="offline" label="Unauthenticated" />;
  }
}
