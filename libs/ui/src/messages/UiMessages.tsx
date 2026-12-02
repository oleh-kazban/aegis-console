import { type ReactNode, useContext, useMemo } from 'react';

import { UiMessagesContext } from './context';
import type { UiMessages, UiMessagesOverride } from './messages.types';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

function merge(base: object, override: object): Record<string, unknown> {
  const result: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    const current = result[key];
    result[key] = isRecord(value) && isRecord(current) ? merge(current, value) : value;
  }
  return result;
}

export function UiMessagesProvider({
  messages,
  children,
}: {
  /** Keep this reference stable (module constant or memo): a new object re-merges on every render. */
  messages?: UiMessagesOverride;
  children: ReactNode;
}) {
  const parent = useContext(UiMessagesContext);
  const value = useMemo(
    () => (messages ? (merge(parent, messages) as unknown as UiMessages) : parent),
    [parent, messages],
  );
  return <UiMessagesContext.Provider value={value}>{children}</UiMessagesContext.Provider>;
}
