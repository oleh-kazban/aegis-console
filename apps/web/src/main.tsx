import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import { modules } from './modules.generated';

import './styles/theme.css';

import './core/i18n';

// Keeps the web part of each listed module in the bundle until modules register themselves.
(window as unknown as { __dsmModules?: typeof modules }).__dsmModules = modules;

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
