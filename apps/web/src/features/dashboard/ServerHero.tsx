import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Check, Copy } from 'lucide-react';

import type { ServerSummaryDto } from '@aegis/api-contracts';
import { Button, HeroBanner, StatusTag } from '@aegis/ui';
import { getServerStatusPresentation, notifyError, serverQueries } from '@aegis/web/core';

import { useNow } from '../maintenance';

import { formatUptime } from './format-uptime';
import { ServerPowerButtons } from './ServerPowerButtons';
import { useHeroImage } from './use-hero-image';

function Fact({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="min-w-0">
      <dt className="text-on-image/70">{label}</dt>
      <dd className="break-all font-mono text-sm font-medium text-on-image">{value}</dd>
    </div>
  );
}

function CopyAddressButton({ address }: { address: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(resetTimer.current), []);

  const handleCopy = () => {
    // navigator.clipboard is missing outside a secure context (plain HTTP on a LAN address).
    const write =
      navigator.clipboard?.writeText(address) ?? Promise.reject(new Error('no clipboard'));
    write.then(
      () => {
        setCopied(true);
        clearTimeout(resetTimer.current);
        resetTimer.current = setTimeout(() => setCopied(false), 1800);
      },
      () => notifyError(t('dashboard.hero.copyFailed'), address),
    );
  };

  return (
    <Button variant="secondary" leftIcon={copied ? Check : Copy} onClick={handleCopy}>
      {copied ? t('dashboard.hero.copied') : t('dashboard.hero.copyAddress')}
    </Button>
  );
}

/**
 * The active server at a glance (DSM-00184). Name, status and ports come from the live server
 * list; the public address and start time from the server detail, which the SSE handler
 * refetches on every status change.
 */
export function ServerHero({ server }: { server: ServerSummaryDto }) {
  const { t } = useTranslation();
  const { data: detail } = useQuery(serverQueries.detail(server.id));
  const status = getServerStatusPresentation(server.status);
  const image = useHeroImage();
  const startedAt = detail?.runtime?.startedAt;
  const now = useNow(Boolean(startedAt));
  const address = detail?.publicAddress ? `${detail.publicAddress}:${server.gamePort}` : null;
  // A browser clock slightly behind the server's must not show a negative uptime.
  const uptime = startedAt ? formatUptime(Math.max(0, (now - Date.parse(startedAt)) / 1000)) : '—';

  return (
    <HeroBanner
      as="section"
      backgroundImage={image}
      // A little taller than the default banner, so the pictures keep their subject.
      className="min-h-60!"
      aria-label={server.name}
      title={server.name}
      subtitle={server.description}
      aside={
        // The banner's aside is already a badge, so the tag drops its own box and keeps the dot.
        <StatusTag
          role="status"
          status={status.tagStatus}
          label={status.label}
          ping={server.status !== 'stopped'}
          className="border-0! bg-transparent! p-0! text-on-image!"
        />
      }
      meta={
        <dl className="flex flex-wrap gap-x-8 gap-y-3">
          {address && <Fact label={t('dashboard.hero.address')} value={address} />}
          <Fact label={t('dashboard.hero.gamePort')} value={server.gamePort} />
          <Fact label={t('dashboard.hero.queryPort')} value={server.queryPort} />
          <Fact label={t('dashboard.hero.uptime')} value={uptime} />
        </dl>
      }
      actions={
        <>
          {address ? (
            <CopyAddressButton address={address} />
          ) : (
            detail && (
              <Link to="/settings/server" search className="text-xs text-on-image underline">
                {t('dashboard.hero.addAddress')}
              </Link>
            )
          )}
          <ServerPowerButtons server={server} />
        </>
      }
    />
  );
}
