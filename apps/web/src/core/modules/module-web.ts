import type { ComponentType } from 'react';

import type { LocalizedText } from '@aegis/module-api';

/** What a module's `web/index.ts(x)` exports. The generated module file checks the shape. */
export type ModuleWeb = {
  /** The page body; core draws the container and the heading. */
  Page: ComponentType<{ serverId: string }>;
  menu?: { label: LocalizedText };
};
