import { defineMessages } from '@aegis/module-api/web';

import { worldEnUS } from './locales/en-US';
import { worldUkUA } from './locales/uk-UA';

export const messages = defineMessages(worldEnUS, worldUkUA);

declare module '@aegis/module-api' {
  interface ModuleMessages {
    world: typeof worldEnUS;
  }
}
