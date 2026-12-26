import { z } from 'zod';

/** Per-server module switch; `auto` follows detection. */
export const moduleStateSchema = z.enum(['auto', 'on', 'off']);
export type ModuleState = z.infer<typeof moduleStateSchema>;

export const serverModuleSchema = z.object({
  id: z.string(),
  state: moduleStateSchema,
  detected: z.boolean(),
  active: z.boolean(),
});
export type ServerModuleDto = z.infer<typeof serverModuleSchema>;

/** `GET /servers/:id/modules`: one item per module in the build. */
export const serverModulesResponseSchema = z.object({ modules: z.array(serverModuleSchema) });
export type ServerModulesResponseDto = z.infer<typeof serverModulesResponseSchema>;

/** `PUT /servers/:id/modules/:moduleId` request body. */
export const updateServerModuleSchema = z.strictObject({ state: moduleStateSchema });
export type UpdateServerModuleDto = z.infer<typeof updateServerModuleSchema>;
