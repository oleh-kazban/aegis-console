/** `@aegis/module-api/server`: everything a module's server part may use from core. */
export { setAuditTarget } from '../app/audit';
export { requireAdmin } from '../app/role-guards';
export { parseAdmLine } from '../services/logs/server-adm-line-parser';
export { ServiceError } from '../services/service-error';
export { sendApiError, sendServiceFailure } from '../utils/api-error';
export type { ModuleContext, ModuleRoutes } from './context';
export { type DsmDatabase, type Server, servers } from '@aegis/database';
