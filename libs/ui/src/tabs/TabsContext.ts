import { createContext, useContext } from 'react';

import type { TabsVariant } from './Tabs.types';

export interface TabsContextValue {
  activeValue: string;
  setActiveValue: (value: string) => void;
  variant: TabsVariant;
  fullWidth: boolean;
  baseId: string;
  /** Called by an enabled trigger on mount; activates it only while nothing is active. */
  claimDefault: (value: string) => void;
  /** Values whose panel is in the DOM; a tab links to its panel only then. */
  mountedPanels: ReadonlySet<string>;
  /** Registers a mounted panel and returns the unregister function. */
  registerPanel: (value: string) => () => void;
}

export const TabsContext = createContext<TabsContextValue | null>(null);

export function useTabsContext(): TabsContextValue {
  const context = useContext(TabsContext);
  if (!context) {
    throw new Error('Tabs compound subcomponents must be rendered within a <Tabs> parent.');
  }
  return context;
}
