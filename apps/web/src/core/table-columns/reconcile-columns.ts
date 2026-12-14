import type { TableColumnItem } from '@aegis/ui';

// Descriptors are copied, not values, so a label getter keeps following the UI language.
function withVisibility(column: TableColumnItem, isVisible: boolean): TableColumnItem {
  return Object.defineProperties({} as TableColumnItem, {
    ...Object.getOwnPropertyDescriptors(column),
    isVisible: { value: isVisible, enumerable: true, writable: true, configurable: true },
  });
}

/**
 * Turns a saved column list into a usable one: unknown and duplicate ids are dropped, columns
 * with `canHide: false` stay visible, and missing columns are added before the trailing ones.
 */
export function reconcileColumns(
  stored: unknown,
  defaults: readonly TableColumnItem[],
  trailingIds: readonly string[],
): TableColumnItem[] {
  const byId = new Map(defaults.map(column => [column.id, column]));
  const result: TableColumnItem[] = [];
  const seen = new Set<string>();

  for (const item of Array.isArray(stored) ? stored : []) {
    const { id, isVisible } = (item ?? {}) as { id?: unknown; isVisible?: unknown };
    const column = typeof id === 'string' && !seen.has(id) ? byId.get(id) : undefined;
    if (!column) continue;
    seen.add(column.id);
    const locked = column.canHide === false;
    const saved = typeof isVisible === 'boolean' ? isVisible : column.isVisible;
    result.push(withVisibility(column, locked || saved));
  }

  const insertBefore = (ids: readonly string[], columns: readonly TableColumnItem[]) => {
    const at = result.findIndex(column => ids.includes(column.id));
    result.splice(at === -1 ? result.length : at, 0, ...columns);
  };
  const missing = defaults.filter(column => !seen.has(column.id));
  insertBefore(
    trailingIds,
    missing.filter(column => !trailingIds.includes(column.id)),
  );
  trailingIds.forEach((id, position) => {
    const column = missing.find(candidate => candidate.id === id);
    if (column) insertBefore(trailingIds.slice(position + 1), [column]);
  });

  return result;
}
