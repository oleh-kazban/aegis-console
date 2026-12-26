export type LocalizedText = Record<'en-US' | 'uk-UA', string>;

/** What a module under `modules/` declares about itself in its `manifest.ts`. */
export type ModuleManifest = {
  id: string;
  name: LocalizedText;
  requires: { addons: string[] };
  mapLayerIds: string[];
  /** Top-level data folder the module owns; `modules/<id>` when not named. */
  dataFolder?: string;
};

/** A module adds its API error codes here, from its `contracts/`. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- augmented by modules
export interface ModuleErrorCodes {}

/** A module's web part adds `{ '<module id>': typeof en }` here, which types its text keys. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- augmented by modules
export interface ModuleMessages {}

export type ModuleErrorCode = keyof ModuleErrorCodes;

export type ModuleNotificationCode = {
  [Id in keyof ModuleMessages]: ModuleMessages[Id] extends { notifications: infer Codes }
    ? keyof Codes
    : never;
}[keyof ModuleMessages];

/** The `uk-UA` shape of an `en-US` dictionary: every key, plus the extra Ukrainian plural forms. */
export type UkDictionary<T> = {
  [Key in keyof T]: T[Key] extends string ? string : UkDictionary<T[Key]>;
} & {
  [
    Key in keyof T as Key extends `${infer Base}_other` ? `${Base}_few` | `${Base}_many` : never
  ]: string;
};
