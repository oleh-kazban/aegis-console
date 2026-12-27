// eslint-disable-next-line simple-import-sort/imports -- Zod is configured before any schema is built.
import './core/zod-jitless';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { registerWebModules } from './core/modules/register-modules';
import { App } from './App';
import { modules } from './modules.generated';

import './styles/theme.css';

import './core/i18n';

registerWebModules(modules);

const rootElement = document.getElementById('root');

if (rootElement) {
  const root =
    (window as unknown as { __dsmRoot?: ReturnType<typeof createRoot> }).__dsmRoot ??
    createRoot(rootElement);
  (window as unknown as { __dsmRoot?: ReturnType<typeof createRoot> }).__dsmRoot = root;

  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
