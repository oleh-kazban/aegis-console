import { Beaker, FlaskConical, TestTube } from 'lucide-react';

import type { ModulePageDef } from '@aegis/module-api/web';

import { en, uk } from './messages';
import { DetailsPage, ExtraPage, FormPage, OverviewPage } from './pages';

export { messages } from './messages';

const text = (read: (dictionary: typeof en) => string) => ({
  'en-US': read(en),
  'uk-UA': read(uk),
});

export const pages: readonly ModulePageDef[] = [
  {
    id: 'overview',
    title: text(d => d.overview.title),
    Component: OverviewPage,
    menu: { section: 'world', label: text(d => d.overview.menu), icon: FlaskConical },
  },
  {
    id: 'form',
    title: text(d => d.form.title),
    Component: FormPage,
    menu: { section: 'configuration', label: text(d => d.form.menu), icon: TestTube },
  },
  {
    id: 'extra',
    title: text(d => d.extra.title),
    Component: ExtraPage,
    menu: { section: 'expansion', label: text(d => d.extra.menu), icon: Beaker },
  },
  { id: 'details', title: text(d => d.details.title), Component: DetailsPage },
];
