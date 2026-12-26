import { z } from 'zod';

declare module '@aegis/module-api' {
  interface ModuleErrorCodes {
    FIXTURE_ACTION_FAILED: true;
    FIXTURE_NAME_TAKEN: true;
  }
}

export const fixtureItemsSchema = z.object({
  count: z.number().int().nonnegative(),
  ids: z.array(z.string()),
});

export const fixtureNameSchema = z.object({ name: z.string().min(1) });

export const fixtureSummarySchema = z.object({
  serverName: z.string(),
  inactiveLayerIds: z.array(z.string()),
  admEvent: z.record(z.string(), z.unknown()).nullable(),
});
