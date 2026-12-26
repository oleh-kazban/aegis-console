export interface ModuleFlags {
  modsManager: boolean;
  multiServerFleet: boolean;
  combatForensics: boolean;
}

export const DEFAULT_MODULE_FLAGS: ModuleFlags = {
  modsManager: true,
  multiServerFleet: true,
  combatForensics: false,
};
