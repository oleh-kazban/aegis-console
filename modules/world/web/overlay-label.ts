import type { TFunction } from 'i18next';

interface OverlayLabelSource {
  label: string;
  labelKey?: string;
  labelIndex?: number;
}

/** Translates a server-fixed overlay label; admin-authored names and unknown keys show `label`. */
export function overlayLabel(t: TFunction<'world'>, item: OverlayLabelSource): string {
  if (!item.labelKey) return item.label;
  return t(`overlayLabels.${item.labelKey}`, {
    n: item.labelIndex,
    defaultValue: item.label,
  });
}
