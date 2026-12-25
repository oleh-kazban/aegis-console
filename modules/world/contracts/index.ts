export * from './world.contract';

declare module '@aegis/module-api' {
  interface ModuleErrorCodes {
    MAP_PACK_NOT_FOUND: true;
    MAP_PACK_INVALID: true;
    MAP_TILE_NOT_FOUND: true;
  }
}
