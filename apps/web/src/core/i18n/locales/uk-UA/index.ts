import type { TranslationCatalog } from '../en-US';

import { auditUkUA } from './audit';
import { authUkUA } from './auth';
import { backupsUkUA } from './backups';
import { commonUkUA } from './common';
import { dashboardUkUA } from './dashboard';
import { faqUkUA } from './faq';
import { flavorUkUA } from './flavor';
import { logsUkUA } from './logs';
import { maintenanceUkUA } from './maintenance';
import { messagesUkUA } from './messages';
import { modsUkUA } from './mods';
import { modulesUkUA } from './modules';
import { operatorsUkUA } from './operators';
import { playersUkUA } from './players';
import { profileUkUA } from './profile';
import { serverSettingsUkUA } from './serverSettings';
import { shellUkUA } from './shell';
import { steamUkUA } from './steam';
import { themeUkUA } from './theme';
import { uiUkUA } from './ui';

type DeepPartial<T> = T extends string ? T : { [K in keyof T]?: DeepPartial<T[K]> };

// R-UK-1: every en-US key, with the four Ukrainian plural forms (_one, _few, _many, _other).
// Completeness is checked by uk-UA.completeness.spec.ts; missing keys fall back to en-US.
export const ukUATranslations: DeepPartial<TranslationCatalog> = {
  ...messagesUkUA,
  common: commonUkUA,
  shell: shellUkUA,
  audit: auditUkUA,
  auth: authUkUA,
  backups: backupsUkUA,
  dashboard: dashboardUkUA,
  faq: faqUkUA,
  flavor: flavorUkUA,
  logs: logsUkUA,
  theme: themeUkUA,
  mods: modsUkUA,
  modules: modulesUkUA,
  operators: operatorsUkUA,
  players: playersUkUA,
  steam: steamUkUA,
  serverSettings: serverSettingsUkUA,
  maintenance: maintenanceUkUA,
  profile: profileUkUA,
  ui: uiUkUA,
};
