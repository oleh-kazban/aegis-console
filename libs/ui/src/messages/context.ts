import { createContext, useContext } from 'react';

import { defaultMessages } from './defaultMessages';
import type { UiMessages } from './messages.types';

export const UiMessagesContext = createContext<UiMessages>(defaultMessages);

export function useUiMessages(): UiMessages {
  return useContext(UiMessagesContext);
}
