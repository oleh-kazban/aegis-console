import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Check, ChevronsUpDown, Plus, Search, Server as ServerIcon } from 'lucide-react';

import type { ServerSummaryDto } from '@aegis/api-contracts';
import {
  getServerExitPresentation,
  getServerStatusPresentation,
  useActiveServer,
} from '@aegis/web/core';

interface ServerSelectorProps {
  onAddServer: () => void;
}

export function ServerSelector({ onAddServer }: ServerSelectorProps) {
  const { t } = useTranslation();
  const { servers, activeServer, setActiveServerId, isLoading, error } = useActiveServer();

  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const statusDescriptionId = useId();

  // Close popover on click outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  // Close popover on Escape key
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const filteredServers = servers.filter(s =>
    s.name.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  const emptyLabelKey = error ? 'shell.serverSelector.loadFailed' : 'shell.serverSelector.noServer';
  const activeBadge = activeServer ? getServerStatusPresentation(activeServer.status) : null;
  // Live via the shared SSE subscription (DSM-00173), which updates the server list cache.
  const activeExit = activeServer
    ? getServerExitPresentation(
        activeServer.status,
        activeServer.lastExit,
        activeServer.autoStartProblem,
      )
    : null;

  return (
    <div ref={containerRef} className="relative select-none">
      {/* Trigger Button */}
      <button
        ref={triggerRef}
        type="button"
        aria-label={t('shell.serverSelector.select')}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-describedby={activeBadge ? statusDescriptionId : undefined}
        onClick={() => setIsOpen(prev => !prev)}
        className="w-full flex items-center justify-between p-2.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] hover:border-[var(--color-primary-border)] hover:bg-[var(--color-surface-hover)] transition-colors text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <ServerIcon className="w-4.5 h-4.5 text-[var(--color-primary)] shrink-0" />
          <div className="flex flex-col min-w-0">
            {isLoading && !activeServer ? (
              <div className="h-3.5 w-24 bg-[var(--color-border)] rounded animate-pulse my-0.5" />
            ) : (
              <span className="text-xs font-semibold text-[var(--color-text-main)] truncate">
                {activeServer ? activeServer.name : t(emptyLabelKey)}
              </span>
            )}
            {activeBadge && (
              <span
                title={activeExit?.description}
                className={`text-micro ${activeBadge.textClass} truncate flex items-center gap-1`}
              >
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${activeBadge.dotClass}`} />
                <span className="truncate">
                  {activeBadge.label}
                  {activeExit && ` · ${activeExit.label}`}
                </span>
              </span>
            )}
            {activeBadge && (
              <span id={statusDescriptionId} className="sr-only">
                {activeExit
                  ? t('shell.serverSelector.statusWithExit', {
                      status: activeBadge.label,
                      exit: activeExit.description,
                    })
                  : t('shell.serverSelector.status', { status: activeBadge.label })}
              </span>
            )}
          </div>
        </div>
        <ChevronsUpDown className="w-3.5 h-3.5 text-[var(--color-text-secondary)] shrink-0" />
      </button>

      {/* Dropdown Popover */}
      {isOpen && (
        <div
          role="listbox"
          aria-label={t('shell.serverSelector.instances')}
          className="absolute left-0 right-0 mt-1.5 z-50 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] shadow-lg overflow-hidden flex flex-col py-1 animate-in fade-in zoom-in-95 duration-100"
        >
          {/* Search Bar if > 3 servers */}
          {servers.length > 3 && (
            <div className="px-2.5 py-1.5 border-b border-[var(--color-border)] flex items-center gap-2">
              <Search className="w-3.5 h-3.5 text-[var(--color-text-muted)] shrink-0" />
              <input
                type="text"
                placeholder={t('shell.serverSelector.filter')}
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full text-xs bg-transparent text-[var(--color-text-main)] placeholder-[var(--color-text-muted)] focus:outline-none"
              />
            </div>
          )}

          {/* Server List */}
          <div className="max-h-56 overflow-y-auto py-1">
            {filteredServers.length === 0 ? (
              <div className="px-3 py-2 text-xs text-[var(--color-text-muted)] text-center">
                {t('shell.serverSelector.noMatches')}
              </div>
            ) : (
              filteredServers.map((server: ServerSummaryDto) => {
                const isSelected = activeServer?.id === server.id;
                const badge = getServerStatusPresentation(server.status);

                return (
                  <button
                    key={server.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      setActiveServerId(server.id);
                      setIsOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 text-xs transition-colors hover:bg-[var(--color-surface-hover)] text-left ${
                      isSelected
                        ? 'bg-[var(--color-primary-light)] text-[var(--color-primary)] font-medium'
                        : 'text-[var(--color-text-main)]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${badge.dotClass}`} />
                      <div className="flex flex-col min-w-0">
                        <span className="truncate">{server.name}</span>
                        <span className="text-micro text-[var(--color-text-muted)]">
                          {t('shell.serverSelector.port', { port: server.gamePort })}
                        </span>
                      </div>
                    </div>
                    {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>

          <div className="border-t border-[var(--color-border)] pt-1 px-1">
            <button
              type="button"
              onClick={() => {
                // The dialog returns focus to what had it on open, and this entry unmounts.
                triggerRef.current?.focus();
                setIsOpen(false);
                onAddServer();
              }}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-xs text-[var(--color-primary)] hover:bg-[var(--color-surface-hover)] transition-colors font-medium cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>{t('shell.serverSelector.addServer')}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
