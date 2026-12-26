// Set by `vite.config.ts` from the module lists; unset in tests.
export const EDITION = import.meta.env.VITE_AEGIS_EDITION || 'CE';
export const PRODUCT_NAME = `Aegis ${EDITION}`;
